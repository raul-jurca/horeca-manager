import { describe, expect, it } from "vitest";
import { mapStaffRpcError } from "./staff-errors";

const e = (code: string, details = "") => mapStaffRpcError({ code, details });

describe("mapStaffRpcError", () => {
  it.each([
    ["42501", "role_rule", "role_rule"],
    ["42501", "self", "self"],
    ["42501", "owner_invite", "owner_invite"],
    ["42501", "owner_role", "owner_role"],
    ["42501", "", "forbidden"],
    ["42501", "something_new", "forbidden"],
    ["22023", "already_member", "already_member"],
    ["22023", "email", "invalid_input"],
    ["22023", "", "invalid_input"],
    ["PL001", "manager", "role_not_in_plan"],
    ["PL002", "max_staff", "max_staff"],
    ["MG007", "", "last_owner"],
    ["MG010", "", "not_found"],
    ["MG011", "", "invite_exists"],
    ["MG012", "", "invite_not_open"],
    ["MG013", "", "invite_rate_limited"],
    ["MG013", "tenant", "invite_rate_limited_tenant"],
    ["MG013", "other", "invite_rate_limited"],
    ["MG014", "members", "demo_locked_members"],
    ["MG014", "invites", "demo_locked_invites"],
    ["MG014", "demo_account", "demo_locked_account"],
    ["MG014", "", "demo_locked_members"],
    ["XX000", "", "unavailable"],
    ["MG099", "", "unavailable"],
  ])("%s (%s) -> %s", (code, details, expected) => {
    expect(e(code, details)).toBe(expected);
  });

  it("is unavailable for no error code at all, and tolerates null details", () => {
    expect(mapStaffRpcError({})).toBe("unavailable");
    expect(mapStaffRpcError(null)).toBe("unavailable");
    expect(mapStaffRpcError({ code: "42501", details: null })).toBe("forbidden");
  });

  it("MG017 (no live manage session) -> reauth_required", () => {
    expect(e("MG017", "reauth")).toBe("reauth_required");
  });
});
