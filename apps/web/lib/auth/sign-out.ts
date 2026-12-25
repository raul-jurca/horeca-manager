import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Sign this browser out of Supabase Auth, ending its manage sessions first (ADR 0016). The order matters: the
 * database call needs the JWT, which is gone after `signOut`. `manage_close_my_sessions` never raises and is best
 * effort here: the gate also requires the Auth session behind the JWT, so a sign-out ends the manage session even
 * when the call fails. Pass `all` to end every session of the user (a "sign out everywhere"; no such screen yet).
 */
export async function signOutEndingManageSessions(
  supabase: Pick<SupabaseClient, "auth" | "rpc">,
  opts: { all?: boolean } = {},
): Promise<void> {
  try {
    await supabase.rpc("manage_close_my_sessions", { p_all: opts.all === true });
  } catch {
    // best effort
  }
  await supabase.auth.signOut({ scope: opts.all ? "global" : "local" });
}
