"use server";

import * as staff from "@/lib/manage/staff";

/**
 * Server Actions of `/manage/staff` (spec 006 AC 22-27). Thin on purpose: the logic is in `lib/manage/staff.ts`.
 * Each takes the route slug (re-resolved to the tenant id on the server) and one input object, and returns
 * `{ ok: true, data } | { ok: false, error }` (error keys: `lib/manage/staff-errors.ts`). Nothing here trusts a
 * tenant id from the client, and every call starts with `requireManage`.
 *
 * - `inviteStaffAction(slug, { email, role })` -> `StaffInviteSendResult` (`email_failed` has `invite_id`)
 * - `resendStaffInviteAction(slug, { invite_id })` -> `StaffInviteSendResult`
 * - `revokeStaffInviteAction(slug, { invite_id })`
 * - `setMemberRoleAction(slug, { member_id, role })` -> `TenantMember`
 * - `setMemberActiveAction(slug, { member_id, active })` -> `TenantMember`
 * - `removeMemberAction(slug, { member_id })`
 * - `setMemberNameAction(slug, { member_id, name })` -> `TenantMember`
 */
export async function inviteStaffAction(slug: string, input: unknown) {
  return staff.inviteStaff(slug, input);
}
export async function resendStaffInviteAction(slug: string, input: unknown) {
  return staff.resendStaffInvite(slug, input);
}
export async function revokeStaffInviteAction(slug: string, input: unknown) {
  return staff.revokeStaffInvite(slug, input);
}
export async function setMemberRoleAction(slug: string, input: unknown) {
  return staff.setMemberRole(slug, input);
}
export async function setMemberActiveAction(slug: string, input: unknown) {
  return staff.setMemberActive(slug, input);
}
export async function removeMemberAction(slug: string, input: unknown) {
  return staff.removeMember(slug, input);
}
export async function setMemberNameAction(slug: string, input: unknown) {
  return staff.setMemberName(slug, input);
}
