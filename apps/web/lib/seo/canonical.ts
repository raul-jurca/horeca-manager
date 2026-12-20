import { siteUrl } from "@/lib/site-url";

/**
 * Canonical URL of a tenant page, always in the path form on the site origin
 * (`https://site/r/<slug>/menu`), never the subdomain form (plan D4).
 * `path` is tenant-relative; "" or "/" mean the tenant home.
 */
export function canonicalUrl(slug: string, path = ""): string {
  const rel = path === "" || path === "/" ? "" : path.startsWith("/") ? path : `/${path}`;
  return `${siteUrl()}/r/${slug}${rel}`;
}
