import { beforeEach, describe, expect, it, vi } from "vitest";

const TENANT = "11111111-1111-4111-8111-111111111111";
const USER = "55555555-5555-4555-8555-555555555555";

const m = vi.hoisted(() => ({
  calls: [] as string[],
  updateTag: vi.fn(),
  signIn: vi.fn(),
  signOut: vi.fn(),
  getUser: vi.fn(),
  getClaims: vi.fn(),
  rpc: vi.fn(),
  slugRead: vi.fn(),
  issue: vi.fn(),
  clear: vi.fn(),
  guard: vi.fn(),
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
vi.mock("next/cache", () => ({
  updateTag: (tag: string) => {
    m.calls.push(`updateTag:${tag}`);
    m.updateTag(tag);
  },
  revalidateTag: () => {
    throw new Error("a Server Action must use updateTag");
  },
}));
vi.mock("next/navigation", () => ({ redirect: m.redirect }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: {
      signInWithPassword: m.signIn,
      signOut: m.signOut,
      getUser: m.getUser,
      getClaims: m.getClaims,
    },
    rpc: (name: string, args?: unknown) => {
      m.calls.push(`rpc:${name}`);
      return m.rpc(name, args);
    },
    from: (table: string) => ({
      select: () => ({
        eq: (_col: string, id: string) => ({ maybeSingle: () => m.slugRead(table, id) }),
      }),
    }),
  }),
}));
vi.mock("@/lib/auth/reauth-token", () => ({
  issueReauthToken: m.issue,
  clearReauthToken: m.clear,
}));
vi.mock("@/lib/supabase/service", () => ({
  // adminRpc calls the service client; the arguments must carry the admin id from the guard.
  createServiceClient: () => ({
    rpc: (name: string, args?: unknown) => {
      m.calls.push(`rpc:${name}`);
      return m.rpc(name, args);
    },
  }),
}));
vi.mock("@/lib/auth/require-admin", () => ({ requireAdminResult: m.guard }));

import { adminReauth, adminSignIn, adminSignOut, setTenantCurrency } from "./actions";

const form = (fields: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
};

const eurFormat = {
  currency: "EUR",
  currency_symbol: "EUR",
  symbol_position: "suffix",
  symbol_space: true,
  decimal_separator: ",",
  thousands_separator: ".",
};

beforeEach(() => {
  vi.clearAllMocks();
  rl.take.mockResolvedValue({ ok: true });
  m.calls.length = 0;
  m.signIn.mockResolvedValue({ data: { user: { id: USER } }, error: null });
  m.signOut.mockResolvedValue({ error: null });
  m.getClaims.mockResolvedValue({ data: { claims: { session_id: "sess-a" } }, error: null });
  m.getUser.mockResolvedValue({
    data: { user: { id: USER, email: "admin@platform.test" } },
    error: null,
  });
  m.rpc.mockResolvedValue({ data: true, error: null });
  m.slugRead.mockResolvedValue({ data: { slug: "e2e-format" }, error: null });
  m.guard.mockResolvedValue({ ok: true, data: { userId: USER, email: "admin@platform.test" } });
});

describe("adminSignIn", () => {
  const good = { email: "admin@platform.test", password: "Password@123!" };

  it("signs in, requires admin, issues the token and redirects to a safe next", async () => {
    await expect(adminSignIn(null, form({ ...good, next: "/admin/tenants/x" }))).rejects.toThrow(
      "REDIRECT:/admin/tenants/x",
    );
    expect(m.signIn).toHaveBeenCalledWith(good);
    expect(m.rpc).toHaveBeenCalledWith("is_platform_admin", undefined);
    expect(m.issue).toHaveBeenCalledWith("admin", USER, "sess-a");
  });

  it("a session without an id gets no token and is signed out again (spec 007 AC 14)", async () => {
    m.getClaims.mockResolvedValue({ data: { claims: {} }, error: null });
    expect(await adminSignIn(null, form(good))).toEqual({ ok: false, error: "unavailable" });
    expect(m.signOut).toHaveBeenCalledWith({ scope: "local" });
    expect(m.issue).not.toHaveBeenCalled();
  });

  it("falls back to /admin for an unsafe next", async () => {
    for (const next of ["//evil.com", "https://evil.com", "/r/bistro/manage", "/admin/login"]) {
      await expect(adminSignIn(null, form({ ...good, next }))).rejects.toThrow("REDIRECT:/admin");
    }
  });

  it("a non-admin is signed out and gets the SAME error as a wrong password", async () => {
    m.rpc.mockResolvedValue({ data: false, error: null });
    const notAdmin = await adminSignIn(null, form(good));
    m.signIn.mockResolvedValue({ data: { user: null }, error: { status: 400 } });
    const wrong = await adminSignIn(null, form(good));
    expect(notAdmin).toEqual({ ok: false, error: "invalid_credentials" });
    expect(notAdmin).toEqual(wrong);
    expect(m.signOut).toHaveBeenCalledWith({ scope: "local" });
    expect(m.issue).not.toHaveBeenCalled();
  });

  it("maps backend trouble to unavailable and signs out when the admin check fails", async () => {
    m.signIn.mockResolvedValue({ data: { user: null }, error: { status: 503 } });
    expect(await adminSignIn(null, form(good))).toEqual({ ok: false, error: "unavailable" });
    m.signIn.mockResolvedValue({ data: { user: null }, error: { status: 429 } });
    expect(await adminSignIn(null, form(good))).toEqual({ ok: false, error: "unavailable" });
    m.signIn.mockResolvedValue({ data: { user: { id: USER } }, error: null });
    m.rpc.mockResolvedValue({ data: null, error: { message: "boom" } });
    expect(await adminSignIn(null, form(good))).toEqual({ ok: false, error: "unavailable" });
    expect(m.signOut).toHaveBeenCalled();
    expect(m.issue).not.toHaveBeenCalled();
  });

  it("rejects bad input before touching Auth", async () => {
    expect(await adminSignIn(null, form({ email: "nope", password: "x" }))).toEqual({
      ok: false,
      error: "invalid_input",
    });
    expect(await adminSignIn(null, form({ email: good.email }))).toEqual({
      ok: false,
      error: "invalid_input",
    });
    expect(m.signIn).not.toHaveBeenCalled();
  });
});

