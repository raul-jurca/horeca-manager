import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  verifyOtp: vi.fn(),
  afterTasks: [] as Promise<void>[],
  resetForEmail: vi.fn(),
  hasRecoverySession: vi.fn(),
  loadMyTenants: vi.fn(),
  rpc: vi.fn(),
  getClaims: vi.fn(),
  updateUser: vi.fn(),
  signOut: vi.fn(),
  issueReauthToken: vi.fn(),
  tenantHref: vi.fn(),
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
vi.mock("next/server", () => ({ after: (fn: () => Promise<void>) => m.afterTasks.push(fn()) }));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ host: "localhost:3000" }) }));
vi.mock("next/navigation", () => ({ redirect: m.redirect }));
vi.mock("@/lib/supabase/mailer", () => ({
  createMailerClient: () => ({ auth: { resetPasswordForEmail: m.resetForEmail } }),
}));
vi.mock("@/lib/auth/recovery-check", () => ({ hasRecoverySession: m.hasRecoverySession }));
vi.mock("@/lib/auth/reauth-token", () => ({ issueReauthToken: m.issueReauthToken }));
vi.mock("@/lib/routing/tenant-path.server", () => ({ tenantHref: m.tenantHref }));
vi.mock("@/lib/account/memberships", async (orig) => ({
  ...(await orig<typeof import("@/lib/account/memberships")>()),
  loadMyTenants: m.loadMyTenants,
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    rpc: m.rpc,
    auth: {
      updateUser: m.updateUser,
      signOut: m.signOut,
      verifyOtp: m.verifyOtp,
      getClaims: m.getClaims,
    },
  }),
}));

import { confirmLink, requestPasswordReset, resetPassword } from "./actions";

const flush = () => Promise.all(m.afterTasks.splice(0));

const form = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};
const real = (slug = "bar") => ({ slug, name: slug.toUpperCase(), is_demo: false, role: "waiter" });
const set = { new_password: "new-password-12", confirm_password: "new-password-12" };

beforeEach(() => {
  vi.clearAllMocks();
  rl.take.mockResolvedValue({ ok: true });
  m.afterTasks.length = 0;
  vi.spyOn(console, "error").mockImplementation(() => {});
  m.resetForEmail.mockResolvedValue({ error: null });
  m.hasRecoverySession.mockResolvedValue({ userId: "u1" });
  m.loadMyTenants.mockResolvedValue([real()]);
  m.rpc.mockResolvedValue({ data: false, error: null });
  m.getClaims.mockResolvedValue({ data: { claims: { session_id: "sess-r" } }, error: null });
  m.updateUser.mockResolvedValue({ error: null });
  m.verifyOtp.mockResolvedValue({ error: null });
  m.signOut.mockResolvedValue({ error: null });
  m.tenantHref.mockImplementation(async (slug: string, path: string) => `/r/${slug}${path}`);
});

describe("requestPasswordReset", () => {
  it("sends the mail with the cookie-less mailer and answers neutrally", async () => {
    const res = await requestPasswordReset(null, form({ email: "ana@bar.test", tenant: "bar" }));
    expect(res).toEqual({ ok: true, data: undefined });
    await flush();
    expect(m.resetForEmail).toHaveBeenCalledWith("ana@bar.test", {
      redirectTo: expect.stringMatching(/\/auth\/reset$/),
    });
  });

  it("sends nothing for a demo account and gives the SAME answer", async () => {
    const real = await requestPasswordReset(null, form({ email: "ana@bar.test" }));
    const demo = await requestPasswordReset(null, form({ email: "Waiter@Bistro.DEMO" }));
    expect(demo).toEqual(real);
    await flush();
    expect(m.resetForEmail).toHaveBeenCalledTimes(1);
  });

  it.each([
    [
      "an Auth error (unknown email, rate limit)",
      () =>
        m.resetForEmail.mockResolvedValue({
          error: { status: 429, code: "over_email_send_rate_limit" },
        }),
    ],
    ["a thrown error", () => m.resetForEmail.mockRejectedValue(new Error("network"))],
  ])("still answers neutrally on %s", async (_n, arrange) => {
    arrange();
    expect(await requestPasswordReset(null, form({ email: "nobody@bar.test" }))).toEqual({
      ok: true,
      data: undefined,
    });
    await flush();
  });

  it.each([
    ["not an email", "nope"],
    ["empty", ""],
    ["too long", `${"a".repeat(320)}@x.test`],
  ])("refuses %s without sending", async (_n, email) => {
    expect(await requestPasswordReset(null, form({ email }))).toEqual({
      ok: false,
      error: "invalid_input",
    });
    expect(m.resetForEmail).not.toHaveBeenCalled();
  });

  it("refuses a malformed tenant slug", async () => {
    expect(await requestPasswordReset(null, form({ email: "a@b.test", tenant: "WWW" }))).toEqual({
      ok: false,
      error: "invalid_input",
    });
  });
});

