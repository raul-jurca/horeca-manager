import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { ZodError } from "zod";
import {
  ACCOUNT_ERROR_CODES,
  changePasswordInputSchema,
  setPasswordInputSchema,
  updateThemeInputSchema,
  type Database,
  type Theme,
} from "@repo/shared";
import type { AccountError, AccountResult } from "./types";

/**
 * Account operations shared by the restaurant account page and the admin one (spec 010 AC 3, 4, 6). Each
 * action file resolves who is calling (`requireMember` / `requireAdminResult`) and whether the account is
 * locked (a demo account), then calls these. They take the cookie-bound client of the request, never a
 * service client: RLS and `auth.uid()` decide whose row and password it is.
 */
export type Actor = {
  supabase: SupabaseClient<Database>;
  userId: string;
  /** Demo account (spec 010 AC 7). Computed by the caller BEFORE anything else is attempted. */
  locked: boolean;
};

/**
 * Written in the SAME `updateUser` call as every password the user chooses (reset, invite, change). Auth stores
 * a random temporary hash when an invite link is verified, so "has a password" cannot be read from the hash
 * alone: `my_has_password()` also wants `raw_user_meta_data.password_set = 'true'` for invited users.
 * The user can write their own metadata; that only concerns their own account, whose email is already proven.
 */
const PASSWORD_SET = { password_set: true } as const;

type AuthErrorLike = { status?: number; code?: string } | null;

/** `invalid_input` with the first message of our own schema (never the submitted values). */
function invalid(error: ZodError): AccountResult<never> {
  return { ok: false, error: "invalid_input", detail: error.issues[0]?.message };
}

/** `updateUser` failure -> code. Auth never says more than this to the browser. */
export function passwordUpdateError(error: AuthErrorLike): AccountError {
  switch (error?.code) {
    // same_password is merged on purpose: the message already says to pick one not used before.
    case "weak_password":
    case "same_password":
      return "weak_password";
    case "current_password_mismatch":
    case "current_password_required":
      return "wrong_password";
    case "reauthentication_needed":
    case "reauthentication_not_valid":
      return "reauth_required";
    case "session_not_found":
    case "user_not_found":
    case "not_authenticated":
      return "signed_out";
  }
  const status = error?.status ?? 500;
  if (status === 422) return "weak_password";
  if (status === 401 || status === 403) return "signed_out";
  return "unavailable";
}

/**
 * Change the signed-in user's password (AC 3). Order matters:
 * 1. a demo account is refused first, before the password is checked and before Auth is called (Auth would
 *    turn the database trigger's refusal into a generic 500);
 * 2. `verify_my_password` checks the current password without a second session. A wrong one is `false`
 *    (and counted); PW001 means the limit of 5 in 15 minutes is reached;
 * 3. `updateUser` sets the new password and passes `current_password`, which Auth requires from a normal
 *    session when `require_current_password` is on (recovery and sign-in-link sessions are exempt);
 * 4. `signOut({ scope: 'others' })` ends every other session of the user and keeps this one.
 */
export async function changePassword(actor: Actor, raw: unknown): Promise<AccountResult> {
  if (actor.locked) return { ok: false, error: "demo_account_locked" };
  const parsed = changePasswordInputSchema.safeParse(raw);
  if (!parsed.success) return invalid(parsed.error);
  const { current_password, new_password } = parsed.data;

  const check = await actor.supabase.rpc("verify_my_password", { p: current_password });
  if (check.error) {
    if (check.error.code === ACCOUNT_ERROR_CODES.too_many_attempts) {
      return { ok: false, error: "too_many_attempts" };
    }
    if (check.error.code === ACCOUNT_ERROR_CODES.forbidden)
      return { ok: false, error: "signed_out" };
    return { ok: false, error: "unavailable" };
  }
  if (check.data !== true) return { ok: false, error: "wrong_password" };

  const update = await actor.supabase.auth.updateUser({
    password: new_password,
    current_password,
    data: PASSWORD_SET,
  });
  if (update.error) return { ok: false, error: passwordUpdateError(update.error) };

  const others = await actor.supabase.auth.signOut({ scope: "others" });
  // The password is changed either way. A failure here is logged, not shown as a failed change.
  if (others.error) console.error("signOut(others) failed", others.error.status);
  return { ok: true, data: undefined };
}

/**
 * Set a new password from the recovery session (AC 6): the same rules, typed twice, no current password
 * (the emailed link was the proof). The caller has checked that the session came from a recovery link.
 */
export async function setNewPassword(actor: Actor, raw: unknown): Promise<AccountResult> {
  if (actor.locked) return { ok: false, error: "demo_account_locked" };
  const parsed = setPasswordInputSchema.safeParse(raw);
  if (!parsed.success) return invalid(parsed.error);
  const update = await actor.supabase.auth.updateUser({
    password: parsed.data.new_password,
    data: PASSWORD_SET,
  });
  if (update.error) return { ok: false, error: passwordUpdateError(update.error) };
  // A reset also ends every other session: whoever knew the old password is out.
  const others = await actor.supabase.auth.signOut({ scope: "others" });
  if (others.error) console.error("signOut(others) failed", others.error.status);
  return { ok: true, data: undefined };
}

/**
 * Save the theme (AC 4). The row is always the caller's own; RLS enforces it too. A locked (demo) account
 * shares its row with every visitor, so nothing is written: the result says `persisted: false` and the UI
 * keeps the choice in the browser.
 */
export async function saveTheme(
  actor: Pick<Actor, "supabase" | "userId"> & { locked?: boolean },
  raw: unknown,
): Promise<AccountResult<{ theme: Theme; persisted: boolean }>> {
  const parsed = updateThemeInputSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, error: "invalid_input" };
  if (actor.locked) return { ok: true, data: { theme: parsed.data.theme, persisted: false } };
  const { error } = await actor.supabase
    .from("user_settings")
    .upsert({ user_id: actor.userId, theme: parsed.data.theme }, { onConflict: "user_id" });
  if (error) return { ok: false, error: "unavailable" };
  return { ok: true, data: { theme: parsed.data.theme, persisted: true } };
}
