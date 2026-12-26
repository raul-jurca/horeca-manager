import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NOT_FOUND_PATH } from "@/lib/domain/tenant-host";
import { REAUTH_COOKIES, signReauthToken } from "@/lib/auth/reauth-token-core";
import { gateAdminRequest } from "./gate-admin";

const PORT = "3119";
const USER = "55555555-5555-4555-8555-555555555555";
const SECRET = "test-secret-test-secret-test-secret-0123";
const SID = "session-1";

function req(path: string, opts: { host?: string; method?: string; cookie?: string } = {}) {
  const headers: Record<string, string> = { host: opts.host ?? `localhost:${PORT}` };
  if (opts.cookie) headers.cookie = opts.cookie;
  return new NextRequest(`http://localhost:${PORT}${path}`, {
    headers,
    method: opts.method ?? "GET",
  });
}

function session(
  o: {
    user?: { id: string } | null;
    admin?: boolean;
    authError?: { status?: number } | null;
    rpcError?: boolean;
  } = {},
) {
  const { user = null, admin = false, authError = null, rpcError = false } = o;
  const rpc = vi.fn(async () =>
    rpcError ? { data: null, error: { message: "boom" } } : { data: admin, error: null },
  );
  const supabase = {
    auth: {
      getUser: vi.fn(async () => ({ data: { user }, error: authError })),
      getClaims: vi.fn(async () => ({ data: { claims: { session_id: SID } }, error: null })),
    },
    rpc,
  };
  return { supabase: supabase as never, requestHeaders: new Headers(), spies: { rpc, supabase } };
}
const token = (sub = USER, now = Date.now(), sid = SID) =>
  `${REAUTH_COOKIES.admin.name}=${signReauthToken({ sub, scope: "admin", sid }, { now })}`;

const location = (r: Response | null) => r?.headers.get("location");

beforeEach(() => {
  vi.unstubAllEnvs();
  vi.stubEnv("ROOT_DOMAIN", `localhost:${PORT}`);
  vi.stubEnv("REAUTH_TOKEN_SECRET", SECRET);
});

describe("gateAdminRequest: scope", () => {
  it("ignores non-admin paths, /api and tenant routes", async () => {
    const s = session();
    for (const path of ["/", "/r/bistro/manage", "/api/admin", "/administrator"]) {
      expect(await gateAdminRequest(req(path), s)).toBeNull();
    }
    expect(s.spies.supabase.auth.getUser).not.toHaveBeenCalled();
  });

  it("answers 404 for /admin on a tenant host, a reserved host and a foreign host", async () => {
    for (const host of [`bistro.localhost:${PORT}`, `www.localhost:${PORT}`, "evil.com"]) {
      const res = await gateAdminRequest(req("/admin", { host }), session());
      expect(res?.headers.get("x-middleware-rewrite")).toContain(NOT_FOUND_PATH);
    }
  });

  it("answers 404 for an encoded /admin on a tenant host too", async () => {
    const res = await gateAdminRequest(
      req("/%61dmin", { host: `bistro.localhost:${PORT}` }),
      session(),
    );
    expect(res?.headers.get("x-middleware-rewrite")).toContain(NOT_FOUND_PATH);
  });

  it("serves nothing when ROOT_DOMAIN is empty (production without it)", async () => {
    vi.stubEnv("ROOT_DOMAIN", "");
    vi.stubEnv("NODE_ENV", "production");
    const res = await gateAdminRequest(req("/admin"), session());
    expect(res?.headers.get("x-middleware-rewrite")).toContain(NOT_FOUND_PATH);
  });
});