describe("requestPasswordReset timing", () => {
  it("answers before a slow mailer finishes", async () => {
    let release: () => void = () => {};
    m.resetForEmail.mockReturnValue(new Promise((r) => (release = () => r({ error: null }))));
    const res = await requestPasswordReset(null, form({ email: "ana@bar.test" }));
    expect(res).toEqual({ ok: true, data: undefined });
    release();
    await flush();
  });
});

describe("resetPassword", () => {
  it("needs a session from an emailed link", async () => {
    m.hasRecoverySession.mockResolvedValue(null);
    expect(await resetPassword(null, form(set))).toEqual({ ok: false, error: "link_expired" });
    expect(m.updateUser).not.toHaveBeenCalled();
  });

  it("a demo-only account is refused before Auth is called", async () => {
    m.loadMyTenants.mockResolvedValue([{ ...real("bistro"), is_demo: true }]);
    expect(await resetPassword(null, form(set))).toEqual({
      ok: false,
      error: "demo_account_locked",
    });
    expect(m.updateUser).not.toHaveBeenCalled();
  });

  it("unreadable memberships stop the reset", async () => {
    m.loadMyTenants.mockResolvedValue(null);
    expect(await resetPassword(null, form(set))).toEqual({ ok: false, error: "unavailable" });
    expect(m.updateUser).not.toHaveBeenCalled();
  });

  it("two different passwords are refused with our own message", async () => {
    const res = await resetPassword(null, form({ ...set, confirm_password: "other-password-1" }));
    expect(res).toMatchObject({
      ok: false,
      error: "invalid_input",
      detail: "The passwords do not match",
    });
    expect(m.updateUser).not.toHaveBeenCalled();
  });

  it("one restaurant: sets the password (no current one), ends other sessions, goes to its /pos", async () => {
    await expect(resetPassword(null, form(set))).rejects.toThrow("REDIRECT:/r/bar/pos");
    expect(m.updateUser).toHaveBeenCalledWith({
      password: "new-password-12",
      data: { password_set: true },
    });
    expect(m.signOut).toHaveBeenCalledWith({ scope: "others" });
  });

  it.each([
    ["owner", "/manage"],
    ["manager", "/manage"],
    ["waiter", "/pos"],
    ["host", "/pos"],
    ["kitchen", "/pos"],
  ])("a %s of one restaurant lands where the login sends them (%s)", async (role, path) => {
    m.loadMyTenants.mockResolvedValue([{ ...real("bar"), role }]);
    await expect(resetPassword(null, form(set))).rejects.toThrow(`REDIRECT:/r/bar${path}`);
  });

  it("several restaurants: returns a chooser instead of redirecting", async () => {
    m.loadMyTenants.mockResolvedValue([real("bar"), real("cafe")]);
    expect(await resetPassword(null, form(set))).toEqual({
      ok: true,
      data: {
        kind: "tenants",
        tenants: [
          { name: "BAR", href: "/r/bar/pos" },
          { name: "CAFE", href: "/r/cafe/pos" },
        ],
      },
    });
    expect(m.redirect).not.toHaveBeenCalled();
  });

  it("a platform admin goes to /admin with a fresh re-auth token", async () => {
    m.rpc.mockResolvedValue({ data: true, error: null });
    m.loadMyTenants.mockResolvedValue([]);
    await expect(resetPassword(null, form(set))).rejects.toThrow("REDIRECT:/admin");
    expect(m.issueReauthToken).toHaveBeenCalledWith("admin", "u1", "sess-r");
  });

  it("no restaurant and not an admin goes to the start page", async () => {
    m.loadMyTenants.mockResolvedValue([]);
    await expect(resetPassword(null, form(set))).rejects.toThrow("REDIRECT:/");
  });

  it("an Auth refusal comes back as a code and no redirect", async () => {
    m.updateUser.mockResolvedValue({ error: { status: 422, code: "weak_password" } });
    expect(await resetPassword(null, form(set))).toEqual({ ok: false, error: "weak_password" });
    expect(m.redirect).not.toHaveBeenCalled();
  });
});

