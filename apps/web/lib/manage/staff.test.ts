import { beforeEach, describe, expect, it, vi } from "vitest";

const TENANT = {
  id: "11111111-1111-4111-8111-111111111111",
  slug: "bistro",
  name: "Bistro",
  is_demo: false,
};
const MEMBER = "44444444-4444-4444-8444-444444444444";
const INVITE = "33333333-3333-4333-8333-333333333333";
const USER = "55555555-5555-4555-8555-555555555555";
const NOW = "2027-01-05T10:00:00+00:00";

const m = vi.hoisted(() => ({
  requireManage: vi.fn(),
  requireManagePage: vi.fn(),
  rpc: vi.fn(),
  send: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth/require-manage", () => ({
  requireManage: m.requireManage,
  requireManagePage: m.requireManagePage,
}));
vi.mock("@/lib/auth/invite-email", () => ({ sendInviteEmail: m.send }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ rpc: (name: string, args: unknown) => m.rpc(name, args) }),
}));

import {
  inviteStaff,
  loadStaffPage,
  removeMember,
  resendStaffInvite,
  revokeStaffInvite,
  setMemberActive,
  setMemberName,
  setMemberRole,
} from "./staff";

const sendRow = {
  invite_id: INVITE,
  email: "new@bistro.test",
  role: "waiter",
  tenant_slug: "bistro",
  tenant_name: "Bistro",
  sent_at: NOW,
  expires_at: "2027-01-12T10:00:00+00:00",
};
const memberRow = {
  id: MEMBER,
  tenant_id: TENANT.id,
  user_id: USER,
  role: "waiter",
  display_name: "Ana",
  active: true,
  last_seen_at: null,
  created_at: NOW,
  updated_at: NOW,
};

beforeEach(() => {
  vi.clearAllMocks();
  m.requireManage.mockResolvedValue({
    ok: true,
    data: { tenant: TENANT, user: { id: USER }, role: "manager" },
  });
  m.send.mockResolvedValue(true);
});

const dbError = (code: string, details = "") => ({
  data: null,
  error: { code, details, message: "x" },
});

describe("every action starts with requireManage and passes the route tenant id", () => {
  const cases: [string, () => Promise<unknown>, string, object][] = [
    [
      "inviteStaff",
      () => inviteStaff("bistro", { email: "New@Bistro.test ", role: "waiter" }),
      "manage_invite_staff",
      { p_email: "new@bistro.test", p_role: "waiter" },
    ],
    [
      "resendStaffInvite",
      () => resendStaffInvite("bistro", { invite_id: INVITE }),
      "manage_resend_invite",
      { p_invite_id: INVITE },
    ],
    [
      "revokeStaffInvite",
      () => revokeStaffInvite("bistro", { invite_id: INVITE }),
      "manage_revoke_invite",
      { p_invite_id: INVITE },
    ],
    [
      "setMemberRole",
      () => setMemberRole("bistro", { member_id: MEMBER, role: "host" }),
      "manage_set_member_role",
      { p_member_id: MEMBER, p_role: "host" },
    ],
    [
      "setMemberActive",
      () => setMemberActive("bistro", { member_id: MEMBER, active: false }),
      "manage_set_member_active",
      { p_member_id: MEMBER, p_active: false },
    ],
    [
      "removeMember",
      () => removeMember("bistro", { member_id: MEMBER }),
      "manage_remove_member",
      { p_member_id: MEMBER },
    ],
    [
      "setMemberName",
      () => setMemberName("bistro", { member_id: MEMBER, name: " Ana M " }),
      "manage_set_member_name",
      { p_member_id: MEMBER, p_name: "Ana M" },
    ],
  ];

  beforeEach(() => {
    m.rpc.mockImplementation(async (name: string) => {
      if (name === "manage_invite_staff" || name === "manage_resend_invite")
        return { data: [sendRow], error: null };
      if (name.startsWith("manage_set_member")) return { data: memberRow, error: null };
      return { data: null, error: null };
    });
  });

  it.each(cases)("%s", async (_n, call, fn, args) => {
    await call();
    expect(m.requireManage).toHaveBeenCalledWith("bistro", "menu_admin");
    expect(m.rpc).toHaveBeenCalledWith(fn, { p_tenant_id: TENANT.id, ...args });
  });

  it.each(cases)("%s: a guard failure stops before any database call", async (_n, call) => {
    for (const error of [
      "signed_out",
      "forbidden",
      "access_off",
      "not_in_plan",
      "reauth_required",
      "unavailable",
    ]) {
      m.requireManage.mockResolvedValue({ ok: false, error });
      expect(await call()).toEqual({ ok: false, error });
    }
    expect(m.rpc).not.toHaveBeenCalled();
    expect(m.send).not.toHaveBeenCalled();
  });

  it("ignores a tenant_id (or anything else) smuggled into the input", async () => {
    await setMemberRole("bistro", {
      member_id: MEMBER,
      role: "host",
      tenant_id: "99999999-9999-4999-8999-999999999999",
    });
    expect(m.rpc).toHaveBeenCalledWith("manage_set_member_role", {
      p_tenant_id: TENANT.id,
      p_member_id: MEMBER,
      p_role: "host",
    });
  });
});

