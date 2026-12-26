import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  getTenantBySlug: vi.fn(),
  getMembership: vi.fn(),
  isTenantDeactivated: vi.fn(),
  signInWithPassword: vi.fn(),
  signOut: vi.fn(),
  rpc: vi.fn(),
  tenantHref: vi.fn(),
  clearReauthToken: vi.fn(),
  redirect: vi.fn((url: string) => {
    throw new Error(`REDIRECT:${url}`);
  }),
}));

const rl = vi.hoisted(() => ({ take: vi.fn() }));
vi.mock("@/lib/rate-limit/take", () => ({
  takeRateLimits: rl.take,
  requestIp: async () => "198.51.100.7",
}));
vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ redirect: m.redirect }));
vi.mock("@/lib/tenant/get-tenant", () => ({ getTenantBySlug: m.getTenantBySlug }));
vi.mock("@/lib/tenant/get-membership", () => ({ getMembership: m.getMembership }));
vi.mock("@/lib/tenant/get-tenant-status", () => ({ isTenantDeactivated: m.isTenantDeactivated }));
vi.mock("@/lib/auth/reauth-token", () => ({ clearReauthToken: m.clearReauthToken }));
vi.mock("@/lib/routing/tenant-path.server", () => ({ tenantHref: m.tenantHref }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { signInWithPassword: m.signInWithPassword, signOut: m.signOut },
    rpc: m.rpc,
  }),
}));

import { demoSignIn, signIn, signOut } from "./actions";

const tenant = {
  id: "11111111-1111-4111-8111-111111111111",
  slug: "bistro",
  name: "Bistro",
  timezone: "Europe/Bucharest",
  is_demo: true,
};
const user = { id: "55555555-5555-4555-8555-555555555555", email: "w@bistro.demo" };

const form = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};
const creds = { email: "w@bistro.demo", password: "pw", tenant: "bistro" };

beforeEach(() => {
  vi.clearAllMocks();
  rl.take.mockResolvedValue({ ok: true });
  m.getTenantBySlug.mockResolvedValue(tenant);
  m.isTenantDeactivated.mockResolvedValue(false);
  m.signInWithPassword.mockResolvedValue({ data: {}, error: null });
  m.rpc.mockResolvedValue({ data: false, error: null });
  m.getMembership.mockResolvedValue({ user, role: "waiter", displayName: "Andrei Popa" });
  m.tenantHref.mockImplementation(async (slug: string, path: string) => `/r/${slug}${path}`);
});

describe("a deactivated restaurant (spec 009 amendment 3, AC 9)", () => {
  it("refuses the sign-in before the password is checked: no session, no attempt burned", async () => {
    m.isTenantDeactivated.mockResolvedValue(true);
    await expect(signIn(null, form(creds))).resolves.toEqual({
      ok: false,
      error: "tenant_deactivated",
    });
    expect(m.signInWithPassword).not.toHaveBeenCalled();
    expect(m.getMembership).not.toHaveBeenCalled();
    expect(m.signOut).not.toHaveBeenCalled();
    expect(m.redirect).not.toHaveBeenCalled();
  });

  it("refuses with a wrong password too, so the answer does not depend on the password", async () => {
    m.isTenantDeactivated.mockResolvedValue(true);
    m.signInWithPassword.mockResolvedValue({ data: {}, error: { status: 400, message: "bad" } });
    await expect(signIn(null, form({ ...creds, password: "wrong" }))).resolves.toEqual({
      ok: false,
      error: "tenant_deactivated",
    });
  });

  it("refuses the one-click demo login the same way", async () => {
    m.isTenantDeactivated.mockResolvedValue(true);
    vi.stubEnv("DEMO_WAITER_PASSWORD", "x");
    const res = await demoSignIn(form({ tenant: "bistro", role: "waiter" }));
    expect(res).toEqual({ ok: false, error: "tenant_deactivated" });
    expect(m.signInWithPassword).not.toHaveBeenCalled();
    vi.unstubAllEnvs();
  });

  it("fails closed when the state cannot be read", async () => {
    m.isTenantDeactivated.mockRejectedValue(new Error("db down"));
    await expect(signIn(null, form(creds))).resolves.toEqual({
      ok: false,
      error: "unavailable",
    });
    expect(m.signInWithPassword).not.toHaveBeenCalled();
  });

  it("checks the state of the route's tenant, by slug", async () => {
    await signIn(null, form(creds)).catch(() => undefined);
    expect(m.isTenantDeactivated).toHaveBeenCalledWith("bistro");
  });
});

