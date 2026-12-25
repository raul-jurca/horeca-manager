import { z } from "zod";
import { tenantSlugSchema } from "./tenant";

/**
 * `/manage` access (spec 006 AC 2-4). The re-auth form posts the tenant SLUG of the page (re-resolved on
 * the server, never an id), the password and an optional `next` (sanitised on the server). The email is
 * the signed-in user's, never a field.
 */
export const manageUnlockSchema = z.object({
  tenant: tenantSlugSchema,
  password: z.string().min(1).max(200),
  next: z.string().max(512).optional(),
});
export type ManageUnlockInput = z.infer<typeof manageUnlockSchema>;

/** "Close now" form: only the slug (used for the redirect; closing needs no other input). */
export const manageCloseSchema = z.object({ tenant: tenantSlugSchema });
export type ManageCloseInput = z.infer<typeof manageCloseSchema>;

/**
 * Why a `/manage` guard or the re-auth refused. Codes, not sentences.
 * - `signed_out`: no session. `forbidden`: not an active owner or manager of this tenant.
 * `access_off`: the member's own access to this restaurant is turned off (shown as "Your access to <restaurant> is off").
 * - `not_in_plan`: the page's plan feature is missing. `reauth_required`: no valid manage token.
 * - `wrong_password`, `too_many_attempts` (PW001): re-auth only. `invalid_input`, `unavailable`.
 */
export const MANAGE_ACCESS_ERRORS = [
  "invalid_input",
  "signed_out",
  "forbidden",
  "access_off",
  "not_in_plan",
  "reauth_required",
  "wrong_password",
  "too_many_attempts",
  "unavailable",
] as const;
export type ManageAccessError = (typeof MANAGE_ACCESS_ERRORS)[number];
