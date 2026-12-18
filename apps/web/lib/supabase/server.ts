import "server-only";
import { cookies } from "next/headers";
import { createServerClient } from "@supabase/ssr";
import type { Database } from "@repo/shared";
import { authCookieOptions } from "./cookie-options";
import { supabaseEnv } from "./env";

/**
 * Supabase client bound to the request's cookies, acting as the signed-in user
 * (RLS applies). Create one per request; never cache or share it. Reading
 * cookies makes the caller dynamic: use it behind <Suspense> (Cache Components).
 */
export async function createClient() {
  const cookieStore = await cookies();
  const { url, anonKey } = supabaseEnv();
  return createServerClient<Database>(url, anonKey, {
    cookies: {
      getAll: () => cookieStore.getAll(),
      setAll(cookiesToSet) {
        try {
          for (const { name, value, options } of cookiesToSet) {
            cookieStore.set(name, value, authCookieOptions(options));
          }
        } catch {
          // Called from a Server Component, where cookies are read-only.
          // The proxy refreshes the session, so this is safe to ignore.
        }
      },
    },
  });
}
