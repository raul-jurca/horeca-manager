/**
 * Why an account action failed (spec 010). Codes, not sentences: `lib/copy/account.ts` maps them.
 * - `wrong_password`: the current password is wrong (shown like a wrong login).
 * - `too_many_attempts`: `verify_my_password` saw 5 wrong passwords in 15 minutes (PW001).
 * - `demo_account_locked`: the account belongs only to the demo restaurant (AC 7).
 * - `weak_password`: Auth refused the new password (length or a rule of the project).
 * - `link_expired`: the reset page has no recovery session.
 */
export type AccountError =
  | "invalid_input"
  | "wrong_password"
  | "too_many_attempts"
  | "demo_account_locked"
  | "weak_password"
  | "signed_out"
  | "forbidden"
  | "reauth_required"
  | "link_expired"
  | "unavailable";

/**
 * `detail` is set only for `invalid_input` from the password forms: the first message of our own Zod schema
 * ("The passwords do not match"), which is safe to show.
 */
export type AccountResult<T = undefined> =
  { ok: true; data: T } | { ok: false; error: AccountError; detail?: string };

/** Where a user can go after setting a new password (several restaurants: a chooser). */
export type ResetDestination =
  { kind: "admin"; href: string } | { kind: "tenants"; tenants: { name: string; href: string }[] };