describe("signIn", () => {
  it.each([
    ["bad email", { ...creds, email: "x" }],
    ["empty password", { ...creds, password: "" }],
    ["missing tenant", { email: creds.email, password: "pw" }],
    ["reserved tenant", { ...creds, tenant: "www" }],
  ])("rejects %s without calling Supabase", async (_n, input) => {
    await expect(signIn(null, form(input))).resolves.toEqual({ ok: false, error: "invalid_input" });
    expect(m.signInWithPassword).not.toHaveBeenCalled();
  });

  it("404s an unknown tenant", async () => {
    m.getTenantBySlug.mockRejectedValue(new Error("NEXT_NOT_FOUND"));
    await expect(signIn(null, form(creds))).rejects.toThrow("NEXT_NOT_FOUND");
    expect(m.signInWithPassword).not.toHaveBeenCalled();
  });

  it("returns invalid_credentials on a wrong password", async () => {
    m.signInWithPassword.mockResolvedValue({ data: {}, error: { status: 400, message: "bad" } });
    await expect(signIn(null, form(creds))).resolves.toEqual({
      ok: false,
      error: "invalid_credentials",
    });
    expect(m.redirect).not.toHaveBeenCalled();
  });

  it("returns unavailable on a backend 5xx", async () => {
    m.signInWithPassword.mockResolvedValue({ data: {}, error: { status: 503, message: "down" } });
    await expect(signIn(null, form(creds))).resolves.toEqual({ ok: false, error: "unavailable" });
  });

  it("signs out and returns not_a_member for a non-member", async () => {
    m.getMembership.mockResolvedValue(null);
    await expect(signIn(null, form(creds))).resolves.toEqual({ ok: false, error: "not_a_member" });
    expect(m.signOut).toHaveBeenCalledWith({ scope: "local" });
  });

  it("tells a turned-off member their access is off (my_membership_off), and signs out", async () => {
    m.getMembership.mockResolvedValue(null);
    m.rpc.mockResolvedValue({ data: true, error: null });
    await expect(signIn(null, form(creds))).resolves.toEqual({ ok: false, error: "access_off" });
    expect(m.rpc).toHaveBeenCalledWith("my_membership_off", { p_tenant_id: tenant.id });
    expect(m.signOut).toHaveBeenCalledWith({ scope: "local" });
  });

  it("keeps not_a_member when the off check fails", async () => {
    m.getMembership.mockResolvedValue(null);
    m.rpc.mockResolvedValue({ data: null, error: { message: "down" } });
    await expect(signIn(null, form(creds))).resolves.toEqual({ ok: false, error: "not_a_member" });
  });

  it("signs out and returns unavailable when getMembership throws", async () => {
    m.getMembership.mockRejectedValue(new Error("db down"));
    await expect(signIn(null, form(creds))).resolves.toEqual({ ok: false, error: "unavailable" });
    expect(m.signOut).toHaveBeenCalledWith({ scope: "local" });
    expect(m.redirect).not.toHaveBeenCalled();
  });

  it("maps a 429 to unavailable", async () => {
    m.signInWithPassword.mockResolvedValue({ data: {}, error: { status: 429, message: "rl" } });
    await expect(signIn(null, form(creds))).resolves.toEqual({ ok: false, error: "unavailable" });
  });

  it("sends a waiter to /pos and a host to /pos", async () => {
    await expect(signIn(null, form(creds))).rejects.toThrow("REDIRECT:/r/bistro/pos");
    m.getMembership.mockResolvedValue({ user, role: "host", displayName: "Andrei Popa" });
    await expect(signIn(null, form(creds))).rejects.toThrow("REDIRECT:/r/bistro/pos");
  });

  it("a manage target goes straight to the unlock form with next, and a new session drops any old token", async () => {
    m.getMembership.mockResolvedValue({ user, role: "manager", displayName: "Andrei Popa" });
    await expect(signIn(null, form({ ...creds, next: "/manage/qr" }))).rejects.toThrow(
      `REDIRECT:/r/bistro/manage/unlock?next=${encodeURIComponent("/manage/qr")}`,
    );
    expect(m.clearReauthToken).toHaveBeenCalledWith("manage");
  });

  it("a non-manage target is left alone", async () => {
    m.getMembership.mockResolvedValue({ user, role: "manager", displayName: "Andrei Popa" });
    await expect(signIn(null, form({ ...creds, next: "/pos" }))).rejects.toThrow(
      "REDIRECT:/r/bistro/pos",
    );
  });

  it("sends a manager and an owner to /manage (the unlock form)", async () => {
    m.getMembership.mockResolvedValue({ user, role: "manager", displayName: "Andrei Popa" });
    await expect(signIn(null, form(creds))).rejects.toThrow("REDIRECT:/r/bistro/manage/unlock");
    m.getMembership.mockResolvedValue({ user, role: "owner", displayName: "Andrei Popa" });
    await expect(signIn(null, form(creds))).rejects.toThrow("REDIRECT:/r/bistro/manage/unlock");
  });

  it("honours a safe next", async () => {
    await expect(signIn(null, form({ ...creds, next: "/pos/tables" }))).rejects.toThrow(
      "REDIRECT:/r/bistro/pos/tables",
    );
  });

  it.each(["//evil.com", "https://evil.com", "/\\evil.com", "/%2Fevil.com"])(
    "ignores unsafe next %s",
    async (next) => {
      await expect(signIn(null, form({ ...creds, next }))).rejects.toThrow(
        "REDIRECT:/r/bistro/pos",
      );
    },
  );
});

