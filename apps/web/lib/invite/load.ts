import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { isRecentOtpSession } from "@/lib/auth/recovery-session";
import { myOpenInviteSchema, type Database, type MyOpenInvite } from "@repo/shared";

/**
 * The caller's own open, sent, unexpired invites (`my_open_invites()`): the invitee has no table grant, and
 * the function matches the caller's VERIFIED email. Runs as the user (RLS client), never the service role.
 * Null when the read failed, so a caller never shows "no invites" for "could not tell".
 */
export async function loadMyOpenInvites(
  supabase: SupabaseClient<Database>,
): Promise<MyOpenInvite[] | null> {
  const { data, error } = await supabase.rpc("my_open_invites");
  if (error || !data) return null;
  const rows = myOpenInviteSchema.array().safeParse(data);
  return rows.success ? rows.data : null;
}

/**
 * The signed-in user and whether this is a NEW invitee: someone who came through the invite email and has
 * not chosen a password yet. Auth has no "has a password" flag, so it is `invited_at` (set by
 * `inviteUserByEmail`) together with a fresh one-time-link session (`amr` otp, under an hour); a password
 * sign-in or an older session never qualifies. The server decides this, never the browser.
 *
 * Known limit: `invited_at` is never cleared, so an invited user who signs in again by a one-time link within
 * the hour is asked for a password once more. That is the same power a recovery link already gives.
 */
export async function currentInvitee(
  supabase: SupabaseClient<Database>,
): Promise<{ userId: string; email: string; newInvitee: boolean } | null> {
  const { data } = await supabase.auth.getUser();
  if (!data.user) return null;
  const claims = await supabase.auth.getClaims();
  const fresh = isRecentOtpSession(claims.data?.claims.amr, Math.floor(Date.now() / 1000));
  return {
    userId: data.user.id,
    email: data.user.email ?? "",
    newInvitee: fresh && Boolean(data.user.invited_at),
  };
}
