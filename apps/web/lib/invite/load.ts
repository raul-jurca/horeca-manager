import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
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
 * The signed-in user and whether they still need to choose a password (`my_has_password()`: a hash is not enough,
 * because Auth stores a random temporary one when an invite link is verified; an invited user counts only
 * once `raw_user_meta_data.password_set` was written with the password (`PASSWORD_SET` in
 * lib/account/core.ts). A new invitee has none; an existing user with a password is never asked to replace it.
 * The server decides this, never the browser. A failed check throws: callers must not guess "has a password".
 */
export async function currentInvitee(
  supabase: SupabaseClient<Database>,
): Promise<{ userId: string; email: string; needsPassword: boolean } | null> {
  const { data } = await supabase.auth.getUser();
  if (!data.user) return null;
  const has = await supabase.rpc("my_has_password");
  if (has.error || typeof has.data !== "boolean") throw new Error("Could not check the password");
  return { userId: data.user.id, email: data.user.email ?? "", needsPassword: !has.data };
}
