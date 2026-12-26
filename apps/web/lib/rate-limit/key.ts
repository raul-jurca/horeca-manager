import { createHmac } from "node:crypto";

/** The key secret must be at least this long, like the re-auth token secret. */
export const MIN_RATE_LIMIT_SECRET_BYTES = 32;

/** The HMAC-SHA-256 of `value` under `secret`: 32 bytes, so the database never sees an IP, an email or a user id. */
export function rateLimitKeyHash(secret: string, value: string): Buffer {
  return createHmac("sha256", secret).update(value).digest();
}

/** The form PostgREST takes for a `bytea` argument. */
export function toByteaHex(hash: Buffer): string {
  return `\\x${hash.toString("hex")}`;
}

/** The key of an email bucket: trimmed and lower-cased, so `A@x.com` and `a@x.com ` share one counter. */
export function emailKey(email: string): string {
  return email.trim().toLowerCase();
}

/**
 * The key of a per-restaurant bucket: the client address and the restaurant's slug together. The separator cannot
 * occur in an address or in a slug (`tenantSlugSchema`), so two different pairs never share a key.
 */
export function ipTenantKey(ip: string, tenantSlug: string): string {
  return `${ip}|${tenantSlug}`;
}
