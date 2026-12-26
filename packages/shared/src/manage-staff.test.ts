import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  INVITE_ERROR_CODES,
  INVITE_MAX_SENDS_PER_TENANT_HOUR,
  INVITE_ROLES,
  MANAGE_ERROR_CODES,
  MANAGER_MANAGED_ROLES,
  MEMBER_SEEN_MIN_AGE_MINUTES,
  ROLE_PLAN_FEATURE,
  STAFF_INVITE_ROLES,
  TENANT_ROLES,
  inviteStaffInputSchema,
  memberNameSchema,
  removeMemberInputSchema,
  setMemberActiveInputSchema,
  setMemberNameInputSchema,
  setMemberRoleInputSchema,
  staffInviteIdInputSchema,
  staffInviteRowSchema,
  staffInviteSendResultSchema,
  staffMemberRowSchema,
  staffSummarySchema,
} from "./index";

// Every migration from this part on, in order: a later part may `create or replace` one of the functions below
// (006k added kitchen), so each parity check reads the LAST definition.
const migrationsDir = new URL("../../../supabase/migrations/", import.meta.url);
const sql = readdirSync(migrationsDir)
  .filter((f) => f >= "20270105000000" && f.endsWith(".sql"))
  .sort()
  .map((f) => readFileSync(new URL(f, migrationsDir), "utf8"))
  .join("\n");
/** The body of the last `create [or replace] function private.<name>` up to its closing `$$;`. */
function latest(name: string): string {
  const all = [
    ...sql.matchAll(
      new RegExp(`create (?:or replace )?function private\\.${name}[\\s\\S]*?\\$\\$;`, "g"),
    ),
  ];
  if (all.length === 0) throw new Error(`no definition of private.${name}`);
  return all[all.length - 1]![0];
}
const id = "11111111-0000-0000-0000-000000000001";
const ts = "2027-01-05T10:00:00+00:00";

describe("manage error codes (parity with private.manage_raise)", () => {
  const fn = latest("manage_raise");
  it("every code and SQLSTATE appears in the function, and nothing else", () => {
    const pairs = [...fn.matchAll(/when '([a-z_]+)' then '([0-9A-Z]{5})'/g)].map(
      (m) => [m[1], m[2]] as const,
    );
    expect(Object.fromEntries(pairs)).toEqual(MANAGE_ERROR_CODES);
  });
  it("the spec's MG001 to MG009 are exactly the documented ones", () => {
    const mg = Object.entries(MANAGE_ERROR_CODES).filter(([, c]) => c.startsWith("MG"));
    // MG015 and MG016 are the activity log's; MG017 is the manage session gate (#167); MG018 is a deactivated
    // restaurant (spec 009 amendment 3).
    const codes = mg.map(([, c]) => c);
    expect(codes.filter((c) => c !== "MG017" && c !== "MG018")).toEqual(
      Array.from({ length: codes.length - 2 }, (_, i) => `MG${String(i + 1).padStart(3, "0")}`),
    );
    expect(MANAGE_ERROR_CODES.tenant_deactivated).toBe("MG018");
    expect(MANAGE_ERROR_CODES.reauth_required).toBe("MG017");
    expect(MANAGE_ERROR_CODES.last_owner).toBe("MG007");
    expect(MANAGE_ERROR_CODES.timezone_blocked).toBe("MG008");
    expect(MANAGE_ERROR_CODES.too_many_public_dishes).toBe("MG009");
  });
  it("the SQLSTATEs are distinct", () => {
    const states = Object.values(MANAGE_ERROR_CODES);
    expect(new Set(states).size).toBe(states.length);
  });
  it("IV010 is the new accept_invite code", () => {
    expect(INVITE_ERROR_CODES.member_turned_off).toBe("IV010");
    expect(sql).toContain("when 'member_turned_off' then 'IV010'");
  });
});

describe("staff roles (parity with private.is_staff_role and friends)", () => {
  it("is_staff_role lists exactly INVITE_ROLES", () => {
    const body = latest("is_staff_role");
    const roles = [...body.matchAll(/'([a-z]+)'/g)].map((m) => m[1]);
    expect(roles).toEqual([...INVITE_ROLES]);
  });
  it("TENANT_ROLES is the enum: every migration that adds a value, and INVITE_ROLES", () => {
    const added = [...sql.matchAll(/alter type public\.tenant_role add value '([a-z]+)'/g)].map(
      (m) => m[1],
    );
    expect(added).toContain("kitchen");
    expect([...TENANT_ROLES].sort()).toEqual([...INVITE_ROLES].sort());
  });
  it("kitchen is a staff role that needs kds and that a manager manages", () => {
    expect(INVITE_ROLES).toContain("kitchen");
    expect(ROLE_PLAN_FEATURE.kitchen).toBe("kds");
    expect(MANAGER_MANAGED_ROLES).toContain("kitchen");
  });
  it("STAFF_INVITE_ROLES is INVITE_ROLES without owner", () => {
    expect([...STAFF_INVITE_ROLES]).toEqual(INVITE_ROLES.filter((r) => r !== "owner"));
  });
  it("role_plan_feature matches ROLE_PLAN_FEATURE", () => {
    const body = latest("role_plan_feature");
    const pairs = [...body.matchAll(/when '([a-z]+)' then '([a-z_]+)'/g)].map((m) => [m[1], m[2]]);
    expect(Object.fromEntries(pairs)).toEqual(ROLE_PLAN_FEATURE);
  });
  it("invitable_roles lists STAFF_INVITE_ROLES in display order", () => {
    const roles = [...latest("invitable_roles").matchAll(/'([a-z]+)'/g)].map((m) => m[1]);
    expect(roles).toEqual([...STAFF_INVITE_ROLES]);
  });
  it("a manager manages MANAGER_MANAGED_ROLES", () => {
    const body = latest("staff_can_manage");
    expect(body).toContain(
      `when 'manager' then p_target in (${MANAGER_MANAGED_ROLES.map((r) => `'${r}'`).join(", ")})`,
    );
  });
  it("the per-tenant send cap matches", () => {
    expect(latest("staff_send_cap")).toContain(`>= ${INVITE_MAX_SENDS_PER_TENANT_HOUR} then`);
  });
  it("the touch window matches", () => {
    expect(sql).toContain(`interval '${MEMBER_SEEN_MIN_AGE_MINUTES} minutes'`);
  });
});