describe("demoSignIn", () => {
  it("refuses a tenant that is not the demo tenant, on the server", async () => {
    m.getTenantBySlug.mockResolvedValue({ ...tenant, slug: "barul-vechi", is_demo: false });
    for (const role of ["manager", "waiter", "kitchen", "host"]) {
      await expect(demoSignIn(form({ tenant: "barul-vechi", role }))).resolves.toEqual({
        ok: false,
        error: "demo_disabled",
      });
    }
    expect(m.signInWithPassword).not.toHaveBeenCalled();
  });

  it.each([[undefined], [null], ["x"], [{ tenant: "bistro", role: "waiter" }]])(
    "rejects a non-FormData argument %j",
    async (arg) => {
      await expect(demoSignIn(arg as never)).resolves.toEqual({
        ok: false,
        error: "invalid_input",
      });
      await expect(demoSignIn(arg, arg as never)).resolves.toEqual({
        ok: false,
        error: "invalid_input",
      });
      expect(m.signInWithPassword).not.toHaveBeenCalled();
    },
  );

  it("rejects bad role", async () => {
    await expect(demoSignIn(form({ tenant: "bistro", role: "owner" }))).resolves.toEqual({
      ok: false,
      error: "invalid_input",
    });
  });

  it("maps tenant and role to the seeded user and ignores client credentials", async () => {
    await expect(
      demoSignIn(form({ tenant: "bistro", role: "waiter", email: "x@y.z", password: "hack" })),
    ).rejects.toThrow("REDIRECT:/r/bistro/pos");
    expect(m.signInWithPassword).toHaveBeenCalledWith({
      email: "waiter@bistro.demo",
      password: "Password@123!",
    });
  });

  it("sends the demo manager to /manage and works with useActionState args", async () => {
    m.getMembership.mockResolvedValue({ user, role: "manager", displayName: "Andrei Popa" });
    await expect(demoSignIn(null, form({ tenant: "bistro", role: "manager" }))).rejects.toThrow(
      "REDIRECT:/r/bistro/manage/unlock",
    );
  });

  it.each(["kitchen", "host"] as const)("signs in the demo %s account", async (role) => {
    await expect(demoSignIn(form({ tenant: "bistro", role }))).rejects.toThrow(
      "REDIRECT:/r/bistro/pos",
    );
    expect(m.signInWithPassword).toHaveBeenCalledWith({
      email: `${role}@bistro.demo`,
      password: "Password@123!",
    });
  });

  it("404s an unknown tenant", async () => {
    m.getTenantBySlug.mockRejectedValue(new Error("NEXT_NOT_FOUND"));
    await expect(demoSignIn(form({ tenant: "nope", role: "waiter" }))).rejects.toThrow(
      "NEXT_NOT_FOUND",
    );
  });
});

