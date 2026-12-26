import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { FEATURES, planIncludes, type PlanCode } from "@repo/shared";
import { NOT_FOUND_PATH } from "@/lib/domain/tenant-host";
import { REAUTH_COOKIES, signReauthToken } from "@/lib/auth/reauth-token-core";

const m = vi.hoisted(() => ({ lookupTenant: vi.fn() }));
vi.mock("@/lib/tenant/proxy-tenant", () => ({ lookupTenant: m.lookupTenant }));
const item = vi.hoisted(() => ({ menuItemExists: vi.fn() }));
vi.mock("@/lib/tenant/proxy-menu-item", () => ({ menuItemExists: item.menuItemExists }));

const plan = vi.hoisted(() => ({ missingTenantFeature: vi.fn() }));
vi.mock("@/lib/tenant/proxy-plan", () => ({ missingTenantFeature: plan.missingTenantFeature }));

import { gateTenantRequest } from "./gate-tenant";

const TENANT_ID = "11111111-1111-4111-8111-111111111111";
const PORT = "3119";
const SESSION_ID = "sess-1";

function req(
  path: string,
  host = `localhost:${PORT}`,
  method = "GET",
  headers: Record<string, string> = {},
) {
  return new NextRequest(`http://localhost:${PORT}${path}`, {
    headers: { host, ...headers },
    method,
  });
}

/** A valid manage token cookie header for `/manage` requests of this suite's tenant. */
const manageCookie = (sub: string, tid = TENANT_ID) =>
  `${REAUTH_COOKIES.manage.name}=${signReauthToken({ sub, scope: "manage", tid, sid: SESSION_ID })}`;

type Opts = {
  user?: { id: string } | null;
  authError?: { status?: number } | null;
  role?: string | null;
  memberError?: boolean;
  /** Plan of the tenant; its features are derived from the shared tier table. */
  plan?: PlanCode;
  /** Overrides the plan's features (e.g. a kds-only plan). */
  features?: readonly string[];
};
function session({
  user = null,
  authError = null,
  role = null,
  memberError = false,
  plan = "full",
  features,
}: Opts = {}) {
  const maybeSingle = vi.fn(async () =>
    memberError
      ? { data: null, error: { message: "boom" } }
      : {
          data: role
            ? {
                role,
                display_name: "Test Member",
                plan_code: plan,
                features: features ?? FEATURES.filter((f) => planIncludes(plan, f)),
              }
            : null,
          error: null,
        },
  );
  const rpc = vi.fn(() => ({ maybeSingle }));
  const supabase = {
    auth: {
      getUser: vi.fn(async () => ({ data: { user }, error: authError })),
      getClaims: vi.fn(async () => ({ data: { claims: { session_id: SESSION_ID } }, error: null })),
    },
    rpc,
  };
  return { supabase: supabase as never, requestHeaders: new Headers(), spies: { supabase, rpc } };
}
const noCookie = () => ({ supabase: null, requestHeaders: new Headers() });

beforeEach(() => {
  vi.unstubAllEnvs();
  vi.stubEnv("ROOT_DOMAIN", `localhost:${PORT}`);
  m.lookupTenant.mockReset();
  m.lookupTenant.mockResolvedValue({ id: TENANT_ID, deactivated: false });
  item.menuItemExists.mockReset();
  item.menuItemExists.mockResolvedValue(true);
  plan.missingTenantFeature.mockReset();
  plan.missingTenantFeature.mockResolvedValue(null);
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
    m.lookupTenant.mockResolvedValue(null);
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
    expect(m.lookupTenant).not.toHaveBeenCalled();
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
    m.lookupTenant.mockRejectedValue(new Error("db down"));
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
    m.lookupTenant.mockRejectedValue(new Error("db down"));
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

  it("answers 503 on an unknown role value instead of guessing", async () => {
    const s = session({ user: { id: "u1" }, role: "janitor" });
    expect((await gateTenantRequest(req("/r/bistro/pos"), s))!.status).toBe(503);
  });

  it("lets members through: waiter on /pos, manager and owner on /manage", async () => {
    for (const [path, role] of [
      ["/r/bistro/pos", "waiter"],
      ["/r/bistro/manage", "manager"],
      ["/r/bistro/manage/x", "owner"],
    ] as const) {
      const s = session({ user: { id: "u1" }, role });
      const headers: Record<string, string> = path.includes("/manage")
        ? { cookie: manageCookie("u1") }
        : {};
      expect(await gateTenantRequest(req(path, undefined, "GET", headers), s)).toBeNull();
    }
  });

  it("reads role and plan in one member_context call, by the route's tenant id", async () => {
    const s = session({ user: { id: "user-9" }, role: "waiter" });
    await gateTenantRequest(req("/r/bistro/pos"), s);
    expect(s.spies.rpc).toHaveBeenCalledTimes(1);
    expect(s.spies.rpc).toHaveBeenCalledWith("member_context", { p_tenant_id: TENANT_ID });
  });

  it("answers 503 when the membership query fails", async () => {
    const s = session({ user: { id: "u1" }, memberError: true });
    expect((await gateTenantRequest(req("/r/bistro/manage"), s))!.status).toBe(503);
  });
});

