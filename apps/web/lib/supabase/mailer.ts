import "server-only";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@repo/shared";
import { supabaseEnv } from "./env";

/**
 * Supabase client for sending auth emails (reset now; sign-in links in 010b), spec 010 AC 5 and 9a.
 *
 * It has no cookie storage and keeps nothing: `persistSession: false` uses an in-memory store that dies
 * with the request, and `flowType: 'implicit'` means Auth does not wait for a PKCE code verifier. The
 * `@supabase/ssr` client would store that verifier in the caller's cookies, and the emailed link would
 * then work only in the browser that asked for it. Here the link carries a token hash instead, which
 * `/auth/confirm` verifies in whichever browser opens it.
 *
 * Anon key only. Never use it to read or write data, and never share an instance between requests.
 */
export function createMailerClient() {
  const { url, anonKey } = supabaseEnv();
  return createClient<Database>(url, anonKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
      flowType: "implicit",
    },
  });
}
