import { z } from "zod";
import { INVITE_ROLES, STAFF_INVITE_ROLES } from "../constants";
import type { Database } from "../db.types";
import { planCodeSchema } from "../plans";
import { idSchema, timestampSchema } from "./common";
import { tenantMemberSchema, tenantRoleSchema, tenantSlugSchema } from "./tenant";

/**
 * Staff management (spec 006, part 006a): input and result schemas of the `manage_*` functions of migration
 * 20270105000000. The tenant id of every call comes from the route on the server, never from the client, so the
 * input schemas below carry no tenant id.
 */

type Functions = Database["public"]["Functions"];
/** Generated types of set-returning functions mark every column non-null, even where SQL returns null. */
type NullableRow<T> = { [K in keyof T]: T[K] | null };

/** Roles an `tenant_invites` row may hold (`private.is_staff_role`). */
export const inviteRoleSchema = z.enum(INVITE_ROLES);
/** Roles `manage_invite_staff` takes (everything but `owner`). */
export const staffInviteRoleSchema = z.enum(STAFF_INVITE_ROLES);

/** An email as the database stores it: trimmed and lower-cased. */
export const staffEmailSchema = z.string().trim().toLowerCase().pipe(z.email().max(320));

/**
 * A member's display name for `manage_set_member_name`: 1 to 60 after trimming, no control or bidirectional
 * override characters (the same rule as `private.valid_member_name`).
 */
export const memberNameSchema = z
  .string()
  .trim()
  .min(1, "Name is required")
  .max(60, "Name must be at most 60 characters")
  .refine(
    (v) => !/[\p{Cc}\u200e\u200f\u202a-\u202e\u2066-\u2069]/u.test(v),
    "Name has invalid characters",
  );

export const inviteStaffInputSchema = z.object({
  email: staffEmailSchema,
  role: staffInviteRoleSchema,
});
export type InviteStaffInput = z.infer<typeof inviteStaffInputSchema>;

/** Input of `manage_resend_invite` and `manage_revoke_invite`. */
export const staffInviteIdInputSchema = z.object({ invite_id: idSchema });
export type StaffInviteIdInput = z.infer<typeof staffInviteIdInputSchema>;

/** The new role of `manage_set_member_role`: never `owner`. */
export const setMemberRoleInputSchema = z.object({
  member_id: idSchema,
  role: staffInviteRoleSchema,
});
export type SetMemberRoleInput = z.infer<typeof setMemberRoleInputSchema>;

export const setMemberActiveInputSchema = z.object({ member_id: idSchema, active: z.boolean() });
export type SetMemberActiveInput = z.infer<typeof setMemberActiveInputSchema>;

/** Input of `manage_remove_member`. */
export const removeMemberInputSchema = z.object({ member_id: idSchema });
export type RemoveMemberInput = z.infer<typeof removeMemberInputSchema>;

export const setMemberNameInputSchema = z.object({ member_id: idSchema, name: memberNameSchema });
export type SetMemberNameInput = z.infer<typeof setMemberNameInputSchema>;

/** One row of `manage_list_staff(tenant)`. `is_self` marks the caller's own row. */
export const staffMemberRowSchema = z.object({
  member_id: idSchema,
  user_id: idSchema,
  display_name: z.string(),
  email: z.string(),
  role: tenantRoleSchema,
  active: z.boolean(),
  /** "Last active"; null until the member's first request after the column existed. */
  last_seen_at: timestampSchema.nullable(),
  joined_at: timestampSchema,
  is_self: z.boolean(),
}) satisfies z.ZodType<NullableRow<Functions["manage_list_staff"]["Returns"][number]>>;
export type StaffMemberRow = z.infer<typeof staffMemberRowSchema>;

export const STAFF_INVITE_STATES = ["open_unsent", "open_sent", "expired"] as const;
export const staffInviteStateSchema = z.enum(STAFF_INVITE_STATES);

/** One row of `manage_list_staff_invites(tenant)`: open invites only (not accepted, not revoked). */
export const staffInviteRowSchema = z.object({
  invite_id: idSchema,
  email: z.string(),
  role: inviteRoleSchema,
  /** `expired` is still open (it can be resent) but holds no seat. */
  state: staffInviteStateSchema,
  created_at: timestampSchema,
  sent_at: timestampSchema.nullable(),
  expires_at: timestampSchema.nullable(),
}) satisfies z.ZodType<NullableRow<Functions["manage_list_staff_invites"]["Returns"][number]>>;
export type StaffInviteRow = z.infer<typeof staffInviteRowSchema>;

/**
 * What `manage_invite_staff` and `manage_resend_invite` return: what the server needs to send the email (the
 * invite id for `/invite/<id>`, the address, the restaurant). `sent_at` and `expires_at` are set by the database.
 */
export const staffInviteSendResultSchema = z.object({
  invite_id: idSchema,
  email: z.string(),
  role: inviteRoleSchema,
  tenant_slug: tenantSlugSchema,
  tenant_name: z.string(),
  sent_at: timestampSchema,
  expires_at: timestampSchema,
}) satisfies z.ZodType<Functions["manage_invite_staff"]["Returns"][number]>;
export type StaffInviteSendResult = z.infer<typeof staffInviteSendResultSchema>;

/**
 * `manage_staff_summary(tenant)`: the plan, the `max_staff` limit (null = unlimited), the counts the limit is
 * checked against (active members and open, unexpired invites) and the roles the caller may invite on this plan
 * (empty on the demo tenant). Over the limit after a downgrade when `active_members + open_invites > max_staff`.
 */
export const staffSummarySchema = z.object({
  plan_code: planCodeSchema,
  is_demo: z.boolean(),
  max_staff: z.number().int().positive().nullable(),
  active_members: z.number().int().nonnegative(),
  open_invites: z.number().int().nonnegative(),
  invitable_roles: z.array(staffInviteRoleSchema),
}) satisfies z.ZodType<NullableRow<Functions["manage_staff_summary"]["Returns"][number]>>;
export type StaffSummary = z.infer<typeof staffSummarySchema>;

/** `manage_set_member_role`, `manage_set_member_active` and `manage_set_member_name` return the member's row. */
export const staffMemberResultSchema = tenantMemberSchema;
