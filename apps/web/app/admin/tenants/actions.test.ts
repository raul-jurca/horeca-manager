import { beforeEach, describe, expect, it, vi } from "vitest";

const T = "11111111-1111-4111-8111-111111111111";
const INVITE = "22222222-2222-4222-8222-222222222222";
const USER = "55555555-5555-4555-8555-555555555555";

const m = vi.hoisted(() => ({
  calls: [] as string[],
  rpc: vi.fn(),
  slugRead: vi.fn(),
  invite: vi.fn(),
  otp: vi.fn(),
  guard: vi.fn(),
  redirect: vi.fn((url: string) => {
    throw new Error(`REDIRECT:${url}`);
  }),
}));

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({
  updateTag: (tag: string) => m.calls.push(`updateTag:${tag}`),
  revalidateTag: () => {
    throw new Error("a Server Action must use updateTag");
  },
}));
vi.mock("next/navigation", () => ({ redirect: m.redirect }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: () => m.slugRead() }) }),
    }),
  }),
}));
vi.mock("@/lib/supabase/service", () => ({
  // adminRpc calls the service client; the arguments must carry the admin id from the guard.
  createServiceClient: () => ({
    auth: { admin: { inviteUserByEmail: m.invite } },
    rpc: (name: string, args?: unknown) => {
      m.calls.push(`rpc:${name}`);
      return m.rpc(name, args);
    },
  }),
}));
vi.mock("@/lib/supabase/mailer", () => ({
  createMailerClient: () => ({ auth: { signInWithOtp: m.otp } }),
}));
vi.mock("@/lib/auth/require-admin", () => ({ requireAdminResult: m.guard }));

import {
  createTenant,
  deleteTenant,
  inviteOwner,
  reissueInvite,
  revokeInvite,
  sendInvite,
  setTenantPlan,
  updateTenant,
} from "./actions";

const tags = () => m.calls.filter((c) => c.startsWith("updateTag:"));
const ts = "2026-12-30T10:00:00+00:00";
const tenantRow = {
  id: T,
  name: "Run Xyz",
  slug: "run-xyz",
  timezone: "Europe/Bucharest",
  plan_code: "menu",
  is_demo: false,
  created_at: ts,
  updated_at: ts,
  currency: "RON",
  currency_symbol: "lei",
  symbol_position: "suffix",
  symbol_space: true,
  decimal_separator: ",",
  thousands_separator: ".",
};
const inviteRow = {
  id: INVITE,
  tenant_id: T,
  email: "owner@run-xyz.test",
  role: "owner",
  invited_by: USER,
  created_at: ts,
  updated_at: ts,
  sent_at: null,
  expires_at: null,
  accepted_at: null,
  revoked_at: null,
};
const dbError = (code: string) => ({ data: null, error: { code, message: "db text" } });

const createInput = {
  name: "Run Xyz",
  slug: "run-xyz",
  timezone: "Europe/Bucharest",
  currency: "RON",
  plan_code: "menu",
};

beforeEach(() => {
  vi.clearAllMocks();
  m.calls.length = 0;
  m.guard.mockResolvedValue({ ok: true, data: { userId: USER, email: "a@platform.test" } });
  m.rpc.mockResolvedValue({ data: tenantRow, error: null });
  m.slugRead.mockResolvedValue({ data: { slug: "run-xyz" }, error: null });
});

