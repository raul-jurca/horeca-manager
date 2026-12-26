import { createHash } from "node:crypto";
import { guestRequestCookieValueSchema, type GuestRequestKind } from "@repo/shared";

/**
 * The device proof of a guest request (spec 008 AC 11). One httpOnly cookie per table code and request kind, named
 * `gr_<kind>_<first 16 hex characters of sha256(token)>`, holding `<request id>.<secret>`. The name carries a hash of the
 * code, not the code, so the code is not repeated in a cookie header. `Path=/` because the subdomain path `/t/<token>`
 * never matches the internal rewrite path `/r/<tenant>/t/<token>`. Valid 2 hours, `Secure`, `SameSite=Lax`.
 */
export const GUEST_REQUEST_COOKIE_MAX_AGE_SECONDS = 2 * 60 * 60;

export function guestRequestCookieName(kind: GuestRequestKind, token: string): string {
  return `gr_${kind}_${createHash("sha256").update(token).digest("hex").slice(0, 16)}`;
}

export function guestRequestCookieValue(requestId: string, secret: string): string {
  return `${requestId}.${secret}`;
}

/** The request id and secret in a cookie value, or null when it is missing or malformed. */
export function parseGuestRequestCookie(
  value: string | undefined,
): { id: string; secret: string } | null {
  if (!value) return null;
  const parsed = guestRequestCookieValueSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

export const GUEST_REQUEST_COOKIE_OPTIONS = {
  httpOnly: true,
  secure: true,
  sameSite: "lax",
  path: "/",
  maxAge: GUEST_REQUEST_COOKIE_MAX_AGE_SECONDS,
} as const;