describe("staff routes, locked plan feature -> 403 Not in your plan", () => {
  const rewrite = (res: Response | null) => {
    const raw = res?.headers.get("x-middleware-rewrite");
    if (!raw) return null;
    const url = new URL(raw);
    return `${url.pathname}${url.search}`;
  };
  const gate = (path: string, opts: Opts, host?: string) =>
    gateTenantRequest(
      req(path, host, "GET", { cookie: manageCookie("u1") }),
      session({ user: { id: "u1" }, ...opts }),
    );

  it("locks /pos on the Menu plan, naming the feature", async () => {
    expect(rewrite(await gate("/r/bistro/pos", { role: "owner", plan: "menu" }))).toBe(
      "/r/bistro/not-in-plan/pos",
    );
    expect(
      rewrite(
        await gate("/pos/tables", { role: "waiter", plan: "menu" }, `bistro.localhost:${PORT}`),
      ),
    ).toBe("/r/bistro/not-in-plan/pos");
  });

  it("carries the feature in the PATH, never the query (root cause: a handler behind a rewrite sees the original URL, so a rewritten ?feature= is lost and the handler answered 404)", async () => {
    for (const [path, host] of [
      ["/r/bistro/pos", undefined],
      ["/pos", `bistro.localhost:${PORT}`],
    ] as const) {
      const res = await gate(path, { role: "waiter", plan: "menu" }, host);
      const url = new URL(res!.headers.get("x-middleware-rewrite")!);
      expect(url.pathname).toBe("/r/bistro/not-in-plan/pos");
      expect(url.search).toBe("");
    }
  });

  it("locks the stations on a plan without kds, and lets kds-only tenants in", async () => {
    const noKds = { role: "waiter", features: ["pos"] } as const;
    expect(rewrite(await gate("/r/bistro/pos/kitchen", noKds))).toBe("/r/bistro/not-in-plan/kds");
    expect(rewrite(await gate("/r/bistro/pos/bar", noKds))).toBe("/r/bistro/not-in-plan/kds");
    const kdsOnly = { role: "waiter", features: ["kds"] } as const;
    expect(await gate("/r/bistro/pos/kitchen", kdsOnly)).toBeNull();
    expect(await gate("/r/bistro/pos/bar", kdsOnly)).toBeNull();
    expect(rewrite(await gate("/r/bistro/pos", kdsOnly))).toBe("/r/bistro/not-in-plan/pos");
  });

  it("keeps Menu-plan managers on /manage and /manage/qr", async () => {
    expect(await gate("/r/bistro/manage", { role: "manager", plan: "menu" })).toBeNull();
    expect(await gate("/r/bistro/manage/qr", { role: "manager", plan: "menu" })).toBeNull();
  });

  it("locks when menu_admin is missing", async () => {
    expect(rewrite(await gate("/r/bistro/manage/qr", { role: "owner", features: ["pos"] }))).toBe(
      "/r/bistro/not-in-plan/menu_admin",
    );
  });

  it("applies path normalisation: encoded, double-encoded, dotted and RSC variants stay locked", async () => {
    for (const path of [
      "/r/bistro/pos%2Fkitchen",
      "/r/bistro/%70os/%6Bitchen",
      "/r/bistro/%2570os/kitchen",
      "/r/bistro//pos/./kitchen",
      "/r/bistro/pos/kitchen.rsc",
      "/r/bistro/pos/kitchen;x",
      "/r/bistro/pos/tables/../kitchen",
    ]) {
      expect(rewrite(await gate(path, { role: "waiter", features: ["pos"] })), path).toBe(
        "/r/bistro/not-in-plan/kds",
      );
    }
  });

  it("checks the role before the plan: a waiter on /manage is access-denied, not not-in-plan", async () => {
    expect(rewrite(await gate("/r/bistro/manage", { role: "waiter", plan: "menu" }))).toBe(
      "/r/bistro/access-denied",
    );
  });

  it("reads the plan fresh on every request (no cache between calls)", async () => {
    const s = session({ user: { id: "u1" }, role: "waiter", plan: "menu" });
    expect(rewrite(await gateTenantRequest(req("/r/bistro/pos"), s))).toBe(
      "/r/bistro/not-in-plan/pos",
    );
    const upgraded = session({ user: { id: "u1" }, role: "waiter", plan: "service" });
    expect(await gateTenantRequest(req("/r/bistro/pos"), upgraded)).toBeNull();
    expect(s.spies.rpc).toHaveBeenCalledTimes(1);
    expect(upgraded.spies.rpc).toHaveBeenCalledTimes(1);
  });

  it("answers 503 for an unknown feature key or plan from the database", async () => {
    const s = session({ user: { id: "u1" }, role: "waiter", features: ["pos", "teleport"] });
    expect((await gateTenantRequest(req("/r/bistro/pos"), s))!.status).toBe(503);
  });
});

