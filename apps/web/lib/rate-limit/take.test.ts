import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RATE_LIMITS } from "@repo/shared";

const m = vi.hoisted(() => ({ rpc: vi.fn(), headers: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ headers: m.headers }));
vi.mock("@/lib/supabase/service", () => ({ createServiceClient: () => ({ rpc: m.rpc }) }));

import { rateLimitKeyHash, toByteaHex } from "./key";
import { PUBLISHED_EXAMPLE_SECRET, requestIp, takeRateLimits } from "./take";

const SECRET = "a-test-secret-of-at-least-32-bytes-long";
const allowed = { data: [{ allowed: true, retry_after_seconds: 0 }], error: null };
const denied = (s: number) => ({
  data: [{ allowed: false, retry_after_seconds: s }],
  error: null,
});

beforeEach(() => {
  vi.stubEnv("RATE_LIMIT_SECRET", SECRET);
  m.rpc.mockReset().mockResolvedValue(allowed);
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("takeRateLimits", () => {
  it("calls rate_limit_take with the table's numbers and the HMAC of the value, never the value", async () => {
    expect(await takeRateLimits({ bucket: "signin.ip", value: "198.51.100.7" })).toEqual({
      ok: true,
    });
    expect(m.rpc).toHaveBeenCalledWith("rate_limit_take", {
      p_bucket: "signin.ip",
      p_key_hash: toByteaHex(rateLimitKeyHash(SECRET, "198.51.100.7")),
      p_limit: RATE_LIMITS["signin.ip"].limit,
      p_window_seconds: RATE_LIMITS["signin.ip"].windowSeconds,
    });
    expect(JSON.stringify(m.rpc.mock.calls)).not.toContain("198.51.100.7");
  });

  it("takes every check in order", async () => {
    await takeRateLimits(
      { bucket: "signin.ip", value: "a" },
      { bucket: "signin.email", value: "e" },
    );
    expect(m.rpc.mock.calls.map((c) => c[1].p_bucket)).toEqual(["signin.ip", "signin.email"]);
  });

  it("stops at the first refusal, so a refused IP does not burn the next counter", async () => {
    m.rpc.mockResolvedValueOnce(denied(125));
    const res = await takeRateLimits(
      { bucket: "signin.ip", value: "a" },
      { bucket: "signin.email", value: "e" },
    );
    expect(res).toEqual({ ok: false, error: { code: "RATE_LIMITED", retryAfterSeconds: 125 } });
    expect(m.rpc).toHaveBeenCalledTimes(1);
  });

  it("never reports less than one second", async () => {
    m.rpc.mockResolvedValueOnce(denied(0));
    const res = await takeRateLimits({ bucket: "signin.ip", value: "a" });
    expect(res).toEqual({ ok: false, error: { code: "RATE_LIMITED", retryAfterSeconds: 1 } });
  });

  it.each([
    ["missing", undefined],
    ["empty", ""],
    ["shorter than 32 bytes", "too-short"],
  ])("fails closed when RATE_LIMIT_SECRET is %s, and logs it", async (_n, value) => {
    if (value === undefined) vi.stubEnv("RATE_LIMIT_SECRET", "");
    else vi.stubEnv("RATE_LIMIT_SECRET", value);
    expect(await takeRateLimits({ bucket: "signin.ip", value: "a" })).toEqual({
      ok: false,
      error: "unavailable",
    });
    expect(m.rpc).not.toHaveBeenCalled();
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining("RATE_LIMIT_SECRET"));
  });

  it("refuses the value published in .env.example in production, and accepts it in development", async () => {
    vi.stubEnv("RATE_LIMIT_SECRET", PUBLISHED_EXAMPLE_SECRET);
    vi.stubEnv("NODE_ENV", "production");
    expect(await takeRateLimits({ bucket: "signin.ip", value: "a" })).toEqual({
      ok: false,
      error: "unavailable",
    });
    expect(m.rpc).not.toHaveBeenCalled();
    vi.stubEnv("NODE_ENV", "development");
    expect(await takeRateLimits({ bucket: "signin.ip", value: "a" })).toEqual({ ok: true });
  });

  it("fails closed when the database errors, answers nothing or answers an unexpected row", async () => {
    for (const answer of [
      { data: null, error: { code: "42501", message: "nope" } },
      { data: [], error: null },
      { data: [{ allowed: "yes" }], error: null },
    ]) {
      m.rpc.mockResolvedValueOnce(answer);
      expect(await takeRateLimits({ bucket: "signin.ip", value: "a" })).toEqual({
        ok: false,
        error: "unavailable",
      });
    }
  });

  it("fails closed when the call throws", async () => {
    m.rpc.mockRejectedValueOnce(new Error("network"));
    expect(await takeRateLimits({ bucket: "signin.ip", value: "a" })).toEqual({
      ok: false,
      error: "unavailable",
    });
  });
});

describe("requestIp", () => {
  it("reads the request's headers", async () => {
    m.headers.mockResolvedValue(new Headers({ "x-real-ip": "198.51.100.9" }));
    expect(await requestIp()).toBe("198.51.100.9");
  });
});