describe("every onboarding action", () => {
  const calls: [string, (input: unknown) => Promise<unknown>, unknown][] = [
    ["createTenant", createTenant, createInput],
    ["updateTenant", updateTenant, { tenant_id: T, name: "X", timezone: "UTC" }],
    ["deleteTenant", deleteTenant, { tenant_id: T }],
    ["inviteOwner", inviteOwner, { tenant_id: T, email: "a@b.co" }],
    ["revokeInvite", revokeInvite, { invite_id: INVITE }],
    ["reissueInvite", reissueInvite, { invite_id: INVITE }],
    ["sendInvite", sendInvite, { invite_id: INVITE }],
    ["setTenantPlan", setTenantPlan, { tenant_id: T, plan_code: "service" }],
  ];

  it.each(calls)(
    "%s returns the guard's error and does nothing else",
    async (_n, action, input) => {
      for (const error of ["signed_out", "forbidden", "reauth_required", "unavailable"] as const) {
        m.guard.mockResolvedValue({ ok: false, error });
        expect(await action(input)).toEqual({ ok: false, error });
      }
      expect(m.rpc).not.toHaveBeenCalled();
      expect(tags()).toEqual([]);
    },
  );

  it.each(calls)("%s rejects bad input before any database call", async (_n, action) => {
    for (const bad of [null, undefined, {}, "x", { tenant_id: "nope", invite_id: "nope" }]) {
      expect(await action(bad)).toEqual({ ok: false, error: "invalid_input" });
    }
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it.each(calls)(
    "%s maps database errors to codes, never the database text",
    async (_n, action, input) => {
      m.rpc.mockResolvedValue(dbError("XX000"));
      const res = await action(input);
      expect(res).toEqual({ ok: false, error: "unavailable" });
      expect(JSON.stringify(res)).not.toContain("db text");
      expect(tags()).toEqual([]);
    },
  );
});

describe("createTenant", () => {
  it("creates, drops tenants and the slug's tag, then redirects to the new details", async () => {
    await expect(createTenant(createInput)).rejects.toThrow(`REDIRECT:/admin/tenants/${T}`);
    expect(m.rpc).toHaveBeenCalledWith("admin_create_tenant", {
      p_admin_user_id: USER,
      p_name: "Run Xyz",
      p_slug: "run-xyz",
      p_timezone: "Europe/Bucharest",
      p_currency: "RON",
      p_plan_code: "menu",
    });
    expect(m.calls).toEqual([
      "rpc:admin_create_tenant",
      "updateTag:tenants",
      "updateTag:tenant:run-xyz",
    ]);
  });

  it("refuses an unknown plan, a bad slug, an unknown currency and a long name", async () => {
    for (const bad of [
      { ...createInput, plan_code: "gold" },
      { ...createInput, plan_code: undefined },
      { ...createInput, slug: "Run_Xyz" },
      { ...createInput, slug: "ab" },
      { ...createInput, currency: "XXX" },
      { ...createInput, name: "x".repeat(81) },
      { ...createInput, name: "   " },
    ]) {
      expect(await createTenant(bad)).toEqual({ ok: false, error: "invalid_input" });
    }
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it.each([
    ["AD003", "slug_reserved"],
    ["AD004", "slug_taken"],
    ["22023", "invalid_input"],
    ["42501", "forbidden"],
  ])("maps %s to %s without invalidating", async (code, error) => {
    m.rpc.mockResolvedValue(dbError(code));
    expect(await createTenant(createInput)).toEqual({ ok: false, error });
    expect(tags()).toEqual([]);
    expect(m.redirect).not.toHaveBeenCalled();
  });

  it("a malformed row is not a success", async () => {
    m.rpc.mockResolvedValue({ data: { id: T }, error: null });
    expect(await createTenant(createInput)).toEqual({ ok: false, error: "unavailable" });
    expect(tags()).toEqual([]);
  });
});

describe("a stray foreign-key error outside delete", () => {
  it("is not reported as tenant_not_empty", async () => {
    m.rpc.mockResolvedValue(dbError("23503"));
    expect(await createTenant(createInput)).toEqual({ ok: false, error: "unavailable" });
    expect(await inviteOwner({ tenant_id: T, email: "a@b.co" })).toEqual({
      ok: false,
      error: "unavailable",
    });
    expect(await setTenantPlan({ tenant_id: T, plan_code: "full" })).toEqual({
      ok: false,
      error: "unavailable",
    });
  });
});

describe("updateTenant", () => {
  it("updates, then drops the slug's tag and tenants", async () => {
    const res = await updateTenant({ tenant_id: T, name: " Run Xyz 2 ", timezone: "UTC" });
    expect(res).toEqual({ ok: true, data: { name: "Run Xyz", timezone: "Europe/Bucharest" } });
    expect(m.rpc).toHaveBeenCalledWith("admin_update_tenant", {
      p_admin_user_id: USER,
      p_tenant_id: T,
      p_name: "Run Xyz 2",
      p_timezone: "UTC",
    });
    expect(tags()).toEqual([
      "updateTag:tenant:run-xyz",
      `updateTag:tenant:${T}:menu`,
      `updateTag:tenant:${T}:hours`,
      "updateTag:tenants",
    ]);
  });

  it("ignores a slug sent by the client", async () => {
    await updateTenant({ tenant_id: T, name: "A", timezone: "UTC", slug: "other" });
    expect(m.rpc).toHaveBeenCalledWith("admin_update_tenant", {
      p_admin_user_id: USER,
      p_tenant_id: T,
      p_name: "A",
      p_timezone: "UTC",
    });
  });

  it("refuses an unknown timezone", async () => {
    expect(await updateTenant({ tenant_id: T, name: "A", timezone: "Mars/Base" })).toEqual({
      ok: false,
      error: "invalid_input",
    });
  });
});

describe("deleteTenant", () => {
  it("reads the slug first, deletes, drops tags and redirects to the list", async () => {
    m.rpc.mockResolvedValue({ data: null, error: null });
    await expect(deleteTenant({ tenant_id: T })).rejects.toThrow("REDIRECT:/admin");
    expect(m.rpc).toHaveBeenCalledWith("admin_delete_tenant", {
      p_admin_user_id: USER,
      p_tenant_id: T,
    });
    expect(m.calls).toEqual([
      "rpc:admin_delete_tenant",
      "updateTag:tenants",
      "updateTag:tenant:run-xyz",
    ]);
  });

  it("tenant_not_empty (and a stray foreign key) is returned, nothing is dropped", async () => {
    for (const code of ["AD005", "23503"]) {
      m.rpc.mockResolvedValue(dbError(code));
      expect(await deleteTenant({ tenant_id: T })).toEqual({
        ok: false,
        error: "tenant_not_empty",
      });
    }
    expect(tags()).toEqual([]);
    expect(m.redirect).not.toHaveBeenCalled();
  });

  it("an unknown tenant is not_found and nothing is deleted", async () => {
    m.slugRead.mockResolvedValue({ data: null, error: null });
    expect(await deleteTenant({ tenant_id: T })).toEqual({ ok: false, error: "not_found" });
    expect(m.rpc).not.toHaveBeenCalled();
  });
});

describe("inviteOwner, revokeInvite, reissueInvite", () => {
  beforeEach(() => m.rpc.mockResolvedValue({ data: inviteRow, error: null }));

  it("inviteOwner lower-cases and trims the email and returns the row", async () => {
    const res = await inviteOwner({ tenant_id: T, email: "  Owner@Run-Xyz.test " });
    expect(res).toEqual({ ok: true, data: inviteRow });
    expect(m.rpc).toHaveBeenCalledWith("admin_invite_owner", {
      p_admin_user_id: USER,
      p_tenant_id: T,
      p_email: "owner@run-xyz.test",
    });
    expect(tags()).toEqual([]); // invites are never cached
  });

  it("inviteOwner refuses a malformed email", async () => {
    for (const email of ["", "nope", "a@", "@b.co"]) {
      expect(await inviteOwner({ tenant_id: T, email })).toEqual({
        ok: false,
        error: "invalid_input",
      });
    }
  });

  it("revoke and re-issue call their own function with the invite id", async () => {
    expect(await revokeInvite({ invite_id: INVITE })).toEqual({ ok: true, data: inviteRow });
    expect(m.rpc).toHaveBeenLastCalledWith("admin_revoke_invite", {
      p_admin_user_id: USER,
      p_invite_id: INVITE,
    });
    expect(await reissueInvite({ invite_id: INVITE })).toEqual({ ok: true, data: inviteRow });
    expect(m.rpc).toHaveBeenLastCalledWith("admin_reissue_invite", {
      p_admin_user_id: USER,
      p_invite_id: INVITE,
    });
  });

  it.each([
    ["AD006", "invite_exists"],
    ["AD007", "invite_not_open"],
    ["AD001", "not_found"],
  ])("maps %s to %s", async (code, error) => {
    m.rpc.mockResolvedValue(dbError(code));
    expect(await inviteOwner({ tenant_id: T, email: "a@b.co" })).toEqual({ ok: false, error });
    expect(await revokeInvite({ invite_id: INVITE })).toEqual({ ok: false, error });
  });
});

describe("setTenantPlan", () => {
  it("changes the plan, then drops the same tags as the demo switch", async () => {
    m.rpc.mockResolvedValue({ data: "service", error: null });
    expect(await setTenantPlan({ tenant_id: T, plan_code: "service" })).toEqual({
      ok: true,
      data: { plan_code: "service" },
    });
    expect(m.rpc).toHaveBeenCalledWith("admin_set_tenant_plan", {
      p_admin_user_id: USER,
      p_tenant_id: T,
      p_plan_code: "service",
    });
    expect(m.calls).toEqual([
      "rpc:admin_set_tenant_plan",
      "updateTag:tenant:run-xyz",
      `updateTag:tenant:${T}:menu`,
      `updateTag:tenant:${T}:hours`,
      "updateTag:tenants",
    ]);
  });

  it("refuses an unknown plan", async () => {
    expect(await setTenantPlan({ tenant_id: T, plan_code: "gold" })).toEqual({
      ok: false,
      error: "invalid_input",
    });
  });

  it("an unknown tenant is not_found", async () => {
    m.slugRead.mockResolvedValue({ data: null, error: null });
    expect(await setTenantPlan({ tenant_id: T, plan_code: "full" })).toEqual({
      ok: false,
      error: "not_found",
    });
    expect(m.rpc).not.toHaveBeenCalled();
  });
});

describe("sendInvite", () => {
  const sent = {
    id: INVITE,
    email: "owner@run-xyz.test",
    tenant_slug: "run-xyz",
    tenant_name: "Run Xyz",
    sent_at: ts,
    expires_at: "2027-01-06T10:00:00+00:00",
  };
  const redirectTo = `http://localhost:3000/invite/${INVITE}`;

  beforeEach(() => {
    m.rpc.mockResolvedValue({ data: [sent], error: null });
    m.invite.mockResolvedValue({ data: {}, error: null });
    m.otp.mockResolvedValue({ data: {}, error: null });
  });

  it("marks the invite sent with the admin's id, then invites a new person by email", async () => {
    expect(await sendInvite({ invite_id: INVITE })).toEqual({
      ok: true,
      data: { email: "owner@run-xyz.test", expires_at: sent.expires_at },
    });
    expect(m.rpc).toHaveBeenCalledWith("admin_send_invite", {
      p_admin_user_id: USER,
      p_invite_id: INVITE,
    });
    expect(m.invite).toHaveBeenCalledWith("owner@run-xyz.test", { redirectTo });
    expect(m.otp).not.toHaveBeenCalled();
  });

  it.each(["email_exists", "user_already_exists"])(
    "falls back to a sign-in link without creating a user on %s",
    async (code) => {
      m.invite.mockResolvedValue({ data: { user: null }, error: { status: 422, code } });
      expect((await sendInvite({ invite_id: INVITE })).ok).toBe(true);
      expect(m.otp).toHaveBeenCalledWith({
        email: "owner@run-xyz.test",
        options: { shouldCreateUser: false, emailRedirectTo: redirectTo },
      });
    },
  );

  it("sends no email when the database refuses (rate limit, demo account, closed invite)", async () => {
    for (const [code, error] of [
      ["AD008", "invite_rate_limited"],
      ["AD009", "invite_demo_account"],
      ["AD007", "invite_not_open"],
    ] as const) {
      m.rpc.mockResolvedValue(dbError(code));
      expect(await sendInvite({ invite_id: INVITE })).toEqual({ ok: false, error });
    }
    expect(m.invite).not.toHaveBeenCalled();
    expect(m.otp).not.toHaveBeenCalled();
  });

  it("reports email_failed, so the admin can resend, when Auth fails", async () => {
    m.invite.mockResolvedValue({
      data: { user: null },
      error: { status: 500, code: "unexpected_failure" },
    });
    expect(await sendInvite({ invite_id: INVITE })).toEqual({ ok: false, error: "email_failed" });
    expect(m.otp).not.toHaveBeenCalled();

    m.invite.mockRejectedValue(new Error("network"));
    expect(await sendInvite({ invite_id: INVITE })).toEqual({ ok: false, error: "email_failed" });
  });

  it("reports email_failed when the fallback sign-in link also fails", async () => {
    m.invite.mockResolvedValue({
      data: { user: null },
      error: { status: 422, code: "email_exists" },
    });
    m.otp.mockResolvedValue({
      data: {},
      error: { status: 429, code: "over_email_send_rate_limit" },
    });
    expect(await sendInvite({ invite_id: INVITE })).toEqual({ ok: false, error: "email_failed" });
  });

  it("a malformed database row is not a success and sends nothing", async () => {
    m.rpc.mockResolvedValue({ data: [{ id: INVITE }], error: null });
    expect(await sendInvite({ invite_id: INVITE })).toEqual({ ok: false, error: "unavailable" });
    expect(m.invite).not.toHaveBeenCalled();
  });
});