describe("input validation (no database call)", () => {
  it.each([
    ["inviteStaff bad email", () => inviteStaff("bistro", { email: "nope", role: "waiter" })],
    ["inviteStaff owner role", () => inviteStaff("bistro", { email: "a@b.test", role: "owner" })],
    [
      "inviteStaff unknown role",
      () => inviteStaff("bistro", { email: "a@b.test", role: "emperor" }),
    ],
    ["inviteStaff nothing", () => inviteStaff("bistro", undefined)],
    ["resend bad id", () => resendStaffInvite("bistro", { invite_id: "x" })],
    ["revoke bad id", () => revokeStaffInvite("bistro", {})],
    ["role owner", () => setMemberRole("bistro", { member_id: MEMBER, role: "owner" })],
    ["role bad member", () => setMemberRole("bistro", { member_id: "1", role: "host" })],
    ["active not boolean", () => setMemberActive("bistro", { member_id: MEMBER, active: "no" })],
    ["remove no member", () => removeMember("bistro", {})],
    ["name empty", () => setMemberName("bistro", { member_id: MEMBER, name: "  " })],
    ["name too long", () => setMemberName("bistro", { member_id: MEMBER, name: "x".repeat(61) })],
    ["name bidi override", () => setMemberName("bistro", { member_id: MEMBER, name: "Ana\u202e" })],
  ])("%s -> invalid_input", async (_n, call) => {
    expect(await call()).toEqual({ ok: false, error: "invalid_input" });
    expect(m.rpc).not.toHaveBeenCalled();
  });
});