describe("gateAdminRequest: admin.<root>", () => {
  it.each(["/", "/admin", "/login", "/x/../y?a=1", "//evil.com/x"])(
    "%s is handed to the 308 route handler, with no session lookup",
    async (path) => {
      const s = session();
      const res = await gateAdminRequest(req(path, { host: `admin.localhost:${PORT}` }), s);
      expect(res?.headers.get("x-middleware-rewrite")).toContain("/admin/host-redirect");
      expect(s.spies.supabase.auth.getUser).not.toHaveBeenCalled();
    },
  );

  it("also for POSTs", async () => {
    const res = await gateAdminRequest(
      req("/", { host: `admin.localhost:${PORT}`, method: "POST" }),
      session(),
    );
    expect(res?.headers.get("x-middleware-rewrite")).toContain("/admin/host-redirect");
  });
});

describe("gateAdminRequest: /admin on the root host", () => {
  it("lets /admin/login through for everyone, without any lookup", async () => {
    const s = session();
    expect(await gateAdminRequest(req("/admin/login"), s)).toBeNull();
    expect(s.spies.supabase.auth.getUser).not.toHaveBeenCalled();
  });

  it("signed out -> 307 to the login with a safe next", async () => {
    const res = await gateAdminRequest(req("/admin/tenants/abc?x=1"), {
      supabase: null,
      requestHeaders: new Headers(),
    });
    expect(res?.status).toBe(307);
    expect(location(res)).toBe(
      `http://localhost:${PORT}/admin/login?next=${encodeURIComponent("/admin/tenants/abc?x=1")}`,
    );
  });

  it.each([
    "/%61dmin",
    "/%2561dmin",
    "/admin;x",
    "/admin.rsc",
    "/ADMIN",
    "/admin//",
    "/a/..%2fadmin",
  ])("%s signed out is gated", async (path) => {
    const res = await gateAdminRequest(req(path), {
      supabase: null,
      requestHeaders: new Headers(),
    });
    expect(res?.status).toBe(307);
    expect(new URL(location(res)!).pathname).toBe("/admin/login");
  });

  it("signed out with no safe next drops it", async () => {
    const res = await gateAdminRequest(req("/admin"), {
      supabase: null,
      requestHeaders: new Headers(),
    });
    expect(location(res)).toBe(`http://localhost:${PORT}/admin/login?next=%2Fadmin`);
    const odd = await gateAdminRequest(req("/ADMIN"), {
      supabase: null,
      requestHeaders: new Headers(),
    });
    // "/ADMIN" is not a canonical admin return path: no next
    expect(location(odd)).toBe(`http://localhost:${PORT}/admin/login`);
  });

  it("reauth, signed out -> login, keeping a safe admin next only", async () => {
    const none = { supabase: null, requestHeaders: new Headers() };
    const ok = await gateAdminRequest(req("/admin/reauth?next=%2Fadmin%2Ftenants"), none);
    expect(location(ok)).toBe(
      `http://localhost:${PORT}/admin/login?next=${encodeURIComponent("/admin/tenants")}`,
    );
    const bad = await gateAdminRequest(req("/admin/reauth?next=%2F%2Fevil.com"), none);
    expect(location(bad)).toBe(`http://localhost:${PORT}/admin/login`);
  });

  it("signed in but not an admin -> 403 rewrite, also for reauth and encoded paths", async () => {
    for (const path of ["/admin", "/admin/reauth", "/%61dmin/tenants", "/admin.rsc"]) {
      const s = session({ user: { id: USER }, admin: false });
      const res = await gateAdminRequest(req(path), s);
      expect(res?.headers.get("x-middleware-rewrite")).toContain("/admin/access-denied");
      expect(s.spies.rpc).toHaveBeenCalledWith("is_platform_admin");
    }
  });

  it("a non-admin holding a valid-looking token is still refused", async () => {
    const res = await gateAdminRequest(
      req("/admin", { cookie: token() }),
      session({ user: { id: USER }, admin: false }),
    );
    expect(res?.headers.get("x-middleware-rewrite")).toContain("/admin/access-denied");
  });

  it("admin without a token -> 307 to reauth with next", async () => {
    const res = await gateAdminRequest(
      req("/admin/tenants/abc"),
      session({ user: { id: USER }, admin: true }),
    );
    expect(res?.status).toBe(307);
    expect(location(res)).toBe(
      `http://localhost:${PORT}/admin/reauth?next=${encodeURIComponent("/admin/tenants/abc")}`,
    );
  });

  it("a token of ANOTHER Supabase session (signed in again), or a session without an id, goes to reauth (spec 007 AC 14)", async () => {
    const stale = token(USER, Date.now(), "an-older-session");
    const other = await gateAdminRequest(
      req("/admin", { cookie: stale }),
      session({ user: { id: USER }, admin: true }),
    );
    expect(new URL(location(other)!).pathname).toBe("/admin/reauth");

    const noSid = session({ user: { id: USER }, admin: true });
    noSid.spies.supabase.auth.getClaims.mockResolvedValue({
      data: { claims: {} as { session_id: string } },
      error: null,
    });
    const none = await gateAdminRequest(req("/admin", { cookie: token() }), noSid);
    expect(new URL(location(none)!).pathname).toBe("/admin/reauth");
  });

  it("admin with a token of ANOTHER user, a bad one or an idle-expired one -> reauth", async () => {
    const s = () => session({ user: { id: USER }, admin: true });
    for (const cookie of [
      token("someone-else"),
      `${REAUTH_COOKIES.admin.name}=garbage`,
      token(USER, Date.now() - 11 * 60 * 1000),
    ]) {
      const res = await gateAdminRequest(req("/admin", { cookie }), s());
      expect(new URL(location(res)!).pathname).toBe("/admin/reauth");
    }
  });

  it("admin on /admin/reauth passes without a token", async () => {
    expect(
      await gateAdminRequest(req("/admin/reauth"), session({ user: { id: USER }, admin: true })),
    ).toBeNull();
  });

  it("admin with a valid token passes and the token slides", async () => {
    const issued = Date.now() - 5 * 60 * 1000;
    const res = await gateAdminRequest(
      req("/admin", { cookie: token(USER, issued) }),
      session({ user: { id: USER }, admin: true }),
    );
    expect(res?.status).toBe(200);
    const set = res?.headers.get("set-cookie") ?? "";
    expect(set).toContain(`${REAUTH_COOKIES.admin.name}=`);
    expect(set).toMatch(/HttpOnly/i);
    expect(set).toMatch(/Path=\/admin/i);
    expect(set).toMatch(/SameSite=lax/i);
    expect(res?.headers.get("cache-control")).toBe("no-store");
  });

  it("Server Action POSTs get the same gates (no exemption)", async () => {
    const post = (cookie?: string) => req("/admin", { method: "POST", cookie }) as NextRequest;
    const headers = new Headers({ host: `localhost:${PORT}`, "next-action": "abc" });
    const action = new NextRequest(`http://localhost:${PORT}/admin`, { method: "POST", headers });
    expect(
      (await gateAdminRequest(action, { supabase: null, requestHeaders: new Headers() }))?.status,
    ).toBe(307);
    const denied = await gateAdminRequest(action, session({ user: { id: USER }, admin: false }));
    expect(denied?.headers.get("x-middleware-rewrite")).toContain("/admin/access-denied");
    const noToken = await gateAdminRequest(post(), session({ user: { id: USER }, admin: true }));
    expect(new URL(location(noToken)!).pathname).toBe("/admin/reauth");
  });

  it("is a 503, never open, when Auth or the admin RPC fails", async () => {
    const authDown = await gateAdminRequest(
      req("/admin"),
      session({ user: null, authError: { status: 503 } }),
    );
    expect(authDown?.status).toBe(503);
    const rpcDown = await gateAdminRequest(
      req("/admin"),
      session({ user: { id: USER }, rpcError: true }),
    );
    expect(rpcDown?.status).toBe(503);
  });

  it("is a 503 when the token secret is unusable in production", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("REAUTH_TOKEN_SECRET", "");
    const res = await gateAdminRequest(
      req("/admin", { cookie: `${REAUTH_COOKIES.admin.name}=a.b` }),
      session({ user: { id: USER }, admin: true }),
    );
    expect(res?.status).toBe(503);
  });
});