describe("adminReauth", () => {
  it("verifies the password of the CURRENT user, never an email from the form", async () => {
    await expect(
      adminReauth(null, form({ password: "Password@123!", email: "evil@x.test", next: "/admin" })),
    ).rejects.toThrow("REDIRECT:/admin");
    expect(m.signIn).toHaveBeenCalledWith({
      email: "admin@platform.test",
      password: "Password@123!",
    });
    expect(m.issue).toHaveBeenCalledWith("admin", USER, "sess-a");
  });

  it("wrong password -> invalid_credentials, no token", async () => {
    m.signIn.mockResolvedValue({ data: { user: null }, error: { status: 400 } });
    expect(await adminReauth(null, form({ password: "nope" }))).toEqual({
      ok: false,
      error: "invalid_credentials",
    });
    expect(m.issue).not.toHaveBeenCalled();
  });

  it("signed out -> signed_out; signed in but not an admin -> forbidden, password never checked", async () => {
    m.getUser.mockResolvedValue({ data: { user: null }, error: null });
    expect(await adminReauth(null, form({ password: "x" }))).toEqual({
      ok: false,
      error: "signed_out",
    });
    m.getUser.mockResolvedValue({
      data: { user: { id: USER, email: "o@e2e-format.test" } },
      error: null,
    });
    m.rpc.mockResolvedValue({ data: false, error: null });
    expect(await adminReauth(null, form({ password: "x" }))).toEqual({
      ok: false,
      error: "forbidden",
    });
    expect(m.signIn).not.toHaveBeenCalled();
    expect(m.issue).not.toHaveBeenCalled();
  });

  it("rejects an empty password", async () => {
    expect(await adminReauth(null, form({}))).toEqual({ ok: false, error: "invalid_input" });
  });
});

describe("adminSignOut", () => {
  it("clears the token, signs out and goes to the login", async () => {
    await expect(adminSignOut()).rejects.toThrow("REDIRECT:/admin/login");
    expect(m.clear).toHaveBeenCalledWith("admin");
    expect(m.clear).toHaveBeenCalledWith("manage"); // the manage token is bound to the session being ended
    expect(m.signOut).toHaveBeenCalledWith({ scope: "local" });
  });
});

