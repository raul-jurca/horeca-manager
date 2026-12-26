import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { REAUTH_COOKIES } from "@/lib/auth/reauth-token-core";
import type { ResponseEffects } from "./manage-token";

// Spec 009 amendment 3, AC 9 to 11 and 19: the gate of a deactivated restaurant.
const m = vi.hoisted(() => ({ lookupTenant: vi.fn() }));
vi.mock("@/lib/tenant/proxy-tenant", () => ({ lookupTenant: m.lookupTenant }));
vi.mock("@/lib/tenant/proxy-menu-item", () => ({ menuItemExists: vi.fn(async () => true) }));
vi.mock("@/lib/tenant/proxy-plan", () => ({ missingTenantFeature: vi.fn(async () => null) }));

import { gateTenantRequest } from "./gate-tenant";

const TENANT_ID = "11111111-1111-4111-8111-111111111111";
const PORT = "3119";
const TOKEN = "0123456789abcdef0123456789abcdef";

const req = (path: string, host = `localhost:${PORT}`, method = "GET") =>
  new NextRequest(`http://localhost:${PORT}${path}`, { headers: { host }, method });

/** A session that fails the test when asked anything: the gate must answer before it looks at the user. */
function untouchedSession() {
  const fail = () => {
    throw new Error("the gate asked about the user of a deactivated restaurant");
  };
  return {
    supabase: { auth: { getUser: fail, getClaims: fail }, rpc: fail } as never,
    requestHeaders: new Headers(),
  };
}

const rewriteOf = (res: Response | null) =>
  res ? new URL(res.headers.get("x-middleware-rewrite") ?? "http://none/").pathname : null;

beforeEach(() => {
  vi.unstubAllEnvs();
  vi.stubEnv("ROOT_DOMAIN", `localhost:${PORT}`);
  m.lookupTenant.mockReset();
  m.lookupTenant.mockResolvedValue({ id: TENANT_ID, deactivated: true });
});

describe("a deactivated restaurant: staff areas", () => {
  it.each(["/pos", "/pos/kitchen", "/manage", "/manage/settings", "/account"])(
    "answers the tenant-off page for %s, before asking who the user is",
    async (path) => {
      const res = await gateTenantRequest(req(`/r/bistro${path}`), untouchedSession());
      expect(rewriteOf(res)).toBe("/r/bistro/tenant-off");
    },
  );

  it("does the same on the subdomain form", async () => {
    const res = await gateTenantRequest(
      req("/pos", `bistro.localhost:${PORT}`),
      untouchedSession(),
    );
    expect(rewriteOf(res)).toBe("/r/bistro/tenant-off");
  });

  it("answers a Server Action POST with the same page (fail closed)", async () => {
    const res = await gateTenantRequest(
      new NextRequest(`http://localhost:${PORT}/r/bistro/pos`, {
        method: "POST",
        headers: { host: `localhost:${PORT}`, "next-action": "abc" },
      }),
      untouchedSession(),
    );
    expect(rewriteOf(res)).toBe("/r/bistro/tenant-off");
  });

  it("revokes the manage cookie on a /manage request, and only there", async () => {
    const manage: ResponseEffects = { cookies: [] };
    await gateTenantRequest(req("/r/bistro/manage"), untouchedSession(), manage);
    expect(manage.cookies.map((c) => c.name)).toEqual([REAUTH_COOKIES.manage.name]);
    expect((manage.cookies[0]!.options as { maxAge?: number }).maxAge).toBe(0);

    const pos: ResponseEffects = { cookies: [] };
    await gateTenantRequest(req("/r/bistro/pos"), untouchedSession(), pos);
    expect(pos.cookies).toEqual([]);
  });
});

describe("a deactivated restaurant: public pages", () => {
  it.each([
    "", // the home page, /r/bistro
    "/menu",
    "/menu/22222222-2222-4222-8222-222222222222",
    "/book",
    "/queue",
    "/queue/screen",
    "/queue/%73creen",
  ])("answers the tenant-closed page for %s", async (path) => {
    const res = await gateTenantRequest(req(`/r/bistro${path}`), untouchedSession());
    expect(rewriteOf(res)).toBe("/r/bistro/tenant-closed");
  });

  it("does the same on the subdomain form", async () => {
    const res = await gateTenantRequest(
      req("/menu", `bistro.localhost:${PORT}`),
      untouchedSession(),
    );
    expect(rewriteOf(res)).toBe("/r/bistro/tenant-closed");
  });

  it.each([
    `/book/${TOKEN}`,
    `/book/${TOKEN}/calendar.ics`,
    `/queue/${TOKEN}`,
    "/login",
    "/forgot-password",
  ])("does not rewrite %s (the guest's links and the sign-in pages)", async (path) => {
    expect(await gateTenantRequest(req(`/r/bistro${path}`), untouchedSession())).toBeNull();
    expect(
      await gateTenantRequest(req(path, `bistro.localhost:${PORT}`), untouchedSession()),
    ).toBeNull();
  });

  it("does not rewrite a guest's Server Action POST to the booking link", async () => {
    const res = await gateTenantRequest(
      req(`/r/bistro/book/${TOKEN}`, `localhost:${PORT}`, "POST"),
      untouchedSession(),
    );
    expect(res).toBeNull();
  });
});

describe("an active restaurant is unaffected", () => {
  it("passes its public pages through and still gates its staff areas", async () => {
    m.lookupTenant.mockResolvedValue({ id: TENANT_ID, deactivated: false });
    expect(await gateTenantRequest(req("/r/bistro/menu"), untouchedSession())).toBeNull();
    expect(await gateTenantRequest(req("/r/bistro"), untouchedSession())).toBeNull();
    const signedOut = {
      supabase: { auth: { getUser: async () => ({ data: { user: null }, error: null }) } } as never,
      requestHeaders: new Headers(),
    };
    const res = await gateTenantRequest(req("/r/bistro/pos"), signedOut);
    expect(res!.status).toBe(307);
  });
});

