import "server-only";
import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@repo/shared";

/**
 * Service-role client: bypasses RLS. Only for jobs that truly need it (today: the demo reset in
 * `lib/demo/reset.ts`), never in a request path and never with data that came from a client. The key is
 * server-only (no NEXT_PUBLIC_ prefix); this file imports `server-only` so a client bundle cannot pull it in.
 */
export function createServiceClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) {
    throw new Error("NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set");
  }
  return createSupabaseClient<Database>(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}
