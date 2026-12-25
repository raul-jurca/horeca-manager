import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@repo/shared";
import { isRecentOtpSession } from "./recovery-session";

/**
 * Is the request's session a fresh one from an emailed link? The user is validated with Auth (`getUser`,
 * so a revoked session does not count), then the token's `amr` is read.
 */
export async function hasRecoverySession(
  supabase: SupabaseClient<Database>,
): Promise<{ userId: string } | null> {
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return null;
  const claims = await supabase.auth.getClaims();
  const fresh = isRecentOtpSession(claims.data?.claims.amr, Math.floor(Date.now() / 1000));
  return fresh ? { userId: auth.user.id } : null;
}