describe("setTenantCurrency", () => {
  function rpcs(over: { list?: unknown; set?: unknown } = {}) {
    if (over.list) m.slugRead.mockResolvedValue(over.list);
    m.rpc.mockImplementation(async (name: string) => {
      if (name === "set_tenant_currency") return over.set ?? { data: [eurFormat], error: null };
      return { data: true, error: null };
    });
  }

  it("changes the currency, then drops the tenant's cache tags", async () => {
    rpcs();
    const res = await setTenantCurrency({ tenant_id: TENANT, currency: "EUR" });
    expect(res).toEqual({ ok: true, data: eurFormat });
    expect(m.rpc).toHaveBeenCalledWith("set_tenant_currency", {
      p_admin_user_id: USER,
      p_tenant_id: TENANT,
      p_currency: "EUR",
    });
    expect(
      m.calls.filter((c) => c.startsWith("updateTag") || c === "rpc:set_tenant_currency"),
    ).toEqual([
      "rpc:set_tenant_currency",
      "updateTag:tenant:e2e-format",
      `updateTag:tenant:${TENANT}:menu`,
      "updateTag:tenants",
    ]);
  });

  it("returns the guard's error and does nothing else", async () => {
    for (const error of ["signed_out", "forbidden", "reauth_required"] as const) {
      m.guard.mockResolvedValue({ ok: false, error });
      expect(await setTenantCurrency({ tenant_id: TENANT, currency: "EUR" })).toEqual({
        ok: false,
        error,
      });
    }
    expect(m.rpc).not.toHaveBeenCalled();
    expect(m.updateTag).not.toHaveBeenCalled();
  });

  it("rejects invalid input before any database call", async () => {
    for (const input of [
      null,
      {},
      { tenant_id: "nope", currency: "EUR" },
      { tenant_id: TENANT, currency: "XXX" },
      { tenant_id: TENANT, currency: "eur" },
      { tenant_id: TENANT },
    ]) {
      expect(await setTenantCurrency(input)).toEqual({ ok: false, error: "invalid_input" });
    }
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("an empty result is not a success and invalidates nothing", async () => {
    rpcs({ set: { data: [], error: null } });
    expect(await setTenantCurrency({ tenant_id: TENANT, currency: "EUR" })).toEqual({
      ok: false,
      error: "unavailable",
    });
    expect(m.updateTag).not.toHaveBeenCalled();
  });

  it("an unknown tenant is not_found (from the list, or from the function)", async () => {
    rpcs({ list: { data: null, error: null } });
    expect(await setTenantCurrency({ tenant_id: TENANT, currency: "EUR" })).toEqual({
      ok: false,
      error: "not_found",
    });
    expect(m.rpc).not.toHaveBeenCalledWith("set_tenant_currency", expect.anything());
    rpcs({ set: { data: null, error: { code: "AD001", message: "not_found" } } });
    expect(await setTenantCurrency({ tenant_id: TENANT, currency: "EUR" })).toEqual({
      ok: false,
      error: "not_found",
    });
  });

  it.each([
    ["42501", "forbidden"],
    ["22023", "invalid_input"],
    ["AD002", "open_orders"],
    ["XX000", "unavailable"],
  ])("maps database code %s to %s and invalidates nothing", async (code, error) => {
    rpcs({ set: { data: null, error: { code, message: "x" } } });
    expect(await setTenantCurrency({ tenant_id: TENANT, currency: "EUR" })).toEqual({
      ok: false,
      error,
    });
    expect(m.updateTag).not.toHaveBeenCalled();
  });

  it("reads the slug of the tenant by id, so the 50-row list cap never matters", async () => {
    rpcs();
    await setTenantCurrency({ tenant_id: TENANT, currency: "EUR" });
    expect(m.slugRead).toHaveBeenCalledWith("tenants", TENANT);
    expect(m.rpc).not.toHaveBeenCalledWith("admin_list_tenants", expect.anything());
  });

  it("a failed slug read is not a success and invalidates nothing", async () => {
    rpcs({ list: { data: null, error: { code: "42501", message: "x" } } });
    expect(await setTenantCurrency({ tenant_id: TENANT, currency: "EUR" })).toEqual({
      ok: false,
      error: "forbidden",
    });
    expect(m.updateTag).not.toHaveBeenCalled();
  });
});

describe("rate limits (spec 007 AC 10, 11)", () => {
  const limited = { ok: false, error: { code: "RATE_LIMITED", retryAfterSeconds: 61 } };
  const refused = { ok: false, error: { code: "RATE_LIMITED", retryAfterSeconds: 61 } };

  it("adminSignIn counts the IP, then the lower-cased email, before any Auth call", async () => {
    await adminSignIn(
      null,
      form({ email: "Admin@Platform.test", password: "Password@123!" }),
    ).catch(() => undefined);
    expect(rl.take).toHaveBeenCalledWith(
      { bucket: "admin-signin.ip", value: "198.51.100.7" },
      { bucket: "admin-signin.email", value: "admin@platform.test" },
    );
  });

  it("adminSignIn over the limit: RATE_LIMITED, no Auth call, no definer call, no token", async () => {
    rl.take.mockResolvedValue(limited);
    const res = await adminSignIn(
      null,
      form({ email: "admin@platform.test", password: "Password@123!" }),
    );
    expect(res).toEqual(refused);
    expect(m.signIn).not.toHaveBeenCalled();
    expect(m.rpc).not.toHaveBeenCalled();
    expect(m.issue).not.toHaveBeenCalled();
  });

  it("adminSignIn with the limiter down answers unavailable and does nothing else (fail closed)", async () => {
    rl.take.mockResolvedValue({ ok: false, error: "unavailable" });
    const res = await adminSignIn(
      null,
      form({ email: "admin@platform.test", password: "Password@123!" }),
    );
    expect(res).toEqual({ ok: false, error: "unavailable" });
    expect(m.signIn).not.toHaveBeenCalled();
  });

  it("adminReauth: the IP bucket comes before getUser, the signed-in user's email bucket before the password", async () => {
    rl.take.mockResolvedValueOnce(limited);
    expect(await adminReauth(null, form({ password: "x" }))).toEqual(refused);
    expect(m.getUser).not.toHaveBeenCalled();

    rl.take.mockReset();
    rl.take.mockResolvedValueOnce({ ok: true }).mockResolvedValueOnce(limited);
    expect(await adminReauth(null, form({ password: "x", email: "evil@x.test" }))).toEqual(refused);
    expect(rl.take).toHaveBeenLastCalledWith({
      bucket: "admin-signin.email",
      value: "admin@platform.test",
    });
    expect(m.signIn).not.toHaveBeenCalled();
    expect(m.rpc).not.toHaveBeenCalled();
    expect(m.issue).not.toHaveBeenCalled();
  });
});