describe("confirmLink", () => {
  const ID = "0b1f6c1e-3d3a-4c55-9a53-0d9e2f4f7a10";
  const link = (o: Record<string, string>) => form({ token_hash: "abc", type: "recovery", ...o });

  it("verifies the token and goes to the allowed next", async () => {
    await expect(confirmLink(link({ next: "/auth/reset" }))).rejects.toThrow(
      "REDIRECT:/auth/reset",
    );
    expect(m.verifyOtp).toHaveBeenCalledWith({ token_hash: "abc", type: "recovery" });
  });

  it("reduces an absolute same-origin next (an invite's RedirectTo) to its path", async () => {
    const next = `http://localhost:3000/invite/${ID}`;
    await expect(confirmLink(link({ type: "invite", next }))).rejects.toThrow(
      `REDIRECT:/invite/${ID}`,
    );
  });

  it.each([
    ["another origin", "https://evil.example/auth/reset"],
    ["protocol-relative", "//evil.example/auth/reset"],
    ["a page that is not on the list", "/pos"],
    ["admin", "/admin"],
    ["encoded slash", "%2F%2Fevil.example"],
    ["double encoded", "%252Fevil.example"],
    ["backslash", "/\\evil.example"],
    ["userinfo trick", "http://localhost:3000@evil.example/auth/reset"],
    ["javascript:", "javascript:alert(1)"],
  ])("falls back to / for %s", async (_n, next) => {
    await expect(confirmLink(link({ next }))).rejects.toThrow("REDIRECT:/");
  });

  it("a missing next goes to /", async () => {
    await expect(confirmLink(link({}))).rejects.toThrow("REDIRECT:/");
  });

  it("a bad or used token goes to the expired page", async () => {
    m.verifyOtp.mockResolvedValue({ error: { status: 403, code: "otp_expired" } });
    await expect(confirmLink(link({ next: "/auth/reset" }))).rejects.toThrow(
      "REDIRECT:/auth/reset?error=expired",
    );
  });

  it.each([
    ["a missing token", { token_hash: "" }],
    ["an unknown type", { type: "signup" }],
    ["email_change", { type: "email_change" }],
    ["an oversized token", { token_hash: "a".repeat(300) }],
  ])("%s never reaches verifyOtp", async (_n, o) => {
    await expect(confirmLink(link(o))).rejects.toThrow("REDIRECT:/auth/reset?error=expired");
    expect(m.verifyOtp).not.toHaveBeenCalled();
  });
});

describe("requestPasswordReset rate limits (spec 007 AC 10, 11)", () => {
  const limited = { ok: false, error: { code: "RATE_LIMITED", retryAfterSeconds: 3000 } };

  it("counts the IP and the lower-cased email, demo and unknown addresses included", async () => {
    await requestPasswordReset(null, form({ email: "Ana@Bar.test" }));
    await requestPasswordReset(null, form({ email: "waiter@bistro.demo" }));
    expect(rl.take).toHaveBeenNthCalledWith(
      1,
      { bucket: "forgot-password.ip", value: "198.51.100.7" },
      { bucket: "forgot-password.email", value: "ana@bar.test" },
    );
    expect(rl.take).toHaveBeenCalledTimes(2);
  });

  it("over the limit: RATE_LIMITED and no mail", async () => {
    rl.take.mockResolvedValue(limited);
    expect(await requestPasswordReset(null, form({ email: "ana@bar.test" }))).toEqual(limited);
    await flush();
    expect(m.resetForEmail).not.toHaveBeenCalled();
  });

  it("the limiter being down is a generic error and no mail (fail closed)", async () => {
    rl.take.mockResolvedValue({ ok: false, error: "unavailable" });
    expect(await requestPasswordReset(null, form({ email: "ana@bar.test" }))).toEqual({
      ok: false,
      error: "unavailable",
    });
    await flush();
    expect(m.resetForEmail).not.toHaveBeenCalled();
  });

  it("a malformed email is refused before it is counted", async () => {
    await requestPasswordReset(null, form({ email: "nope" }));
    expect(rl.take).not.toHaveBeenCalled();
  });
});