describe("database errors map to keys", () => {
  const acts: [string, () => Promise<unknown>][] = [
    ["invite", () => inviteStaff("bistro", { email: "a@b.test", role: "waiter" })],
    ["resend", () => resendStaffInvite("bistro", { invite_id: INVITE })],
    ["revoke", () => revokeStaffInvite("bistro", { invite_id: INVITE })],
    ["role", () => setMemberRole("bistro", { member_id: MEMBER, role: "host" })],
    ["active", () => setMemberActive("bistro", { member_id: MEMBER, active: true })],
    ["remove", () => removeMember("bistro", { member_id: MEMBER })],
    ["name", () => setMemberName("bistro", { member_id: MEMBER, name: "Ana" })],
  ];
  const errs: [string, string, string][] = [
    ["42501", "role_rule", "role_rule"],
    ["42501", "self", "self"],
    ["42501", "owner_invite", "owner_invite"],
    ["42501", "owner_role", "owner_role"],
    ["42501", "", "forbidden"],
    ["22023", "already_member", "already_member"],
    ["22023", "name", "invalid_input"],
    ["PL001", "manager", "role_not_in_plan"],
    ["PL002", "max_staff", "max_staff"],
    ["MG007", "", "last_owner"],
    ["MG010", "", "not_found"],
    ["MG011", "", "invite_exists"],
    ["MG012", "", "invite_not_open"],
    ["MG013", "", "invite_rate_limited"],
    ["MG013", "tenant", "invite_rate_limited_tenant"],
    ["MG014", "members", "demo_locked_members"],
    ["MG014", "invites", "demo_locked_invites"],
    ["MG014", "demo_account", "demo_locked_account"],
    ["57014", "", "unavailable"],
  ];
  for (const [label, call] of acts) {
    it.each(errs)(`${label}: %s (%s) -> %s`, async (code, details, key) => {
      m.rpc.mockResolvedValue(dbError(code, details));
      expect(await call()).toEqual({ ok: false, error: key });
      expect(m.send).not.toHaveBeenCalled();
    });
  }

  it("a result that does not parse is unavailable, and no email goes out", async () => {
    m.rpc.mockResolvedValue({ data: [{ nonsense: true }], error: null });
    expect(await inviteStaff("bistro", { email: "a@b.test", role: "waiter" })).toEqual({
      ok: false,
      error: "unavailable",
    });
    expect(await setMemberRole("bistro", { member_id: MEMBER, role: "host" })).toEqual({
      ok: false,
      error: "unavailable",
    });
    expect(m.send).not.toHaveBeenCalled();
  });
});

describe("invite and resend emails", () => {
  beforeEach(() => {
    m.rpc.mockResolvedValue({ data: [sendRow], error: null });
  });

  it("invite: database first, then the email for the stored address and invite id", async () => {
    const res = await inviteStaff("bistro", { email: "new@bistro.test", role: "waiter" });
    expect(res).toEqual({ ok: true, data: sendRow });
    expect(m.send).toHaveBeenCalledWith("new@bistro.test", INVITE);
  });

  it("invite: a failed email is email_failed with the invite id, so Resend can retry", async () => {
    m.send.mockResolvedValue(false);
    expect(await inviteStaff("bistro", { email: "new@bistro.test", role: "waiter" })).toEqual({
      ok: false,
      error: "email_failed",
      invite_id: INVITE,
    });
  });

  it("resend: same path, and a failed email is email_failed", async () => {
    expect((await resendStaffInvite("bistro", { invite_id: INVITE })).ok).toBe(true);
    expect(m.send).toHaveBeenCalledWith("new@bistro.test", INVITE);
    m.send.mockResolvedValue(false);
    expect(await resendStaffInvite("bistro", { invite_id: INVITE })).toEqual({
      ok: false,
      error: "email_failed",
      invite_id: INVITE,
    });
  });

  it("exactly one email per successful call, after the database call, and no retry on failure", async () => {
    const order: string[] = [];
    m.rpc.mockImplementation(async () => {
      order.push("rpc");
      return { data: [sendRow], error: null };
    });
    m.send.mockImplementation(async () => {
      order.push("email");
      return false;
    });
    await inviteStaff("bistro", { email: "new@bistro.test", role: "waiter" });
    await resendStaffInvite("bistro", { invite_id: INVITE });
    expect(order).toEqual(["rpc", "email", "rpc", "email"]);
    expect(m.send).toHaveBeenCalledTimes(2);
  });

  it("a rate-limited or otherwise refused call sends no email", async () => {
    m.rpc.mockResolvedValue(dbError("MG013", "tenant"));
    await inviteStaff("bistro", { email: "new@bistro.test", role: "waiter" });
    await resendStaffInvite("bistro", { invite_id: INVITE });
    expect(m.send).not.toHaveBeenCalled();
  });

  it("revoke sends no email", async () => {
    m.rpc.mockResolvedValue({ data: null, error: null });
    expect(await revokeStaffInvite("bistro", { invite_id: INVITE })).toEqual({
      ok: true,
      data: undefined,
    });
    expect(m.send).not.toHaveBeenCalled();
  });

  it("the email is sent only for the address the database stored, not the typed one", async () => {
    m.rpc.mockResolvedValue({ data: [{ ...sendRow, email: "stored@bistro.test" }], error: null });
    await inviteStaff("bistro", { email: "typed@bistro.test", role: "waiter" });
    expect(m.send).toHaveBeenCalledWith("stored@bistro.test", INVITE);
  });
});

