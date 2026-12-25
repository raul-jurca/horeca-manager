import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * The id of the caller's Supabase Auth session (`session_id` claim of the access token). The manage token is
 * bound to it, so signing out or in again (a new session) invalidates the token. `getClaims()` checks the JWT
 * locally; callers have already confirmed the user with `getUser()` where that matters. Null when there is
 * no session or the claim is missing (callers then treat the token as invalid).
 */
export async function currentSessionId(
  supabase: Pick<SupabaseClient, "auth">,
): Promise<string | null> {
  const { data } = await supabase.auth.getClaims();
  const sid = data?.claims?.session_id;
  return typeof sid === "string" && sid ? sid : null;
}
