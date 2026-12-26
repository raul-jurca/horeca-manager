import { createServerClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { NextRequest, NextResponse } from "next/server";
import type { Database } from "@repo/shared";
import { stripProxyMark } from "@/lib/routing/proxy-rewrite-mark";
import { authCookieOptions } from "./cookie-options";

/** @supabase/ssr stores the session in cookies named `sb-<ref>-auth-token[.N]`. */
const AUTH_COOKIE = /^sb-.+-auth-token(\.\d+)?$/;

/** Paths that never need a session refresh. */
export function skipsSessionRefresh(pathname: string): boolean {
  return pathname === "/api" || pathname.startsWith("/api/");
}

export type SessionRefresh = {
  /**
   * Supabase client acting as the visitor, or null when there is no auth cookie
   * (or no Supabase env). Used by the staff gate for the verified user and the
   * membership lookup; RLS applies.
   */
  supabase: SupabaseClient<Database> | null;
  /** Request headers to forward to the rest of this request (carry refreshed cookies). */
  requestHeaders: Headers;
  /** Copy refreshed cookies and cache headers onto the response for the browser. */
  apply: <T extends NextResponse>(response: T) => T;
};

/**
 * Refresh the Supabase session FIRST. Refreshed cookies are written to
 * `request.cookies` (so Server Components of this same request see the new
 * token and do not refresh again, which would break refresh-token rotation)
 * and recorded so `apply` can set them on the final response for the browser.
 * Cookies are host-only and `secure` in production.
 *
 * Cheap by design: no auth cookie means no Supabase client and no network.
 * `getClaims()` verifies the JWT locally and only hits Supabase Auth when the
 * token is expired.
 */
export async function refreshSession(request: NextRequest): Promise<SessionRefresh> {
  // Never forward a client-sent proxy mark (issue #238): only the gate's own rewrites carry it. In place, because
  // `requestHeaders` must stay the live headers (a refreshed cookie written to `request.cookies` shows up in them).
  stripProxyMark(request.headers);
  const refreshedCookies: { name: string; value: string; options: object }[] = [];
  const cacheHeaders: Record<string, string> = {};

  const result: SessionRefresh = {
    supabase: null,
    requestHeaders: request.headers,
    apply(response) {
      for (const { name, value, options } of refreshedCookies) {
        response.cookies.set(name, value, options);
      }
      for (const [key, value] of Object.entries(cacheHeaders)) response.headers.set(key, value);
      return response;
    },
  };

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) return result;
  if (skipsSessionRefresh(request.nextUrl.pathname)) return result;
  if (!request.cookies.getAll().some((c) => AUTH_COOKIE.test(c.name))) return result;

  const supabase = createServerClient<Database>(url, anonKey, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll(cookiesToSet, headers) {
        for (const { name, value, options } of cookiesToSet) {
          if (value) request.cookies.set(name, value);
          else request.cookies.delete(name);
          refreshedCookies.push({ name, value, options: authCookieOptions(options) });
        }
        Object.assign(cacheHeaders, headers);
      },
    },
  });

  result.supabase = supabase;
  try {
    await supabase.auth.getClaims();
  } catch {
    // A failed refresh must not break page delivery; the page re-checks auth.
  }
  return result;
}
