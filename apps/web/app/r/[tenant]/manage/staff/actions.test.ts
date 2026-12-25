import { describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  inviteStaff: vi.fn(async () => "a"),
  resendStaffInvite: vi.fn(async () => "b"),
  revokeStaffInvite: vi.fn(async () => "c"),
  setMemberRole: vi.fn(async () => "d"),
  setMemberActive: vi.fn(async () => "e"),
  removeMember: vi.fn(async () => "f"),
  setMemberName: vi.fn(async () => "g"),
}));
vi.mock("@/lib/manage/staff", () => m);

import * as actions from "./actions";

describe("staff Server Actions delegate to lib/manage/staff with the slug and the input", () => {
  it.each([
    ["inviteStaffAction", "inviteStaff"],
    ["resendStaffInviteAction", "resendStaffInvite"],
    ["revokeStaffInviteAction", "revokeStaffInvite"],
    ["setMemberRoleAction", "setMemberRole"],
    ["setMemberActiveAction", "setMemberActive"],
    ["removeMemberAction", "removeMember"],
    ["setMemberNameAction", "setMemberName"],
  ] as const)("%s -> %s", async (action, fn) => {
    const input = { x: 1 };
    await (actions[action] as (s: string, i: unknown) => Promise<unknown>)("bistro", input);
    expect(m[fn]).toHaveBeenCalledWith("bistro", input);
  });
});
