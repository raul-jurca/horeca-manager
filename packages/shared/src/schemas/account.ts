import { z } from "zod";
import { DISPLAY_NAME_MAX, PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH, THEMES } from "../constants";
import type { Database } from "../db.types";
import { tenantRoleSchema, tenantSlugSchema } from "./tenant";

type Settings = Database["public"]["Tables"]["user_settings"];

/**
 * Display name a member sets for themselves (the table allows 60), 1 to 40 characters after trimming (`update_my_display_name`). The schema trims, so the
 * parsed value is what the function stores.
 */
export const accountDisplayNameSchema = z
  .string()
  .trim()
  .min(1, "Name is required")
  .max(DISPLAY_NAME_MAX, `Name must be at most ${DISPLAY_NAME_MAX} characters`)
  .refine(
    (v) => !/[\p{Cc}\u200e\u200f\u202a-\u202e\u2066-\u2069]/u.test(v),
    "Name contains characters that are not allowed",
  );

/**
 * Input of the display name action. `tenant` is the slug of the page (the server resolves it and the
 * function checks membership); it is never a tenant id.
 */
export const updateDisplayNameInputSchema = z.object({
  tenant: tenantSlugSchema,
  name: accountDisplayNameSchema,
});
export type UpdateDisplayNameInput = z.infer<typeof updateDisplayNameInputSchema>;

/** `user_settings.theme`. */
export const themeSchema = z.enum(THEMES);

/** Input of the theme action; the row is always the caller's own. */
export const updateThemeInputSchema = z.object({ theme: themeSchema });
export type UpdateThemeInput = z.infer<typeof updateThemeInputSchema>;

/** A row of `user_settings` (checked against the generated type). */
export const userSettingsSchema = z.object({
  user_id: z.guid(),
  theme: themeSchema,
  created_at: z.string(),
  updated_at: z.string(),
}) satisfies z.ZodType<Settings["Row"], unknown>;
export type UserSettings = z.infer<typeof userSettingsSchema>;

/** A new password: at least 10 characters (spec 010 AC 3), at most bcrypt's 72. */
export const newPasswordSchema = z
  .string()
  .min(PASSWORD_MIN_LENGTH, `Use at least ${PASSWORD_MIN_LENGTH} characters`)
  .max(PASSWORD_MAX_LENGTH, `Use at most ${PASSWORD_MAX_LENGTH} characters`);

/**
 * Password change on the account page: the current password, the new one twice. The new one must differ
 * from the current one. The current password is checked by `verify_my_password`, not here.
 */
export const changePasswordInputSchema = z
  .object({
    current_password: z.string().min(1, "Enter your current password").max(1024),
    new_password: newPasswordSchema,
    confirm_password: z.string(),
  })
  .refine((v) => v.new_password === v.confirm_password, {
    path: ["confirm_password"],
    message: "The passwords do not match",
  })
  .refine((v) => v.new_password !== v.current_password, {
    path: ["new_password"],
    message: "Choose a password different from the current one",
  });
export type ChangePasswordInput = z.infer<typeof changePasswordInputSchema>;

/** Setting a password with no current one: the reset page and the invite page (same rules, typed twice). */
export const setPasswordInputSchema = z
  .object({ new_password: newPasswordSchema, confirm_password: z.string() })
  .refine((v) => v.new_password === v.confirm_password, {
    path: ["confirm_password"],
    message: "The passwords do not match",
  });
export type SetPasswordInput = z.infer<typeof setPasswordInputSchema>;

/**
 * Forgot password. The answer never says whether the account exists. `tenant` is optional: the tenant login
 * page sends its slug, `/admin/login` sends none.
 */
export const forgotPasswordInputSchema = z.object({
  email: z.email().max(320),
  tenant: tenantSlugSchema.optional(),
});
export type ForgotPasswordInput = z.infer<typeof forgotPasswordInputSchema>;

// ------------------------------------------------------------------ invites (spec 010 AC 9 and 10)

/**
 * Input of the accept action: the invite id from the URL and the display name the new owner typed (prefilled
 * with "Owner"). `accept_invite` re-checks both and the caller's verified email.
 */
export const acceptInviteInputSchema = z.object({
  invite_id: z.guid(),
  display_name: accountDisplayNameSchema,
});
export type AcceptInviteInput = z.infer<typeof acceptInviteInputSchema>;

/** What `accept_invite` returns: where the new member lands, and the role the invite gave (any tenant role). */
export const acceptInviteResultSchema = z.object({
  tenant_slug: tenantSlugSchema,
  tenant_name: z.string(),
  member_role: tenantRoleSchema,
}) satisfies z.ZodType<
  Omit<Database["public"]["Functions"]["accept_invite"]["Returns"][number], "member_role"> & {
    member_role: z.infer<typeof tenantRoleSchema>;
  }
>;
export type AcceptInviteResult = z.infer<typeof acceptInviteResultSchema>;

/** One row of `my_open_invites()`: an open, sent, unexpired invite for the caller's verified email. */
export const myOpenInviteSchema = z.object({
  id: z.guid(),
  tenant_name: z.string(),
  tenant_slug: tenantSlugSchema,
  expires_at: z.iso.datetime({ offset: true }),
}) satisfies z.ZodType<Database["public"]["Functions"]["my_open_invites"]["Returns"][number]>;
export type MyOpenInvite = z.infer<typeof myOpenInviteSchema>;
