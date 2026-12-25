import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ACCOUNT_ERROR_CODES, THEMES } from "./constants";
import {
  acceptInviteInputSchema,
  acceptInviteResultSchema,
  myOpenInviteSchema,
  changePasswordInputSchema,
  accountDisplayNameSchema,
  forgotPasswordInputSchema,
  setPasswordInputSchema,
  themeSchema,
  updateDisplayNameInputSchema,
  userSettingsSchema,
} from "./schemas";

const sql = readFileSync(
  new URL("../../../supabase/migrations/20261231000000_accounts.sql", import.meta.url),
  "utf8",
);

describe("account error codes (parity with private.account_raise)", () => {
  it("each code and SQLSTATE appears in the migration", () => {
    for (const [message, state] of Object.entries(ACCOUNT_ERROR_CODES))
      expect(sql).toContain(`when '${message}' then '${state}'`);
  });
  it("the SQLSTATEs are all distinct", () => {
    const states = Object.values(ACCOUNT_ERROR_CODES);
    expect(new Set(states).size).toBe(states.length);
  });
});

describe("themes", () => {
  it("match the check constraint", () => {
    expect(sql).toContain(`check (theme in (${THEMES.map((t) => `'${t}'`).join(", ")}))`);
  });
  it("accept the three values and nothing else", () => {
    for (const t of THEMES) expect(themeSchema.safeParse(t).success).toBe(true);
    expect(themeSchema.safeParse("neon").success).toBe(false);
  });
});

describe("display name", () => {
  it("is trimmed and 1 to 40 characters", () => {
    expect(accountDisplayNameSchema.parse("  Anna  ")).toBe("Anna");
    expect(accountDisplayNameSchema.safeParse("   ").success).toBe(false);
    expect(accountDisplayNameSchema.safeParse("").success).toBe(false);
    expect(accountDisplayNameSchema.safeParse("x".repeat(40)).success).toBe(true);
    expect(accountDisplayNameSchema.safeParse("x".repeat(41)).success).toBe(false);
    expect(accountDisplayNameSchema.safeParse("Ann\u202ea").success).toBe(false);
    expect(accountDisplayNameSchema.safeParse("Ann\na").success).toBe(false);
  });
  it("the action input takes a tenant slug", () => {
    expect(updateDisplayNameInputSchema.safeParse({ tenant: "bistro", name: "Anna" }).success).toBe(
      true,
    );
    expect(
      updateDisplayNameInputSchema.safeParse({ tenant: "Not A Slug", name: "Anna" }).success,
    ).toBe(false);
  });
});

describe("password change", () => {
  const ok = {
    current_password: "old-password",
    new_password: "a-new-password",
    confirm_password: "a-new-password",
  };
  it("accepts a valid change", () => {
    expect(changePasswordInputSchema.safeParse(ok).success).toBe(true);
  });
  it("needs 10 characters", () => {
    const short = "123456789";
    expect(
      changePasswordInputSchema.safeParse({
        ...ok,
        new_password: short,
        confirm_password: short,
      }).success,
    ).toBe(false);
    const ten = "1234567890";
    expect(
      changePasswordInputSchema.safeParse({ ...ok, new_password: ten, confirm_password: ten })
        .success,
    ).toBe(true);
  });
  it("stops at bcrypt's 72 characters", () => {
    const long = "x".repeat(73);
    expect(
      setPasswordInputSchema.safeParse({ new_password: long, confirm_password: long }).success,
    ).toBe(false);
  });
  it("must be typed twice the same", () => {
    const r = changePasswordInputSchema.safeParse({ ...ok, confirm_password: "different-one" });
    expect(r.success).toBe(false);
    if (!r.success) expect(r.error.issues[0]?.path).toEqual(["confirm_password"]);
  });
  it("must differ from the current password", () => {
    const same = "same-password-1";
    const r = changePasswordInputSchema.safeParse({
      current_password: same,
      new_password: same,
      confirm_password: same,
    });
    expect(r.success).toBe(false);
    if (!r.success) expect(r.error.issues[0]?.path).toEqual(["new_password"]);
  });
  it("needs the current password", () => {
    expect(changePasswordInputSchema.safeParse({ ...ok, current_password: "" }).success).toBe(
      false,
    );
  });
});

describe("set password and forgot password", () => {
  it("set password has the same rules without a current password", () => {
    expect(
      setPasswordInputSchema.safeParse({
        new_password: "long-enough-1",
        confirm_password: "long-enough-1",
      }).success,
    ).toBe(true);
    expect(
      setPasswordInputSchema.safeParse({ new_password: "long-enough-1", confirm_password: "nope" })
        .success,
    ).toBe(false);
  });
  it("forgot password takes an email and an optional tenant slug", () => {
    expect(forgotPasswordInputSchema.safeParse({ email: "a@b.co" }).success).toBe(true);
    expect(forgotPasswordInputSchema.safeParse({ email: "a@b.co", tenant: "bistro" }).success).toBe(
      true,
    );
    expect(forgotPasswordInputSchema.safeParse({ email: "nope" }).success).toBe(false);
  });
});

describe("user settings row", () => {
  it("parses a row", () => {
    const ts = "2026-12-25T10:00:00.123456+00:00";
    expect(
      userSettingsSchema.safeParse({
        user_id: "11111111-0000-0000-0000-000000000001",
        theme: "dark",
        created_at: ts,
        updated_at: ts,
      }).success,
    ).toBe(true);
  });
});

describe("accepting an invite", () => {
  const id = "11111111-0000-0000-0000-000000000001";
  it("takes the invite id and a 1 to 40 character display name, trimmed", () => {
    expect(acceptInviteInputSchema.parse({ invite_id: id, display_name: "  Owner " })).toEqual({
      invite_id: id,
      display_name: "Owner",
    });
    expect(acceptInviteInputSchema.safeParse({ invite_id: id, display_name: " " }).success).toBe(
      false,
    );
    expect(
      acceptInviteInputSchema.safeParse({ invite_id: id, display_name: "x".repeat(41) }).success,
    ).toBe(false);
    expect(
      acceptInviteInputSchema.safeParse({ invite_id: id, display_name: "No\u202ea" }).success,
    ).toBe(false);
    expect(
      acceptInviteInputSchema.safeParse({ invite_id: "nope", display_name: "A" }).success,
    ).toBe(false);
  });
  it("the result is the restaurant and the role the invite gave (any tenant role)", () => {
    const ok = { tenant_slug: "casa-noua", tenant_name: "Casa Noua", member_role: "owner" };
    for (const role of ["owner", "manager", "host", "waiter"]) {
      expect(acceptInviteResultSchema.safeParse({ ...ok, member_role: role }).success, role).toBe(
        true,
      );
    }
    expect(acceptInviteResultSchema.safeParse({ ...ok, member_role: "admin" }).success).toBe(false);
  });
  it("an open invite row", () => {
    const row = {
      id,
      tenant_name: "Casa Noua",
      tenant_slug: "casa-noua",
      expires_at: "2027-01-06T10:00:00.123456+00:00",
    };
    expect(myOpenInviteSchema.safeParse(row).success).toBe(true);
    expect(myOpenInviteSchema.safeParse({ ...row, expires_at: "soon" }).success).toBe(false);
  });
});