describe("Server Action requests on a feature-locked path", () => {
  const post = (path: string, headers: Record<string, string> = {}) =>
    new NextRequest(`http://localhost:${PORT}${path}`, {
      method: "POST",
      headers: { host: `localhost:${PORT}`, ...headers },
    });
  const menuWaiter = () => session({ user: { id: "u1" }, role: "waiter", plan: "menu" });

  it("GET on a locked path is still the 403 rewrite", async () => {
    const res = await gateTenantRequest(req("/r/bistro/pos"), menuWaiter());
    expect(res?.headers.get("x-middleware-rewrite")).toContain("/r/bistro/not-in-plan/pos");
  });

  it("POST with Next-Action passes the feature gate, so the action answers PL001", async () => {
    expect(
      await gateTenantRequest(post("/r/bistro/pos", { "next-action": "abc" }), menuWaiter()),
    ).toBeNull();
  });

  it("POST without Next-Action is gated as before", async () => {
    const res = await gateTenantRequest(post("/r/bistro/pos"), menuWaiter());
    expect(res?.headers.get("x-middleware-rewrite")).toContain("/r/bistro/not-in-plan/pos");
  });

  it("the header grants nothing else: a wrong role is still 403, a signed-out POST still redirects", async () => {
    const host = session({ user: { id: "u1" }, role: "host", plan: "menu" });
    const denied = await gateTenantRequest(
      post("/r/bistro/manage", { "next-action": "abc" }),
      host,
    );
    expect(denied?.headers.get("x-middleware-rewrite")).toContain("/r/bistro/access-denied");
    const out = await gateTenantRequest(
      post("/r/bistro/pos", { "next-action": "abc" }),
      noCookie(),
    );
    expect(out?.status).toBe(307);
  });
});

