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

/**
 * A client for work that outlives the render (a not awaited call). Next refuses `cookies()` (and the store it returned) once the response
 * is on its way, so the cookies are read NOW, into a snapshot the client reads from later, and nothing is written
 * back (a refreshed session is the proxy's job). Call it during the render, never inside a later callback. Not for `after()` itself: see `touchMemberSeen`.
 * (Renamed from `createDetachedClient`: "detached" suggested it was safe anywhere.)
 * Only for read-mostly calls; never in actions or route handlers.
 */
export async function createAfterResponseClient() {
  const snapshot = (await cookies()).getAll();
  const { url, anonKey } = supabaseEnv();
  return createServerClient<Database>(url, anonKey, {
    cookies: {
      getAll: () => snapshot,
      setAll() {},
    },
  });
}