describe("member actions return the member row", () => {
  it("role, active, name", async () => {
    m.rpc.mockResolvedValue({ data: memberRow, error: null });
    for (const res of [
      await setMemberRole("bistro", { member_id: MEMBER, role: "host" }),
      await setMemberActive("bistro", { member_id: MEMBER, active: true }),
      await setMemberName("bistro", { member_id: MEMBER, name: "Ana" }),
    ]) {
      expect(res).toMatchObject({ ok: true, data: { id: MEMBER, role: "waiter" } });
    }
  });

  it("remove succeeds with no data", async () => {
    m.rpc.mockResolvedValue({ data: null, error: null });
    expect(await removeMember("bistro", { member_id: MEMBER })).toEqual({
      ok: true,
      data: undefined,
    });
  });
});

describe("loadStaffPage", () => {
  const summary = {
    plan_code: "service",
    is_demo: false,
    max_staff: 5,
    active_members: 2,
    open_invites: 1,
    invitable_roles: ["manager", "host", "waiter"],
  };
  const members = [
    {
      member_id: MEMBER,
      user_id: USER,
      display_name: "Ana",
      email: "a@b.test",
      role: "owner",
      active: true,
      last_seen_at: null,
      joined_at: NOW,
      is_self: true,
    },
  ];
  const invites = [
    {
      invite_id: INVITE,
      email: "n@b.test",
      role: "waiter",
      state: "open_sent",
      created_at: NOW,
      sent_at: NOW,
      expires_at: NOW,
    },
  ];
  beforeEach(() => {
    m.requireManagePage.mockResolvedValue({ tenant: TENANT, role: "owner" });
    m.rpc.mockImplementation(async (name: string) => {
      if (name === "manage_staff_summary") return { data: [summary], error: null };
      if (name === "manage_list_staff") return { data: members, error: null };
      return { data: invites, error: null };
    });
  });

  it("guards the page, then reads the three lists for the route tenant", async () => {
    const res = await loadStaffPage("bistro");
    expect(m.requireManagePage).toHaveBeenCalledWith("bistro", "menu_admin", {
      next: "/manage/staff",
    });
    for (const fn of ["manage_staff_summary", "manage_list_staff", "manage_list_staff_invites"]) {
      expect(m.rpc).toHaveBeenCalledWith(fn, { p_tenant_id: TENANT.id });
    }
    expect(res).toEqual({
      ok: true,
      data: {
        tenant: { id: TENANT.id, slug: "bistro", name: "Bistro", is_demo: false },
        viewerRole: "owner",
        summary,
        members,
        invites,
      },
    });
  });

  it("a page guard failure (redirect or 403) propagates and nothing is read", async () => {
    m.requireManagePage.mockRejectedValue(new Error("REDIRECT"));
    await expect(loadStaffPage("bistro")).rejects.toThrow("REDIRECT");
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("any failed or malformed read fails the whole load", async () => {
    const base = m.rpc.getMockImplementation()!;
    m.rpc.mockImplementation(async (name: string, args: unknown) =>
      name === "manage_list_staff" ? { data: null, error: { code: "x" } } : base(name, args),
    );
    expect(await loadStaffPage("bistro")).toEqual({ ok: false, error: "unavailable" });
    m.rpc.mockImplementation(async (name: string, args: unknown) =>
      name === "manage_list_staff_invites"
        ? { data: [{ junk: 1 }], error: null }
        : base(name, args),
    );
    expect(await loadStaffPage("bistro")).toEqual({ ok: false, error: "unavailable" });
    m.rpc.mockImplementation(async (name: string, args: unknown) =>
      name === "manage_staff_summary" ? { data: [], error: null } : base(name, args),
    );
    expect(await loadStaffPage("bistro")).toEqual({ ok: false, error: "unavailable" });
  });
});