describe("a restaurant deactivated inside the 30-second cache window", () => {
  const USER = "55555555-5555-4555-8555-555555555555";
  /** A signed-in user for whom `member_context` has no row (is_member is false for a deactivated tenant). */
  function nonMember() {
    return {
      supabase: {
        auth: {
          getUser: async () => ({ data: { user: { id: USER } }, error: null }),
          getClaims: async () => ({ data: { claims: { session_id: "s" } }, error: null }),
        },
        rpc: (name: string) =>
          name === "member_context"
            ? { maybeSingle: async () => ({ data: null, error: null }) }
            : Promise.resolve({ data: false, error: null }),
      } as never,
      requestHeaders: new Headers(),
    };
  }
  /** The cached lookup still says active; a fresh one says what the database says now. */
  function lookups(fresh: unknown) {
    m.lookupTenant.mockImplementation(async (_slug: string, opts?: { fresh?: boolean }) => {
      if (opts?.fresh) {
        if (fresh instanceof Error) throw fresh;
        return fresh;
      }
      return { id: TENANT_ID, deactivated: false };
    });
  }

  it("shows its member the tenant-off page, not 'access denied'", async () => {
    lookups({ id: TENANT_ID, deactivated: true });
    const effects: ResponseEffects = { cookies: [] };
    const res = await gateTenantRequest(req("/r/bistro/manage"), nonMember(), effects);
    expect(rewriteOf(res)).toBe("/r/bistro/tenant-off");
    expect(effects.cookies.map((c) => c.name)).toEqual([REAUTH_COOKIES.manage.name]);
  });

  it("keeps 'access denied' for someone who is simply not a member of an active restaurant", async () => {
    lookups({ id: TENANT_ID, deactivated: false });
    const res = await gateTenantRequest(req("/r/bistro/pos"), nonMember());
    expect(rewriteOf(res)).toBe("/r/bistro/access-denied");
  });

  it("keeps 'access denied' when the fresh lookup fails (fail closed)", async () => {
    lookups(new Error("db down"));
    const res = await gateTenantRequest(req("/r/bistro/pos"), nonMember());
    expect(rewriteOf(res)).toBe("/r/bistro/access-denied");
  });
});

describe("a deactivated restaurant: public Server Actions", () => {
  it("lets a public Server Action POST through, so the action's own database check answers", async () => {
    const request = new NextRequest(`http://localhost:${PORT}/r/bistro/queue`, {
      method: "POST",
      headers: { host: `localhost:${PORT}`, "next-action": "abc123" },
    });
    expect(await gateTenantRequest(request, untouchedSession())).toBeNull();
  });
});

describe("the proxy's mark on its rewrites (issue #238)", () => {
  const MARK = "x-middleware-request-x-hm-proxy-rewrite";

  it.each(["/r/bistro/pos", "/r/bistro/manage", "/r/bistro/menu", "/r/bistro"])(
    "marks the rewrite of %s to tenant-off or tenant-closed",
    async (path) => {
      const res = await gateTenantRequest(req(path), untouchedSession());
      expect(rewriteOf(res)).toMatch(/\/tenant-(off|closed)$/);
      expect(res!.headers.get(MARK)).toBe("1");
    },
  );

  it("marks the subdomain form too", async () => {
    const res = await gateTenantRequest(
      req("/menu", `bistro.localhost:${PORT}`),
      untouchedSession(),
    );
    expect(res!.headers.get(MARK)).toBe("1");
  });

  it("marks the rewrite of a member who meets a restaurant deactivated inside the cache window", async () => {
    m.lookupTenant.mockImplementation(async (_s: string, opts?: { fresh?: boolean }) => ({
      id: TENANT_ID,
      deactivated: opts?.fresh === true,
    }));
    const res = await gateTenantRequest(req("/r/bistro/pos"), {
      supabase: {
        auth: {
          getUser: async () => ({ data: { user: { id: TENANT_ID } }, error: null }),
          getClaims: async () => ({ data: { claims: { session_id: "s" } }, error: null }),
        },
        rpc: () => ({ maybeSingle: async () => ({ data: null, error: null }) }),
      } as never,
      requestHeaders: new Headers(),
    });
    expect(rewriteOf(res)).toBe("/r/bistro/tenant-off");
    expect(res!.headers.get(MARK)).toBe("1");
  });

  it("keeps the headers the session forwarded, next to the mark", async () => {
    const session = { ...untouchedSession(), requestHeaders: new Headers({ "x-keep": "yes" }) };
    const res = await gateTenantRequest(req("/r/bistro/menu"), session);
    expect(res!.headers.get("x-middleware-request-x-keep")).toBe("yes");
    expect(res!.headers.get(MARK)).toBe("1");
  });

  it("does not mark any other rewrite: unknown tenant, access denied, not in plan", async () => {
    m.lookupTenant.mockResolvedValue(null);
    const unknown = await gateTenantRequest(req("/r/bistro/menu"), untouchedSession());
    expect(rewriteOf(unknown)).toBe("/_not-found-tenant");
    expect(unknown!.headers.get(MARK)).toBeNull();
  });

  it("passes a direct visit to the internal route of an active restaurant through unmarked", async () => {
    m.lookupTenant.mockResolvedValue({ id: TENANT_ID, deactivated: false });
    expect(await gateTenantRequest(req("/r/bistro/tenant-closed"), untouchedSession())).toBeNull();
  });
});
