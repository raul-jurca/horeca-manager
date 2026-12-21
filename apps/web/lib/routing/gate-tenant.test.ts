import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NOT_FOUND_PATH } from "@/lib/domain/tenant-host";

const m = vi.hoisted(() => ({ lookupTenantId: vi.fn() }));
vi.mock("@/lib/tenant/proxy-tenant", () => ({ lookupTenantId: m.lookupTenantId }));
const item = vi.hoisted(() => ({ menuItemExists: vi.fn() }));
vi.mock("@/lib/tenant/proxy-menu-item", () => ({ menuItemExists: item.menuItemExists }));

import { gateTenantRequest } from "./gate-tenant";

const TENANT_ID = "11111111-1111-4111-8111-111111111111";
const PORT = "3119";

function req(path: string, host = `localhost:${PORT}`, method = "GET") {
  return new NextRequest(`http://localhost:${PORT}${path}`, { headers: { host }, method });
}

type Opts = {
  user?: { id: string } | null;
  authError?: { status?: number } | null;
  role?: string | null;
  memberError?: boolean;
};
function session({ user = null, authError = null, role = null, memberError = false }: Opts = {}) {
  const maybeSingle = vi.fn(async () =>
    memberError
      ? { data: null, error: { message: "boom" } }
      : { data: role ? { role } : null, error: null },
  );
  const eq2 = vi.fn(() => ({ maybeSingle }));
  const eq1 = vi.fn(() => ({ eq: eq2 }));
  const supabase = {
    auth: { getUser: vi.fn(async () => ({ data: { user }, error: authError })) },
    from: vi.fn(() => ({ select: () => ({ eq: eq1 }) })),
  };
  return {
    supabase: supabase as never,
    requestHeaders: new Headers(),
    spies: { supabase, eq1, eq2 },
  };
}
const noCookie = () => ({ supabase: null, requestHeaders: new Headers() });

beforeEach(() => {
  vi.unstubAllEnvs();
  vi.stubEnv("ROOT_DOMAIN", `localhost:${PORT}`);
  m.lookupTenantId.mockReset();
  m.lookupTenantId.mockResolvedValue(TENANT_ID);
  item.menuItemExists.mockReset();
  item.menuItemExists.mockResolvedValue(true);
});

describe("menu item route", () => {
  const ID = "22222222-2222-4222-8222-222222222222";
  const notFound = (res: Response | null) =>
    new URL(res!.headers.get("x-middleware-rewrite")!).pathname === NOT_FOUND_PATH;

  it("passes a real item through (path and subdomain form), scoped by tenant", async () => {
    expect(await gateTenantRequest(req(`/r/bistro/menu/${ID}`), noCookie())).toBeNull();
    expect(
      await gateTenantRequest(req(`/menu/${ID}`, `bistro.localhost:${PORT}`), noCookie()),
    ).toBeNull();
    expect(item.menuItemExists).toHaveBeenCalledWith(TENANT_ID, ID);
  });

  it("answers 404 for an unknown item or another tenant's item (path and subdomain)", async () => {
    item.menuItemExists.mockResolvedValue(false);
    expect(notFound(await gateTenantRequest(req(`/r/bistro/menu/${ID}`), noCookie()))).toBe(true);
    expect(
      notFound(await gateTenantRequest(req(`/menu/${ID}`, `bistro.localhost:${PORT}`), noCookie())),
    ).toBe(true);
  });

  it("answers 404 for a malformed id without touching the database", async () => {
    for (const bad of ["nope", "123", `${ID}x`, "%00", "AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA"]) {
      expect(notFound(await gateTenantRequest(req(`/r/bistro/menu/${bad}`), noCookie()))).toBe(
        true,
      );
    }
    expect(item.menuItemExists).not.toHaveBeenCalled();
  });

  it("answers 503 (not 404) when the lookup fails", async () => {
    item.menuItemExists.mockRejectedValue(new Error("db down"));
    const res = await gateTenantRequest(req(`/r/bistro/menu/${ID}`), noCookie());
    expect(res!.status).toBe(503);
  });

  it("does not look anything up for other public routes", async () => {
    for (const path of ["/r/bistro/menu", "/r/bistro/menu/a/b", "/r/bistro"]) {
      await gateTenantRequest(req(path), noCookie());
    }
    expect(item.menuItemExists).not.toHaveBeenCalled();
  });
});