describe("public /book needs the reservations feature (spec 004 AC 4)", () => {
  const rewritten = (res: Response | null) =>
    res?.headers.get("x-middleware-rewrite")
      ? new URL(res.headers.get("x-middleware-rewrite")!).pathname.replace(/\/$/, "")
      : null;

  it("passes when the plan has the feature (path and subdomain form), for a signed-out guest", async () => {
    expect(await gateTenantRequest(req("/r/bistro/book"), noCookie())).toBeNull();
    expect(
      await gateTenantRequest(req("/book", `bistro.localhost:${PORT}`), noCookie()),
    ).toBeNull();
    expect(plan.missingTenantFeature).toHaveBeenCalledWith(TENANT_ID, ["reservations"]);
  });

  it("answers the not-in-plan page when the plan lacks it", async () => {
    plan.missingTenantFeature.mockResolvedValue("reservations");
    expect(rewritten(await gateTenantRequest(req("/r/bistro/book"), noCookie()))).toBe(
      "/r/bistro/not-in-plan/reservations",
    );
    expect(
      rewritten(await gateTenantRequest(req("/book", `bistro.localhost:${PORT}`), noCookie())),
    ).toBe("/r/bistro/not-in-plan/reservations");
    for (const path of ["/r/bistro/book/", "/r/bistro/%62ook", "/r/bistro/book.rsc"]) {
      expect(rewritten(await gateTenantRequest(req(path), noCookie()))).toBe(
        "/r/bistro/not-in-plan/reservations",
      );
    }
  });

  it("never gates the private link /book/<token> or its calendar file", async () => {
    plan.missingTenantFeature.mockResolvedValue("reservations");
    const token = "0123456789abcdef0123456789abcdef";
    for (const path of [`/r/bistro/book/${token}`, `/r/bistro/book/${token}/calendar.ics`]) {
      expect(await gateTenantRequest(req(path), noCookie())).toBeNull();
    }
    expect(plan.missingTenantFeature).not.toHaveBeenCalled();
  });

  it("answers 503 when the plan lookup fails", async () => {
    plan.missingTenantFeature.mockRejectedValue(new Error("down"));
    expect((await gateTenantRequest(req("/r/bistro/book"), noCookie()))?.status).toBe(503);
  });

  it("lets a Server Action POST through (the database function raises the plan error)", async () => {
    plan.missingTenantFeature.mockResolvedValue("reservations");
    const res = await gateTenantRequest(
      new NextRequest(`http://localhost:${PORT}/r/bistro/book`, {
        method: "POST",
        headers: { host: `localhost:${PORT}`, "next-action": "abc" },
      }),
      noCookie(),
    );
    expect(res).toBeNull();
  });

  it("gates /pos/reservations as a staff route on the reservations feature", async () => {
    const svc = session({ user: { id: "u" }, role: "waiter", plan: "service" });
    expect(rewritten(await gateTenantRequest(req("/r/bistro/pos/reservations"), svc))).toBe(
      "/r/bistro/not-in-plan/reservations",
    );
    const full = session({ user: { id: "u" }, role: "host", plan: "full" });
    expect(await gateTenantRequest(req("/r/bistro/pos/reservations"), full)).toBeNull();
  });
});

describe("the queue's public pages (spec 005 AC 3, 4, 8)", () => {
  const rewritten = (res: Response | null) =>
    res?.headers.get("x-middleware-rewrite")
      ? new URL(res.headers.get("x-middleware-rewrite")!).pathname.replace(/\/$/, "")
      : null;
  const token = "0123456789abcdef0123456789abcdef";

  it("the join page and the entrance screen need the queue feature, for a signed-out guest", async () => {
    plan.missingTenantFeature.mockResolvedValue("queue");
    for (const path of ["/r/bistro/queue", "/r/bistro/queue/screen", "/r/bistro/queue/"]) {
      expect(rewritten(await gateTenantRequest(req(path), noCookie()))).toBe(
        "/r/bistro/not-in-plan/queue",
      );
    }
    expect(
      rewritten(
        await gateTenantRequest(req("/queue/screen", `bistro.localhost:${PORT}`), noCookie()),
      ),
    ).toBe("/r/bistro/not-in-plan/queue");
    expect(plan.missingTenantFeature).toHaveBeenCalledWith(TENANT_ID, ["queue"]);
  });

  it("passes when the plan has the feature", async () => {
    expect(await gateTenantRequest(req("/r/bistro/queue"), noCookie())).toBeNull();
    expect(await gateTenantRequest(req("/r/bistro/queue/screen"), noCookie())).toBeNull();
  });

  it("never gates the live link /queue/<token>, so it works after a downgrade", async () => {
    plan.missingTenantFeature.mockResolvedValue("queue");
    for (const path of [`/r/bistro/queue/${token}`, `/r/bistro/%71ueue/${token}`]) {
      expect(await gateTenantRequest(req(path), noCookie())).toBeNull();
    }
    expect(plan.missingTenantFeature).not.toHaveBeenCalled();
  });

  it("answers 503 when the plan lookup fails", async () => {
    plan.missingTenantFeature.mockRejectedValue(new Error("down"));
    expect((await gateTenantRequest(req("/r/bistro/queue"), noCookie()))?.status).toBe(503);
  });

  it("gates /pos/queue as a staff route on the queue feature", async () => {
    const svc = session({ user: { id: "u" }, role: "waiter", plan: "service" });
    expect(rewritten(await gateTenantRequest(req("/r/bistro/pos/queue"), svc))).toBe(
      "/r/bistro/not-in-plan/queue",
    );
    const full = session({ user: { id: "u" }, role: "host", plan: "full" });
    expect(await gateTenantRequest(req("/r/bistro/pos/queue"), full)).toBeNull();
  });
});

