import "server-only";
import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@repo/shared";
import { supabaseEnv } from "./env";

/**
 * Cookie-less anon client for public data (tenant identity, menu). It never
 * carries a user session, so results are identical for everyone and safe to
 * cache with `'use cache'`.
 */
export function createPublicClient() {
  const { url, anonKey } = supabaseEnv();
  return createSupabaseClient<Database>(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}
