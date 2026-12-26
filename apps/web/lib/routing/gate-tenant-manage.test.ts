import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { FEATURES, planIncludes } from "@repo/shared";
import { REAUTH_COOKIES, signReauthToken } from "@/lib/auth/reauth-token-core";

const m = vi.hoisted(() => ({ lookupTenant: vi.fn() }));
vi.mock("@/lib/tenant/proxy-tenant", () => ({ lookupTenant: m.lookupTenant }));
vi.mock("@/lib/tenant/proxy-menu-item", () => ({ menuItemExists: vi.fn() }));
vi.mock("@/lib/tenant/proxy-plan", () => ({ missingTenantFeature: vi.fn() }));

import { gateTenantRequest } from "./gate-tenant";
import type { ResponseEffects } from "./manage-token";

const TENANT_ID = "11111111-1111-4111-8111-111111111111";
const OTHER_TENANT = "22222222-2222-4222-8222-222222222222";
const USER = "55555555-5555-4555-8555-555555555555";
const PORT = "3119";
const SESSION_ID = "sess-1";
const COOKIE = REAUTH_COOKIES.manage.name;

const token = (o: { sub?: string; tid?: string; now?: number } = {}) =>
  signReauthToken(
    { sub: o.sub ?? USER, scope: "manage", tid: o.tid ?? TENANT_ID, sid: SESSION_ID },
    { now: o.now ?? Date.now() },
  );

function req(
  path: string,
  headers: Record<string, string> = {},
  method = "GET",
  host = `localhost:${PORT}`,
) {
  return new NextRequest(`http://localhost:${PORT}${path}`, {
    method,
    headers: { host, ...headers },
  });
}

const orderRow = vi.hoisted(() => ({ result: { data: { id: "x" }, error: null } as unknown }));
function session(role: string | null = "manager", user: { id: string } | null = { id: USER }) {
  const maybeSingle = vi.fn(async () => ({
    data: role
      ? {
          role,
          display_name: "Test",
          plan_code: "full",
          features: FEATURES.filter((f) => planIncludes("full", f)),
        }
      : null,
    error: null,
  }));
  return {
    supabase: {
      auth: {
        getUser: vi.fn(async () => ({ data: { user }, error: null })),
        getClaims: vi.fn(async () => ({
          data: { claims: { session_id: SESSION_ID } },
          error: null,
        })),
      },
      rpc: vi.fn(() => ({ maybeSingle })),
      from: vi.fn(() => {
        const q = {
          select: () => q,
          eq: vi.fn(() => q),
          maybeSingle: vi.fn(async () => orderRow.result),
        };
        return q;
      }),
    } as never,
    requestHeaders: new Headers(),
  };
}

const gate = (r: NextRequest, s = session()) => {
  const effects: ResponseEffects = { cookies: [] };
  return gateTenantRequest(r, s, effects).then((res) => ({ res, effects }));
};
const withToken = (t = token()) => ({ cookie: `${COOKIE}=${t}` });
const location = (res: Response | null) => {
  const raw = res?.headers.get("location");
  return raw ? new URL(raw) : null;
};

beforeEach(() => {
  vi.unstubAllEnvs();
  vi.stubEnv("ROOT_DOMAIN", `localhost:${PORT}`);
  m.lookupTenant.mockReset();
  m.lookupTenant.mockResolvedValue({ id: TENANT_ID, deactivated: false });
});

describe("/manage token bound to the Supabase session (L3)", () => {
  const withSession = (id: string | null) => {
    const s = session();
    (s.supabase as unknown as { auth: { getClaims: unknown } }).auth.getClaims = vi.fn(
      async () => ({
        data: id ? { claims: { session_id: id } } : null,
        error: null,
      }),
    );
    return s;
  };

  it("a token issued in another session is no token", async () => {
    const { res } = await gate(req("/r/bistro/manage/qr", withToken()), withSession("sess-2"));
    expect(res!.status).toBe(307);
    expect(location(res)!.pathname).toBe("/r/bistro/manage/unlock");
  });

  it("a session without an id never opens /manage", async () => {
    const { res } = await gate(req("/r/bistro/manage", withToken()), withSession(null));
    expect(res!.status).toBe(307);
  });

  it("the same session passes", async () => {
    const { res } = await gate(req("/r/bistro/manage", withToken()), withSession("sess-1"));
    expect(res).toBeNull();
  });
});

