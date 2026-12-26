import { createClient } from "@/lib/supabase/client";
import type { SessionState } from "./replay";

/**
 * Is the same user still signed in? Asked once before a replay (spec 007 AC 35): an expired session pauses the replay
 * with "Sign in again to send N changes" instead of letting a Server Action redirect the page to the sign-in form. A
 * rejected token, or another user's, is `signed_out`; no network or a server error is `offline` (try again later).
 */
export async function checkBrowserSession(userId: string): Promise<SessionState> {
  try {
    const { data, error } = await createClient().auth.getUser();
    if (data.user) return data.user.id === userId ? "ok" : "signed_out";
    if (!error) return "signed_out";
    const rejected =
      error.status === 401 || error.status === 403 || error.name === "AuthSessionMissingError";
    return rejected ? "signed_out" : "offline";
  } catch {
    return "offline";
  }
}
