import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  IDLE_TIMEOUT_MS,
  REAUTH_COOKIES,
  signReauthToken,
  verifyReauthToken,
} from "@/lib/auth/reauth-token-core";

const m = vi.hoisted(() => ({ rpc: vi.fn(), throws: false }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => {
    if (m.throws) throw new Error("cookies unavailable");
    return { rpc: m.rpc };
  },
}));

import { POST } from "./route";

const USER = "55555555-5555-4555-8555-555555555555";
const TENANT = "11111111-1111-4111-8111-111111111111";
const SID = "sess-1";
const NAME = REAUTH_COOKIES.manage.name;
const manage = { sub: USER, scope: "manage", tid: TENANT, sid: SID } as const;

const call = (headers: Record<string, string>, token?: string) =>
  POST(
    new NextRequest("http://localhost:3113/api/manage/leave", {
      method: "POST",
      headers: {
        host: "localhost:3113",
        ...(token ? { cookie: `${NAME}=${token}` } : {}),
        ...headers,
      },
    }),
  );
const SAME: Record<string, string> = { "sec-fetch-site": "same-origin" };

beforeEach(() => {
  vi.unstubAllEnvs();
  m.rpc.mockReset();
  m.rpc.mockResolvedValue({ data: null, error: null });
  m.throws = false;
});

describe("POST /api/manage/leave (pagehide beacon)", () => {
  it("shortens a valid token to a few seconds, and a following request still slides it", async () => {
    const token = signReauthToken(manage);
    const res = await call(SAME, token);
    expect(res.status).toBe(204);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const cookie = res.cookies.get(NAME)!;
    expect(cookie.value).not.toBe(token);
    expect(cookie.httpOnly).toBe(true);
    expect(cookie.path).toBe("/");
    // Still valid for the grace (a reload lands in time) ...
    expect(verifyReauthToken(cookie.value, manage, { now: Date.now() + 5_000 })).not.toBeNull();
    // ... and gone well before the normal 10 minutes.
    expect(verifyReauthToken(cookie.value, manage, { now: Date.now() + 60_000 })).toBeNull();
    expect(IDLE_TIMEOUT_MS).toBeGreaterThan(60_000);
  });

  it("shortens the database session too (it must not outlive the cookie), and never closes it", async () => {
    await call(SAME, signReauthToken(manage));
    expect(m.rpc).toHaveBeenCalledTimes(1);
    expect(m.rpc).toHaveBeenCalledWith("manage_leave_session", { p_tenant_id: TENANT });
  });

  it("still answers 204 with the shortened cookie when the database call fails", async () => {
    m.throws = true;
    const res = await call(SAME, signReauthToken(manage));
    expect(res.status).toBe(204);
    expect(res.cookies.get(NAME)).toBeDefined();
    m.throws = false;
    m.rpc.mockRejectedValue(new Error("down"));
    expect((await call(SAME, signReauthToken(manage))).status).toBe(204);
  });

  it("never extends a token that is already close to idling out", async () => {
    const old = signReauthToken(manage, { now: Date.now() - IDLE_TIMEOUT_MS + 3_000 });
    const res = await call(SAME, old);
    const v = res.cookies.get(NAME)!.value;
    expect(verifyReauthToken(v, manage, { now: Date.now() + 5_000 })).toBeNull();
  });

  it("refuses explicit cross-site callers, without touching the cookie", async () => {
    const token = signReauthToken(manage);
    const bad: Record<string, string>[] = [
      { "sec-fetch-site": "cross-site" },
      { origin: "https://evil.test" },
    ];
    for (const h of bad) {
      const res = await call(h, token);
      expect(res.status).toBe(403);
      expect(res.cookies.get(NAME)).toBeUndefined();
    }
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("accepts a same-origin Origin header when Fetch Metadata is missing", async () => {
    const res = await call({ origin: "http://localhost:3113" }, signReauthToken(manage));
    expect(res.status).toBe(204);
    expect(res.cookies.get(NAME)).toBeDefined();
  });

  it("is a quiet 204 with no cookie for no token, a junk token, an admin token or an expired one", async () => {
    const admin = signReauthToken({ sub: USER, scope: "admin", sid: "sess-x" });
    const expired = signReauthToken(manage, { now: Date.now() - IDLE_TIMEOUT_MS - 1000 });
    for (const t of [undefined, "junk", admin, expired]) {
      const res = await call(SAME, t);
      expect(res.status).toBe(204);
      expect(res.cookies.get(NAME)).toBeUndefined();
    }
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("is a quiet 204 when the signing secret is unusable in production", async () => {
    const token = signReauthToken(manage);
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("REAUTH_TOKEN_SECRET", "");
    const res = await call(SAME, token);
    expect(res.status).toBe(204);
    expect(res.cookies.get(NAME)).toBeUndefined();
  });
});