describe("/manage without a manage token", () => {
  it("307s to /manage/unlock with next, in the path form", async () => {
    const { res } = await gate(req("/r/bistro/manage/qr"));
    expect(res!.status).toBe(307);
    const url = location(res)!;
    expect(url.pathname).toBe("/r/bistro/manage/unlock");
    expect(url.searchParams.get("next")).toBe("/manage/qr");
    expect(res!.headers.get("cache-control")).toBe("no-store");
  });

  it("307s on the subdomain form, staying on the visitor's host", async () => {
    const { res } = await gate(req("/manage", {}, "GET", `bistro.localhost:${PORT}`));
    const url = location(res)!;
    expect(url.host).toBe(`bistro.localhost:${PORT}`);
    expect(url.pathname).toBe("/manage/unlock");
    expect(url.searchParams.get("next")).toBe("/manage");
  });

  it("keeps the query of next and drops an unsafe one", async () => {
    const { res } = await gate(req("/r/bistro/manage/menu?tab=2"));
    expect(location(res)!.searchParams.get("next")).toBe("/manage/menu?tab=2");
  });

  it("leaves the unlock page open to a signed-in manager, with no cookie effects", async () => {
    const { res, effects } = await gate(req("/r/bistro/manage/unlock"));
    expect(res).toBeNull();
    expect(effects.cookies).toEqual([]);
  });

  it("does not leave the unlock page open to encoded or suffixed spellings", async () => {
    for (const path of [
      "/r/bistro/manage/unlock.rsc",
      "/r/bistro/manage/unlock;x",
      "/r/bistro/%6Danage/qr",
      "/r/bistro/manage/unlock/..%2Fqr",
    ]) {
      const { res } = await gate(req(path));
      expect(res?.status, path).toBe(307);
    }
  });

  it("still checks session and role first: signed out -> login, waiter -> 403, even on unlock", async () => {
    const out = await gate(req("/r/bistro/manage/unlock"), session("manager", null));
    expect(location(out.res)!.pathname).toBe("/r/bistro/login");
    const waiter = await gate(req("/r/bistro/manage/unlock"), session("waiter"));
    expect(waiter.res!.headers.get("x-middleware-rewrite")).toContain("/access-denied");
    expect(location(waiter.res)).toBeNull();
  });

  it("lets a Server Action POST through: the action answers reauth_required itself", async () => {
    const { res } = await gate(req("/r/bistro/manage/qr", { "next-action": "abc" }, "POST"));
    expect(res).toBeNull();
  });

  it("does not let a bare POST (no Next-Action header) skip the redirect", async () => {
    const { res } = await gate(req("/r/bistro/manage/qr", {}, "POST"));
    expect(res!.status).toBe(307);
  });
});