describe("signOut", () => {
  it("signs out and redirects to the tenant's public page", async () => {
    await expect(signOut(form({ tenant: "bistro" }))).rejects.toThrow("REDIRECT:/r/bistro/");
    expect(m.signOut).toHaveBeenCalledWith({ scope: "local" });
    expect(m.clearReauthToken).toHaveBeenCalledWith("manage"); // spec 006 AC 3
  });

  it("404s on a missing or invalid tenant without signing out", async () => {
    m.getTenantBySlug.mockRejectedValue(new Error("NEXT_NOT_FOUND"));
    await expect(signOut(form({}))).rejects.toThrow("NEXT_NOT_FOUND");
    expect(m.getTenantBySlug).toHaveBeenCalledWith("");
    expect(m.signOut).not.toHaveBeenCalled();
  });
});

describe("rate limits (spec 007 AC 10, 11)", () => {
  const limited = { ok: false, error: { code: "RATE_LIMITED", retryAfterSeconds: 540 } };

  it("signIn counts the IP, then the lower-cased email", async () => {
    await signIn(null, form({ ...creds, email: "W@Bistro.demo" })).catch(() => undefined);
    expect(rl.take).toHaveBeenCalledWith(
      { bucket: "signin.ip", value: "198.51.100.7" },
      { bucket: "signin.email", value: "w@bistro.demo" },
    );
  });

  it("signIn over the limit: RATE_LIMITED, even with the right password, and nothing else runs", async () => {
    rl.take.mockResolvedValue(limited);
    expect(await signIn(null, form(creds))).toEqual(limited);
    expect(m.getTenantBySlug).not.toHaveBeenCalled();
    expect(m.isTenantDeactivated).not.toHaveBeenCalled();
    expect(m.signInWithPassword).not.toHaveBeenCalled();
  });

  it("signIn with the limiter down is `unavailable` (fail closed)", async () => {
    rl.take.mockResolvedValue({ ok: false, error: "unavailable" });
    expect(await signIn(null, form(creds))).toEqual({ ok: false, error: "unavailable" });
    expect(m.signInWithPassword).not.toHaveBeenCalled();
  });

  it("a malformed form is refused before it is counted", async () => {
    await signIn(null, form({ ...creds, email: "x" }));
    expect(rl.take).not.toHaveBeenCalled();
  });

  it("demoSignIn counts the IP only (30 per hour), and is refused over the limit", async () => {
    vi.stubEnv("DEMO_WAITER_PASSWORD", "x");
    rl.take.mockResolvedValue(limited);
    expect(await demoSignIn(form({ tenant: "bistro", role: "waiter" }))).toEqual(limited);
    expect(rl.take).toHaveBeenCalledWith({ bucket: "demo-login.ip", value: "198.51.100.7" });
    expect(m.signInWithPassword).not.toHaveBeenCalled();
    vi.unstubAllEnvs();
  });
});
