import { createBrowserClient } from "@supabase/ssr";
import type { Database } from "@repo/shared";

/** Browser Supabase client (anon key, user session from cookies). */
export function createClient() {
  // Literal process.env access so Next inlines the NEXT_PUBLIC_ values.
  return createBrowserClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { cookieOptions: { secure: process.env.NODE_ENV === "production" } },
  );
}
