import { afterEach, describe, expect, it, vi } from "vitest";
import {
  IDLE_TIMEOUT_MS,
  MAX_AGE_MS,
  reauthCookieOptions,
  reauthSecret,
  signReauthToken,
  verifyReauthToken,
} from "./reauth-token-core";

const SECRET = "test-secret-test-secret-test-secret-0123";
const USER = "55555555-5555-4555-8555-555555555555";
const T0 = 1_800_000_000_000;
const opts = (now: number) => ({ now, secret: SECRET });
const admin = { sub: USER, scope: "admin" } as const;

afterEach(() => vi.unstubAllEnvs());

describe("reauth token", () => {
  it("signs and verifies", () => {
    const token = signReauthToken(admin, opts(T0));
    const ok = verifyReauthToken(token, admin, opts(T0 + 1000));
    expect(ok?.payload).toEqual({ sub: USER, scope: "admin", iat: T0, last: T0 });
  });

  it("rejects a tampered payload and a tampered signature", () => {
    const [body, sig] = signReauthToken(admin, opts(T0)).split(".") as [string, string];
    const forged = Buffer.from(
      JSON.stringify({ sub: "someone-else", scope: "admin", iat: T0, last: T0 }),
    ).toString("base64url");
    expect(verifyReauthToken(`${forged}.${sig}`, admin, opts(T0))).toBeNull();
    expect(verifyReauthToken(`${body}.${sig.slice(0, -2)}AA`, admin, opts(T0))).toBeNull();
    expect(verifyReauthToken(`${body}.`, admin, opts(T0))).toBeNull();
  });

  it("rejects a token signed with another secret", () => {
    const token = signReauthToken(admin, { now: T0, secret: "x".repeat(40) });
    expect(verifyReauthToken(token, admin, opts(T0))).toBeNull();
  });

  it("rejects garbage", () => {
    for (const bad of [undefined, null, "", "abc", "a.b.c", "x".repeat(2000)]) {
      expect(verifyReauthToken(bad, admin, opts(T0))).toBeNull();
    }
  });

  it("expires after the idle timeout, not before", () => {
    const token = signReauthToken(admin, opts(T0));
    expect(verifyReauthToken(token, admin, opts(T0 + IDLE_TIMEOUT_MS))).not.toBeNull();
    expect(verifyReauthToken(token, admin, opts(T0 + IDLE_TIMEOUT_MS + 1))).toBeNull();
  });

  it("slides: a refreshed token lives another idle period", () => {
    const first = signReauthToken(admin, opts(T0));
    const t1 = T0 + IDLE_TIMEOUT_MS - 1000;
    const refreshed = verifyReauthToken(first, admin, opts(t1))!.refreshed;
    expect(verifyReauthToken(refreshed, admin, opts(t1 + IDLE_TIMEOUT_MS - 1000))).not.toBeNull();
    // the original, not refreshed, would be dead by then
    expect(verifyReauthToken(first, admin, opts(t1 + IDLE_TIMEOUT_MS - 1000))).toBeNull();
  });

  it("keeps iat when sliding, and ends at the absolute maximum age", () => {
    let token = signReauthToken(admin, opts(T0));
    let now = T0;
    while (now - T0 < MAX_AGE_MS) {
      now += IDLE_TIMEOUT_MS - 1000;
      const v = verifyReauthToken(token, admin, opts(now));
      if (now - T0 > MAX_AGE_MS) {
        expect(v).toBeNull();
        return;
      }
      expect(v?.payload.iat).toBe(T0);
      token = v!.refreshed;
    }
    expect(verifyReauthToken(token, admin, opts(T0 + MAX_AGE_MS + 1))).toBeNull();
  });

  it("rejects the wrong scope and the wrong user", () => {
    const token = signReauthToken(admin, opts(T0));
    expect(verifyReauthToken(token, { sub: USER, scope: "manage" }, opts(T0))).toBeNull();
    expect(verifyReauthToken(token, { sub: "other", scope: "admin" }, opts(T0))).toBeNull();
  });

  it("rejects a token from the future", () => {
    const token = signReauthToken(admin, opts(T0 + 60_000));
    expect(verifyReauthToken(token, admin, opts(T0))).toBeNull();
  });
});

describe("reauthSecret", () => {
  it("throws clearly when missing in production", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("REAUTH_TOKEN_SECRET", "");
    expect(() => reauthSecret()).toThrow(/REAUTH_TOKEN_SECRET must be set/);
  });
  it("throws when shorter than 32 bytes, in any environment", () => {
    vi.stubEnv("REAUTH_TOKEN_SECRET", "short");
    expect(() => reauthSecret()).toThrow(/at least 32 bytes/);
  });
  it("uses the configured secret, and a development fallback outside production", () => {
    vi.stubEnv("REAUTH_TOKEN_SECRET", SECRET);
    expect(reauthSecret()).toBe(SECRET);
    vi.stubEnv("REAUTH_TOKEN_SECRET", "");
    vi.stubEnv("NODE_ENV", "development");
    expect(reauthSecret().length).toBeGreaterThanOrEqual(32);
  });
});

describe("reauthCookieOptions", () => {
  it("is httpOnly, lax, scoped to /admin, idle-length, secure only in production", () => {
    vi.stubEnv("NODE_ENV", "production");
    expect(reauthCookieOptions("admin")).toEqual({
      httpOnly: true,
      secure: true,
      sameSite: "lax",
      path: "/admin",
      maxAge: 600,
    });
    vi.stubEnv("NODE_ENV", "development");
    expect(reauthCookieOptions("admin").secure).toBe(false);
  });
});