describe("/manage with a manage token", () => {
  const DOC = { "sec-fetch-mode": "navigate", "sec-fetch-dest": "document" };

  it("passes and slides the token on a top-level page load", async () => {
    const { res, effects } = await gate(req("/r/bistro/manage", { ...withToken(), ...DOC }));
    expect(res).toBeNull();
    expect(effects.cookies).toHaveLength(1);
    expect(effects.cookies[0]).toMatchObject({
      name: COOKIE,
      options: { httpOnly: true, path: "/" },
    });
    expect(effects.cookies[0]!.value).not.toBe("");
  });

  it("does NOT slide on an RSC fetch (production cannot tell it from a prefetch; ManageExit slides on client moves) nor on a Server Action POST (the action slides it itself)", async () => {
    const rsc = await gate(
      req("/r/bistro/manage", {
        ...withToken(),
        rsc: "1",
        "sec-fetch-mode": "cors",
        "sec-fetch-dest": "empty",
      }),
    );
    expect(rsc.res).toBeNull();
    expect(rsc.effects.cookies).toEqual([]);
    const bare = await gate(req("/r/bistro/manage", withToken()));
    expect(bare.res).toBeNull();
    expect(bare.effects.cookies).toEqual([]);
    const action = await gate(
      req("/r/bistro/manage", { ...withToken(), "next-action": "a" }, "POST"),
    );
    expect(action.res).toBeNull();
    expect(action.effects.cookies).toEqual([]);
  });

  it.each([
    ["Next-Router-Prefetch", "1"],
    ["Next-Router-Segment-Prefetch", "/_tree"],
    ["Purpose", "prefetch"],
    ["Sec-Purpose", "prefetch"],
  ])("passes but does NOT slide on a prefetch (%s)", async (name, value) => {
    const { res, effects } = await gate(
      req("/r/bistro/manage/qr", { ...withToken(), ...DOC, [name]: value }),
    );
    expect(res).toBeNull();
    expect(effects.cookies).toEqual([]);
  });

  it("is bound to the ROUTE tenant: a token for another tenant is refused", async () => {
    const { res } = await gate(req("/r/bistro/manage", withToken(token({ tid: OTHER_TENANT }))));
    expect(res!.status).toBe(307);
    expect(location(res)!.pathname).toBe("/r/bistro/manage/unlock");
  });

  it("is bound to the signed-in user: another user's token is refused", async () => {
    const { res } = await gate(req("/r/bistro/manage", withToken(token({ sub: "someone-else" }))));
    expect(res!.status).toBe(307);
  });

  it("refuses an idle token and a garbage cookie", async () => {
    const idle = token({ now: Date.now() - 11 * 60_000 });
    expect((await gate(req("/r/bistro/manage", withToken(idle)))).res!.status).toBe(307);
    expect((await gate(req("/r/bistro/manage", withToken("junk")))).res!.status).toBe(307);
  });

  it("an admin-scope token is not a manage token", async () => {
    const admin = signReauthToken({ sub: USER, scope: "admin", sid: "sess-x" });
    const { res } = await gate(req("/r/bistro/manage", { cookie: `${COOKIE}=${admin}` }));
    expect(res!.status).toBe(307);
  });

  it("a demoted member gets the 403 and the token is revoked, even with a valid token", async () => {
    const { res, effects } = await gate(req("/r/bistro/manage", withToken()), session("waiter"));
    expect(res!.headers.get("x-middleware-rewrite")).toContain("/access-denied");
    expect(effects.cookies).toEqual([expect.objectContaining({ name: COOKIE, value: "" })]);
  });

  it("a removed or turned-off member (no member_context row) is revoked too", async () => {
    const { effects } = await gate(req("/r/bistro/manage", withToken()), session(null));
    expect(effects.cookies).toEqual([expect.objectContaining({ name: COOKIE, value: "" })]);
  });

  it("answers 503 when the signing secret is unusable in production", async () => {
    const t = token();
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("REAUTH_TOKEN_SECRET", "");
    const { res } = await gate(req("/r/bistro/manage", withToken(t)));
    expect(res!.status).toBe(503);
  });

  it("the other staff areas ask for no manage token", async () => {
    for (const path of ["/r/bistro/pos", "/r/bistro/account"]) {
      const { res, effects } = await gate(req(path));
      expect(res, path).toBeNull();
      expect(effects.cookies).toEqual([]);
    }
  });
});

describe("a turned-off member (no member_context row)", () => {
  const sessionWithOff = (off: boolean | null, error = false) => {
    const base = session(null);
    const rpc = vi.fn((name: string) =>
      name === "my_membership_off"
        ? Promise.resolve({ data: off, error: error ? { message: "boom" } : null })
        : { maybeSingle: async () => ({ data: null, error: null }) },
    );
    return {
      ...base,
      supabase: { auth: (base.supabase as never as { auth: unknown }).auth, rpc } as never,
      rpc,
    };
  };
  const target = (res: Response | null) =>
    new URL(res!.headers.get("x-middleware-rewrite")!).pathname;

  it("gets the access-off page on /manage, /pos and /account, and is asked for the route's tenant id", async () => {
    for (const path of ["/r/bistro/manage", "/r/bistro/pos", "/r/bistro/account"]) {
      const s = sessionWithOff(true);
      const { res } = await gate(req(path), s);
      expect(target(res), path).toBe("/r/bistro/access-off");
      expect(s.rpc).toHaveBeenCalledWith("my_membership_off", { p_tenant_id: TENANT_ID });
    }
  });

  it("a stranger, or a failed lookup, gets the plain access-denied page", async () => {
    expect(target((await gate(req("/r/bistro/pos"), sessionWithOff(false))).res)).toBe(
      "/r/bistro/access-denied",
    );
    expect(target((await gate(req("/r/bistro/pos"), sessionWithOff(null, true))).res)).toBe(
      "/r/bistro/access-denied",
    );
  });

  it("works on the subdomain form too", async () => {
    const { res } = await gate(
      req("/pos", {}, "GET", `bistro.localhost:${PORT}`),
      sessionWithOff(true),
    );
    expect(target(res)).toBe("/r/bistro/access-off");
  });

  it("a signed-out visitor is never asked", async () => {
    const s = sessionWithOff(true);
    (s.supabase as unknown as { auth: { getUser: unknown } }).auth.getUser = vi.fn(async () => ({
      data: { user: null },
      error: null,
    }));
    const { res } = await gate(req("/r/bistro/pos"), s);
    expect(res!.status).toBe(307);
    expect(s.rpc).not.toHaveBeenCalled();
  });
});