describe("kitchen on /pos (spec 006 AC 28)", () => {
  const gate = (path: string, host?: string, role = "kitchen") =>
    gateTenantRequest(req(path, host), session({ user: { id: "u1" }, role }));
  const denied = (res: Response | null) =>
    res?.headers.get("x-middleware-rewrite")
      ? new URL(res.headers.get("x-middleware-rewrite")!).pathname
      : null;

  it("redirects /pos to /pos/kitchen, on the path form and the subdomain form", async () => {
    const a = await gate("/r/bistro/pos");
    expect(a!.status).toBe(307);
    expect(new URL(a!.headers.get("location")!).pathname).toBe("/r/bistro/pos/kitchen");
    const b = await gate("/pos", `bistro.localhost:${PORT}`);
    expect(b!.status).toBe(307);
    expect(b!.headers.get("location")).toBe(`http://bistro.localhost:${PORT}/pos/kitchen`);
  });
  it.each(["/r/bistro/pos/kitchen", "/r/bistro/pos/bar", "/r/bistro/account"])(
    "lets kitchen open %s",
    async (p) => {
      expect(await gate(p)).toBeNull();
    },
  );
  it.each([
    "/r/bistro/pos/tables",
    "/r/bistro/pos/tables/x",
    "/r/bistro/pos/tables/x/bill",
    "/r/bistro/pos/orders",
    "/r/bistro/pos/reservations",
    "/r/bistro/pos/queue",
    "/r/bistro/pos/requests",
    "/r/bistro/pos/%74ables",
    "/r/bistro/pos/kitchen/..%2Ftables",
    "/r/bistro/pos/kitchen/..%2F..%2Fpos",
    "/r/bistro/manage",
    "/r/bistro/manage/staff",
  ])("403 for kitchen on %s", async (p) => {
    expect(denied(await gate(p))).toBe("/r/bistro/access-denied");
  });
  it("does not narrow the other roles: a waiter and a host open /pos and /pos/tables", async () => {
    for (const role of ["waiter", "host"]) {
      expect(await gate("/r/bistro/pos", undefined, role)).toBeNull();
      expect(await gate("/r/bistro/pos/tables", undefined, role)).toBeNull();
    }
  });
  it("on a plan without kds a kitchen member gets Not in your plan on its station", async () => {
    const res = await gateTenantRequest(
      req("/r/bistro/pos/kitchen"),
      session({ user: { id: "u1" }, role: "kitchen", plan: "menu" }),
    );
    expect(denied(res)).toContain("not-in-plan");
  });
});

describe("/pos/requests, the To resolve inbox (spec 008 AC 17, 27)", () => {
  const gate = (path: string, role: string, plan: "menu" | "service" | "full" = "full") =>
    gateTenantRequest(req(path), session({ user: { id: "u1" }, role, plan }));
  const rewrittenTo = (res: Response | null) =>
    res?.headers.get("x-middleware-rewrite")
      ? new URL(res.headers.get("x-middleware-rewrite")!).pathname
      : null;

  it.each(["owner", "manager", "waiter"])("lets a %s of a Full plan open it", async (role) => {
    expect(await gate("/r/bistro/pos/requests", role)).toBeNull();
    expect(await gate("/r/bistro/pos/requests/x", role)).toBeNull();
  });

  it.each([
    "/r/bistro/pos/requests",
    "/r/bistro/pos/requests/",
    "/r/bistro/pos/requests.rsc",
    "/r/bistro/pos/%72equests",
    "/r/bistro/pos/%2572equests",
    "/r/bistro/pos/tables/../requests",
    "/r/bistro/pos//requests",
  ])("403 for a host on %s", async (p) => {
    expect(rewrittenTo(await gate(p, "host"))?.replace(/\/$/, "")).toBe("/r/bistro/access-denied");
  });

  it("is Not in your plan for a plan without guest_requests, whatever the role", async () => {
    for (const plan of ["menu", "service"] as const) {
      expect(rewrittenTo(await gate("/r/bistro/pos/requests", "waiter", plan))).toBe(
        "/r/bistro/not-in-plan/guest_requests",
      );
    }
  });

  it("does not narrow the host elsewhere on /pos", async () => {
    for (const p of ["/r/bistro/pos", "/r/bistro/pos/tables", "/r/bistro/pos/orders"]) {
      expect(await gate(p, "host")).toBeNull();
    }
  });

  it("asks a signed-out visitor to sign in", async () => {
    const res = await gateTenantRequest(req("/r/bistro/pos/requests"), noCookie());
    expect(res?.status).toBe(307);
    expect(res?.headers.get("location")).toContain("/login");
  });
});
