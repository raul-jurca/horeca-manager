import { createServerClient } from "@supabase/ssr";
import type { NextRequest, NextResponse } from "next/server";
import type { Database } from "@repo/shared";

/** @supabase/ssr stores the session in cookies named `sb-<ref>-auth-token[.N]`. */
const AUTH_COOKIE = /^sb-.+-auth-token(\.\d+)?$/;

/** Paths that never need a session refresh. */
export function skipsSessionRefresh(pathname: string): boolean {
  return pathname === "/api" || pathname.startsWith("/api/");
}

/**
 * Refresh the Supabase session and copy any refreshed cookies (and the cache
 * headers @supabase/ssr requires) onto `response`, the one built by the tenant
 * routing, rewrites included. Cookies stay host-only: no `domain` is set.
 *
 * Cheap by design: no auth cookie means no network call. `getClaims()` verifies
 * the JWT locally and only hits Supabase Auth when the token is expired.
 */
export async function refreshSession(
  request: NextRequest,
  response: NextResponse,
): Promise<NextResponse> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) return response;
  if (skipsSessionRefresh(request.nextUrl.pathname)) return response;
  if (!request.cookies.getAll().some((c) => AUTH_COOKIE.test(c.name))) return response;

  const supabase = createServerClient<Database>(url, anonKey, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll(cookiesToSet, headers) {
        for (const { name, value, options } of cookiesToSet) {
          response.cookies.set(name, value, { ...options, domain: undefined });
        }
        for (const [key, value] of Object.entries(headers)) response.headers.set(key, value);
      },
    },
  });

  try {
    await supabase.auth.getClaims();
  } catch {
    // A failed refresh must not break page delivery; the page re-checks auth.
  }
  return response;
}