describe("/manage/activity/orders/<id>: a real 404 for an order that is not there (spec 006 amendment 1 AC 1)", () => {
  const ORDER = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const open = (id: string) => gate(req(`/r/bistro/manage/activity/orders/${id}`, withToken()));
  beforeEach(() => {
    orderRow.result = { data: { id: ORDER }, error: null };
  });

  it("lets an order of the tenant through, asking for it by the route's tenant", async () => {
    const s = session();
    const { res } = await gate(req(`/r/bistro/manage/activity/orders/${ORDER}`, withToken()), s);
    expect(res).toBeNull();
    const from = (s.supabase as unknown as { from: ReturnType<typeof vi.fn> }).from;
    expect(from).toHaveBeenCalledWith("orders");
    const eq = (from.mock.results[0]!.value as { eq: ReturnType<typeof vi.fn> }).eq;
    expect(eq).toHaveBeenCalledWith("tenant_id", TENANT_ID);
    expect(eq).toHaveBeenCalledWith("id", ORDER);
  });

  it("works on the subdomain form too", async () => {
    orderRow.result = { data: null, error: null };
    const s = session();
    const { res } = await gate(
      req(`/manage/activity/orders/${ORDER}`, withToken(), "GET", `bistro.localhost:${PORT}`),
      s,
    );
    expect(res?.headers.get("x-middleware-rewrite")).toMatch(/_not-found-tenant/);
    const from = (s.supabase as unknown as { from: ReturnType<typeof vi.fn> }).from;
    const eq = (from.mock.results[0]!.value as { eq: ReturnType<typeof vi.fn> }).eq;
    expect(eq).toHaveBeenCalledWith("tenant_id", TENANT_ID);
  });

  it("rewrites an unknown order to the 404 page", async () => {
    orderRow.result = { data: null, error: null };
    const { res } = await open(ORDER);
    expect(res?.headers.get("x-middleware-rewrite")).toMatch(/_not-found-tenant/);
  });

  it("rewrites a malformed id to the 404 page without asking the database", async () => {
    const s = session();
    const { res } = await gate(
      req("/r/bistro/manage/activity/orders/not-an-order", withToken()),
      s,
    );
    expect(res?.headers.get("x-middleware-rewrite")).toMatch(/_not-found-tenant/);
    expect(
      (s.supabase as unknown as { from: ReturnType<typeof vi.fn> }).from,
    ).not.toHaveBeenCalled();
  });

  it("answers 503 when the lookup fails", async () => {
    orderRow.result = { data: null, error: { code: "XX000" } };
    expect((await open(ORDER)).res?.status).toBe(503);
  });

  it("asks for the password first: without a token the visitor learns nothing about the order", async () => {
    orderRow.result = { data: null, error: null };
    const { res } = await gate(req(`/r/bistro/manage/activity/orders/${ORDER}`));
    expect(res?.status).toBe(307);
    expect(location(res)?.pathname).toMatch(/manage\/unlock$/);
  });

  it("does not look at other pages", async () => {
    orderRow.result = { data: null, error: null };
    expect((await gate(req("/r/bistro/manage/activity", withToken()))).res).toBeNull();
  });
});
