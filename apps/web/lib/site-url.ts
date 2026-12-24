import { z } from "zod";

const DEV_FALLBACK = "http://localhost:3000";

/** Absolute http(s) origin: no path, query, hash or trailing slash. */
const siteUrlSchema = z.url({ protocol: /^https?$/ }).pipe(
  z.string().refine((value) => new URL(value).origin === value, {
    message: "must be an origin without a path or trailing slash, e.g. https://example.com",
  }),
);

/**
 * Public origin of the site (`NEXT_PUBLIC_SITE_URL`). Used for canonical URLs,
 * the sitemap, JSON-LD and QR codes, never derived from request headers.
 * Falls back to http://localhost:3000 outside production; in production a
 * missing or malformed value throws.
 */
export function siteUrl(): string {
  const raw = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (!raw) {
    if (process.env.NODE_ENV === "production") {
      throw new Error("NEXT_PUBLIC_SITE_URL must be set in production (e.g. https://example.com)");
    }
    return DEV_FALLBACK;
  }
  const parsed = siteUrlSchema.safeParse(raw);
  if (!parsed.success) {
    throw new Error(`NEXT_PUBLIC_SITE_URL is invalid: ${parsed.error.issues[0]?.message}`);
  }
  return parsed.data;
}
