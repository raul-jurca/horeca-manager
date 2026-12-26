import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  IDLE_TIMEOUT_MS,
  REAUTH_COOKIES,
  shortenManageToken,
  signReauthToken,
  verifyReauthToken,
} from "@/lib/auth/reauth-token-core";

const m = vi.hoisted(() => ({
  ids: {
    bistro: "11111111-1111-4111-8111-111111111111",
    other: "22222222-2222-4222-8222-222222222222",
  } as Record<string, string>,
  claims: { sub: "55555555-5555-4555-8555-555555555555", session_id: "sess-1" } as Record<
    string,
    unknown
  > | null,
  throws: false,
  lookupThrows: false,
  lookups: [] as string[],
  touch: { data: true, error: null } as { data: boolean | null; error: unknown },
  touchCalls: [] as unknown[],
}));
vi.mock("@/lib/tenant/proxy-tenant", () => ({
  lookupTenantId: async (slug: string) => {
    m.lookups.push(slug);
    if (m.lookupThrows) throw new Error("db down");
    return m.ids[slug] ?? null;
  },
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    rpc: async (name: string, args: unknown) => {
      m.touchCalls.push([name, args]);
      return m.touch;
    },
    auth: {
      getClaims: async () => {
        if (m.throws) throw new Error("auth down");
        return { data: m.claims ? { claims: m.claims } : null, error: null };
      },
    },
  }),
}));

import { POST } from "./route";

beforeEach(() => {
  m.claims = { sub: USER, session_id: SID };
  m.throws = false;
  m.lookupThrows = false;
  m.lookups.length = 0;
  m.touch = { data: true, error: null };
  m.touchCalls.length = 0;
});

const USER = "55555555-5555-4555-8555-555555555555";
const TENANT = "11111111-1111-4111-8111-111111111111";
const SID = "sess-1";
const NAME = REAUTH_COOKIES.manage.name;
const manage = { sub: USER, scope: "manage", tid: TENANT, sid: SID } as const;

const call = (headers: Record<string, string>, token?: string, query = "?tenant=bistro") =>
  POST(
    new NextRequest(`http://localhost:3113/api/manage/stay${query}`, {
      method: "POST",
      headers: {
        host: "localhost:3113",
        ...(token ? { cookie: `${NAME}=${token}` } : {}),
        ...headers,
      },
    }),
  );
const SAME: Record<string, string> = { "sec-fetch-site": "same-origin" };

describe("POST /api/manage/stay", () => {
  it("slides a token the pagehide beacon shortened back to the full idle window", async () => {
    const shortened = shortenManageToken(signReauthToken(manage))!;
    const res = await call(SAME, shortened);
    expect(res.status).toBe(204);
    const slid = res.cookies.get(NAME)!.value;
    // 5 minutes later it is still valid, which the shortened one is not.
    const later = Date.now() + 5 * 60_000;
    expect(verifyReauthToken(shortened, manage, { now: later })).toBeNull();
    expect(verifyReauthToken(slid, manage, { now: later })).not.toBeNull();
  });

  it("keeps the issue time, so the 8-hour cap still holds", async () => {
    const iat = Date.now() - 60_000;
    const res = await call(SAME, signReauthToken(manage, { now: iat }));
    const v = verifyReauthToken(res.cookies.get(NAME)!.value, manage);
    expect(v?.payload.iat).toBe(iat);
  });

  it("slides the database session of the route's tenant with the cookie", async () => {
    const res = await call(SAME, signReauthToken(manage));
    expect(res.status).toBe(204);
    expect(m.touchCalls).toEqual([["manage_touch_session", { p_tenant_id: TENANT }]]);
  });

  it("answers 401 and clears the cookie when the database has no live session", async () => {
    m.touch = { data: false, error: null };
    const res = await call(SAME, signReauthToken(manage));
    expect(res.status).toBe(401);
    const cookie = res.cookies.get(NAME)!;
    expect(cookie.value).toBe("");
    expect(cookie.maxAge).toBe(0);
  });

  it("answers 503, with no cookie change, when the touch call fails", async () => {
    m.touch = { data: null, error: { code: "08006" } };
    const res = await call(SAME, signReauthToken(manage));
    expect(res.status).toBe(503);
    expect(res.cookies.get(NAME)).toBeUndefined();
  });

  it("does not touch the database for an invalid token", async () => {
    await call(SAME, "junk");
    await call(SAME, signReauthToken(manage), "?tenant=other");
    expect(m.touchCalls).toEqual([]);
  });

  it("cannot revive a lapsed or invalid token", async () => {
    const lapsed = signReauthToken(manage, { now: Date.now() - IDLE_TIMEOUT_MS - 1000 });
    for (const t of [
      undefined,
      "junk",
      lapsed,
      signReauthToken({ sub: USER, scope: "admin", sid: "sess-x" }),
    ]) {
      const res = await call(SAME, t);
      expect(res.status).toBe(401);
      expect(res.cookies.get(NAME)).toBeUndefined();
    }
  });

  it("answers 401 for a token of another user or another session (L2, L3)", async () => {
    const token = signReauthToken(manage);
    m.claims = { sub: "someone-else", session_id: SID };
    expect((await call(SAME, token)).status).toBe(401);
    m.claims = { sub: USER, session_id: "sess-2" };
    const res = await call(SAME, token);
    expect(res.status).toBe(401);
    expect(res.cookies.get(NAME)).toBeUndefined();
  });

  it("answers 401 when signed out, without a session id, or when auth fails", async () => {
    const token = signReauthToken(manage);
    m.claims = null;
    expect((await call(SAME, token)).status).toBe(401);
    m.claims = { sub: USER };
    expect((await call(SAME, token)).status).toBe(401);
    m.throws = true;
    expect((await call(SAME, token)).status).toBe(401);
  });

  it("answers 401 when the page's tenant is not the token's, unknown, malformed or missing", async () => {
    const token = signReauthToken(manage);
    for (const q of ["?tenant=other", "?tenant=nobody", "?tenant=BAD%20SLUG", "?tenant=", ""]) {
      const res = await call(SAME, token, q);
      expect(res.status, q).toBe(401);
      expect(res.cookies.get(NAME), q).toBeUndefined();
    }
  });

  it("looks the tenant up only for a caller with a session and a manage cookie", async () => {
    await call(SAME, undefined); // no cookie
    m.claims = null;
    await call(SAME, signReauthToken(manage)); // no session
    await call(SAME, signReauthToken(manage), "?tenant=BAD%20SLUG");
    expect(m.lookups).toEqual([]);
    m.claims = { sub: USER, session_id: SID };
    await call(SAME, signReauthToken(manage));
    expect(m.lookups).toEqual(["bistro"]);
  });

  it("answers 503, and sets no cookie, when the tenant lookup fails", async () => {
    m.lookupThrows = true;
    const res = await call(SAME, signReauthToken(manage));
    expect(res.status).toBe(503);
    expect(res.cookies.get(NAME)).toBeUndefined();
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("never caches the answer", async () => {
    expect((await call(SAME, undefined)).headers.get("cache-control")).toBe("no-store");
    expect((await call(SAME, signReauthToken(manage))).headers.get("cache-control")).toBe(
      "no-store",
    );
  });

  it("refuses cross-site and header-less callers", async () => {
    const token = signReauthToken(manage);
    const bad: Record<string, string>[] = [
      { "sec-fetch-site": "cross-site" },
      { origin: "https://evil.test" },
      {},
    ];
    for (const h of bad) {
      const res = await call(h, token);
      expect(res.status).toBe(403);
      expect(res.cookies.get(NAME)).toBeUndefined();
    }
  });
});
