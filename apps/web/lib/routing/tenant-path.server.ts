import "server-only";
import { headers } from "next/headers";
import { buildTenantHref } from "./tenant-path";

// Same rule as route-request.ts: no ROOT_DOMAIN in production disables subdomains.
function rootDomain(): string {
  const configured = process.env.ROOT_DOMAIN;
  if (configured) return configured;
  return process.env.NODE_ENV === "production" ? "" : "localhost:3000";
}

/**
 * Tenant-relative path -> URL for server code (redirects, links), in the form
 * matching the current request host: `/pos` on `bistro.<root>`, `/r/bistro/pos`
 * on the path form. Reads headers, so it makes the caller dynamic.
 * The host is only used to choose the form, never to pick the tenant.
 */
export async function tenantHref(slug: string, path: string): Promise<string> {
  const host = (await headers()).get("host");
  return buildTenantHref({ slug, path, host, rootDomain: rootDomain() });
}
