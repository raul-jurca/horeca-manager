import { createClient as createSupabaseClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@repo/shared";

let client: SupabaseClient<Database> | undefined;

/**
 * Cookie-less anon client for the browser (spec 005 AC 5a): the live page and the entrance screen call the public
 * queue functions straight from here, without a Next route. It never carries a session (not even a signed-in
 * staff member's), so a poll is the same call for everyone. One instance per page load.
 */
export function createAnonBrowserClient(): SupabaseClient<Database> {
  // Literal process.env access so Next inlines the NEXT_PUBLIC_ values.
  client ??= createSupabaseClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } },
  );
  return client;
}