describe("unknown tenant -> 404", () => {
  it("rewrites to the non-routable not-found path (any page, staff or public)", async () => {
    m.lookupTenantId.mockResolvedValue(null);
    for (const path of ["/r/ghost", "/r/ghost/manage", "/r/ghost/login"]) {
      const res = await gateTenantRequest(req(path), noCookie());
      expect(new URL(res!.headers.get("x-middleware-rewrite")!).pathname).toBe(NOT_FOUND_PATH);
    }
    const sub = await gateTenantRequest(req("/", `ghost.localhost:${PORT}`), noCookie());
    expect(new URL(sub!.headers.get("x-middleware-rewrite")!).pathname).toBe(NOT_FOUND_PATH);
  });

  it("ignores platform pages, /api and invalid or reserved slugs (routeRequest handles them)", async () => {
    for (const path of ["/", "/api/x", "/r/www", "/r/Bad_Slug"]) {
      expect(await gateTenantRequest(req(path), noCookie())).toBeNull();
    }
    expect(m.lookupTenantId).not.toHaveBeenCalled();
  });

  it("never serves another tenant's path on a tenant subdomain", async () => {
    const res = await gateTenantRequest(req("/r/other", `bistro.localhost:${PORT}`), noCookie());
    expect(res).toBeNull(); // routeRequest rewrites it to the 404 path
  });
});

describe("public pages", () => {
  it("pass through for any visitor", async () => {
    for (const path of ["/r/bistro", "/r/bistro/login", "/r/bistro/menu"]) {
      expect(await gateTenantRequest(req(path), noCookie())).toBeNull();
    }
  });

  it("do not fail when the tenant lookup errors", async () => {
    m.lookupTenantId.mockRejectedValue(new Error("db down"));
    expect(await gateTenantRequest(req("/r/bistro"), noCookie())).toBeNull();
  });
});

describe("staff areas, signed out -> 307 to login", () => {
  it.each([
    ["/r/bistro/manage", "localhost:3119", "/r/bistro/login?next=%2Fmanage"],
    ["/r/bistro/pos", "localhost:3119", "/r/bistro/login?next=%2Fpos"],
    ["/r/bistro/pos/tables?x=1", "localhost:3119", "/r/bistro/login?next=%2Fpos%2Ftables%3Fx%3D1"],
    ["/r/bistro/%6Danage", "localhost:3119", "/r/bistro/login?next=%2F%256Danage"],
  ])("%s", async (path, host, location) => {
    const res = await gateTenantRequest(req(path, host), noCookie());
    expect(res!.status).toBe(307);
    expect(res!.headers.get("cache-control")).toBe("no-store");
    expect(new URL(res!.headers.get("location")!, "http://localhost:3119").pathname).toBe(
      location.split("?")[0],
    );
    expect(res!.headers.get("location")!.endsWith(location.slice(location.indexOf("?")))).toBe(
      true,
    );
  });

  it("encodes next exactly once (never login?next=%252F...)", async () => {
    const res = await gateTenantRequest(req("/r/bistro/manage"), noCookie());
    const location = res!.headers.get("location")!;
    expect(location).toContain("next=%2Fmanage");
    expect(location).not.toContain("%25");
  });

  it("stays on the host the visitor used: subdomain form keeps the subdomain", async () => {
    const res = await gateTenantRequest(req("/manage", `bistro.localhost:${PORT}`), noCookie());
    expect(res!.status).toBe(307);
    expect(res!.headers.get("location")).toBe(
      `http://bistro.localhost:${PORT}/login?next=%2Fmanage`,
    );
  });

  it("falls back to the request origin for a malformed Host header", async () => {
    const res = await gateTenantRequest(req("/r/bistro/manage", "evil.com/x y"), noCookie());
    expect(res!.status).toBe(307);
    expect(res!.headers.get("location")).not.toContain("evil");
  });

  it("treats a rejected token (no user) like signed out", async () => {
    const s = session({ user: null, authError: { status: 400 } });
    expect((await gateTenantRequest(req("/r/bistro/manage"), s))!.status).toBe(307);
  });

  it("answers 503, not a redirect, when Supabase Auth is down", async () => {
    const s = session({ user: null, authError: { status: 503 } });
    expect((await gateTenantRequest(req("/r/bistro/manage"), s))!.status).toBe(503);
    const net = session({ user: null, authError: { status: 0 } });
    expect((await gateTenantRequest(req("/r/bistro/pos"), net))!.status).toBe(503);
  });

  it("answers 503 for a staff area when the tenant lookup fails", async () => {
    m.lookupTenantId.mockRejectedValue(new Error("db down"));
    expect((await gateTenantRequest(req("/r/bistro/manage"), noCookie()))!.status).toBe(503);
  });
});

