import type { CookieOptions } from "@supabase/ssr";

/**
 * Options for auth cookies written by our servers: always host-only (no
 * `domain`, so a tenant subdomain cannot leak a session to its siblings) and
 * `secure` in production.
 */
export function authCookieOptions(options: CookieOptions | undefined): CookieOptions {
  const rest = { ...options };
  delete rest.domain;
  return process.env.NODE_ENV === "production" ? { ...rest, secure: true } : rest;
}
