import "server-only";
import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@repo/shared";

/**
 * Service-role client: bypasses RLS. Only for jobs that truly need it: the demo reset (`lib/demo/reset.ts`)
 * and, behind `requireAdminResult()` / `requireAdmin()` only (spec 010 AC 11), `lib/admin/admin-rpc.ts` and
 * the invite email (`auth.admin.inviteUserByEmail`), and `lib/notifications/deliver.ts`, which sends the outbox rows
 * an action just committed, by id (ADR 0012, including the queue's Web Push), and `lib/rate-limit/take.ts`, which counts attempts with
 * `rate_limit_take` before a public form or a sign-in runs (ADR 0021), and `lib/guest/guest-rpc.ts`, the only caller of the seven
 * guest write functions, after the rate limit (ADR 0021, #255, spec 008), and `lib/guest-request/demo-table.ts`, which reads the guest table code of the `is_demo` restaurant for the demo login page (spec 008 AC 31). Never with data that came from a client. The key is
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