describe("staff areas, signed in", () => {
  const rewriteTo = (res: Response | null) =>
    res?.headers.get("x-middleware-rewrite")
      ? new URL(res.headers.get("x-middleware-rewrite")!).pathname
      : null;

  it("403 (rewrite to the access-denied handler) for a waiter on /manage", async () => {
    const s = session({ user: { id: "u1" }, role: "waiter" });
    const res = await gateTenantRequest(req("/r/bistro/manage"), s);
    expect(rewriteTo(res)).toBe("/r/bistro/access-denied");
  });

  it("403 for a signed-in non-member (other tenant) on /manage and /pos, subdomain too", async () => {
    const s1 = session({ user: { id: "u1" }, role: null });
    expect(rewriteTo(await gateTenantRequest(req("/r/bistro/manage"), s1))).toBe(
      "/r/bistro/access-denied",
    );
    const s2 = session({ user: { id: "u1" }, role: null });
    expect(rewriteTo(await gateTenantRequest(req("/pos", `bistro.localhost:${PORT}`), s2))).toBe(
      "/r/bistro/access-denied",
    );
  });

  it("403 on an unknown role value instead of crashing", async () => {
    const s = session({ user: { id: "u1" }, role: "janitor" });
    expect(rewriteTo(await gateTenantRequest(req("/r/bistro/pos"), s))).toBe(
      "/r/bistro/access-denied",
    );
  });

  it("lets members through: waiter on /pos, manager and owner on /manage", async () => {
    for (const [path, role] of [
      ["/r/bistro/pos", "waiter"],
      ["/r/bistro/manage", "manager"],
      ["/r/bistro/manage/x", "owner"],
    ] as const) {
      const s = session({ user: { id: "u1" }, role });
      expect(await gateTenantRequest(req(path), s)).toBeNull();
    }
  });

  it("looks the membership up by the route's tenant id and the verified user id", async () => {
    const s = session({ user: { id: "user-9" }, role: "waiter" });
    await gateTenantRequest(req("/r/bistro/pos"), s);
    expect(s.spies.supabase.from).toHaveBeenCalledWith("tenant_members");
    expect(s.spies.eq1).toHaveBeenCalledWith("tenant_id", TENANT_ID);
    expect(s.spies.eq2).toHaveBeenCalledWith("user_id", "user-9");
  });

  it("answers 503 when the membership query fails", async () => {
    const s = session({ user: { id: "u1" }, memberError: true });
    expect((await gateTenantRequest(req("/r/bistro/manage"), s))!.status).toBe(503);
  });
});