describe("staff inputs", () => {
  it("an invite: email trimmed and lower-cased, a staff role, never owner", () => {
    expect(inviteStaffInputSchema.parse({ email: "  Ana@Bistro.Test ", role: "host" })).toEqual({
      email: "ana@bistro.test",
      role: "host",
    });
    expect(
      inviteStaffInputSchema.safeParse({ email: "ana@bistro.test", role: "owner" }).success,
    ).toBe(false);
    expect(inviteStaffInputSchema.safeParse({ email: "nope", role: "host" }).success).toBe(false);
    expect(inviteStaffInputSchema.safeParse({ email: "a@b.test", role: "boss" }).success).toBe(
      false,
    );
  });
  it("ids are uuids", () => {
    expect(staffInviteIdInputSchema.safeParse({ invite_id: id }).success).toBe(true);
    expect(staffInviteIdInputSchema.safeParse({ invite_id: "x" }).success).toBe(false);
    expect(removeMemberInputSchema.safeParse({ member_id: id }).success).toBe(true);
    expect(removeMemberInputSchema.safeParse({}).success).toBe(false);
  });
  it("a role change never targets owner", () => {
    expect(setMemberRoleInputSchema.safeParse({ member_id: id, role: "waiter" }).success).toBe(
      true,
    );
    expect(setMemberRoleInputSchema.safeParse({ member_id: id, role: "owner" }).success).toBe(
      false,
    );
  });
  it("turn on or off needs a boolean", () => {
    expect(setMemberActiveInputSchema.safeParse({ member_id: id, active: false }).success).toBe(
      true,
    );
    expect(setMemberActiveInputSchema.safeParse({ member_id: id, active: "no" }).success).toBe(
      false,
    );
  });
  it("a name is 1 to 60 characters, trimmed, with no control or bidi characters", () => {
    expect(memberNameSchema.parse("  Ana Pop ")).toBe("Ana Pop");
    expect(memberNameSchema.safeParse("   ").success).toBe(false);
    expect(memberNameSchema.safeParse("x".repeat(60)).success).toBe(true);
    expect(memberNameSchema.safeParse("x".repeat(61)).success).toBe(false);
    expect(memberNameSchema.safeParse("a\u202eb").success).toBe(false);
    expect(memberNameSchema.safeParse("a\tb").success).toBe(false);
    expect(setMemberNameInputSchema.safeParse({ member_id: id, name: "Ana" }).success).toBe(true);
  });
});

describe("staff results", () => {
  it("a list row, with a null last_seen_at", () => {
    const row = {
      member_id: id,
      user_id: id,
      display_name: "Ana",
      email: "ana@bistro.test",
      role: "waiter",
      active: true,
      last_seen_at: null,
      joined_at: ts,
      is_self: false,
    };
    expect(staffMemberRowSchema.safeParse(row).success).toBe(true);
    expect(staffMemberRowSchema.safeParse({ ...row, role: "root" }).success).toBe(false);
    expect(staffMemberRowSchema.safeParse({ ...row, last_seen_at: ts }).success).toBe(true);
  });
  it("an invite row and its state", () => {
    const row = {
      invite_id: id,
      email: "a@b.test",
      role: "host",
      state: "open_sent",
      created_at: ts,
      sent_at: ts,
      expires_at: ts,
    };
    expect(staffInviteRowSchema.safeParse(row).success).toBe(true);
    expect(staffInviteRowSchema.safeParse({ ...row, state: "accepted" }).success).toBe(false);
    expect(staffInviteRowSchema.safeParse({ ...row, state: "expired" }).success).toBe(true);
  });
  it("what the server needs to send the email", () => {
    const row = {
      invite_id: id,
      email: "a@b.test",
      role: "waiter",
      tenant_slug: "bistro",
      tenant_name: "Bistro",
      sent_at: ts,
      expires_at: ts,
    };
    expect(staffInviteSendResultSchema.safeParse(row).success).toBe(true);
    expect(staffInviteSendResultSchema.safeParse({ ...row, sent_at: null }).success).toBe(false);
  });
  it("the summary: a null max_staff is unlimited", () => {
    const row = {
      plan_code: "full",
      is_demo: false,
      max_staff: null,
      active_members: 4,
      open_invites: 1,
      invitable_roles: ["manager", "host", "waiter"],
    };
    expect(staffSummarySchema.safeParse(row).success).toBe(true);
    expect(staffSummarySchema.safeParse({ ...row, max_staff: 3, plan_code: "menu" }).success).toBe(
      true,
    );
    expect(staffSummarySchema.safeParse({ ...row, invitable_roles: ["owner"] }).success).toBe(
      false,
    );
  });
});
