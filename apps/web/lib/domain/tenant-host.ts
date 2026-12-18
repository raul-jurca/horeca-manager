import { RESERVED_SUBDOMAINS } from "@repo/shared";

/**
 * Tenant resolution from host + path. Pure: no Next.js imports.
 *
 * Slug rule (keep in sync with the DB check on tenants.slug): lowercase
 * letters, digits and hyphens, 2-63 chars, no leading/trailing hyphen
 * (a slug must be a valid DNS label because it becomes a subdomain).
 * TODO: move to packages/shared once T2 fixes the DB rule.
 */
export const TENANT_SLUG_PATTERN = /^[a-z0-9][a-z0-9-]{0,61}[a-z0-9]$/;

export type TenantRoute =
  | { kind: "platform" }
  | { kind: "tenant"; slug: string; source: "subdomain" | "path" }
  | { kind: "reserved"; subdomain: string };

export type TenantRouteInput = {
  host: string | null | undefined;
  pathname: string;
  rootDomain: string;
};

export function isValidTenantSlug(value: string): boolean {
  return TENANT_SLUG_PATTERN.test(value);
}

function isReserved(name: string): boolean {
  return (RESERVED_SUBDOMAINS as readonly string[]).includes(name);
}

/** Lowercase, drop port and trailing dot. Returns "" when unusable. */
function normalizeHost(raw: string | null | undefined): string {
  if (!raw) return "";
  let host = raw.trim().toLowerCase();
  // IPv6 literals are never tenant hosts.
  if (host.startsWith("[")) return "";
  const colon = host.indexOf(":");
  if (colon !== -1) host = host.slice(0, colon);
  if (host.endsWith(".")) host = host.slice(0, -1);
  return host;
}

/**
 * Part of `host` before `.root`, or null when host is not under root (unknown
 * domain, IP, missing host) or is the apex. Nested hosts return a dotted
 * string, which callers reject because it is not a valid slug.
 */
function subdomainOf(host: string, root: string): string | null {
  if (!host || !root || host === root) return null;
  const suffix = `.${root}`;
  if (!host.endsWith(suffix)) return null;
  return host.slice(0, -suffix.length);
}

/** `/r/<slug>` or `/r/<slug>/...` -> slug segment (unvalidated), else null. */
function pathSlug(pathname: string): string | null {
  const match = /^\/r\/([^/]+)(?:\/|$)/.exec(pathname);
  return match?.[1] ?? null;
}

/**
 * Decisions:
 * - Host outside the root domain (preview URLs, IPs, missing host) is treated
 *   as the platform: only the path form can resolve a tenant there.
 * - Nested subdomains (a.b.example.com) are NOT tenants -> platform, because a
 *   slug is a single DNS label. They are never rewritten.
 * - An invalid label (bad chars, 1 char, >63 chars) -> platform.
 * - A reserved label (www, api, ...) -> reserved, on host or in `/r/<name>`.
 * - A tenant subdomain wins over the path: `bistro.example.com/r/other` is
 *   still tenant `bistro` (see decideRoute for how the proxy treats it).
 * - Path slugs are case-sensitive (must already be lowercase); hosts are not.
 */
export function resolveTenantRoute({ host, pathname, rootDomain }: TenantRouteInput): TenantRoute {
  const label = subdomainOf(normalizeHost(host), normalizeHost(rootDomain));

  if (label !== null) {
    if (isReserved(label)) return { kind: "reserved", subdomain: label };
    if (isValidTenantSlug(label)) return { kind: "tenant", slug: label, source: "subdomain" };
    return { kind: "platform" };
  }

  const slug = pathSlug(pathname);
  if (slug !== null) {
    if (isReserved(slug)) return { kind: "reserved", subdomain: slug };
    if (isValidTenantSlug(slug)) return { kind: "tenant", slug, source: "path" };
  }
  return { kind: "platform" };
}

export type RouteDecision =
  | { action: "next" }
  | { action: "rewrite"; pathname: string }
  | { action: "notFound" };

/**
 * What the proxy should do. Only subdomain tenants are rewritten:
 * `bistro.example.com/pos` -> `/r/bistro/pos`.
 * `/r/<reserved|invalid>` is a 404 on any host.
 * A subdomain request that already starts with `/r/` is a 404 (no
 * double-prefix, and `bistro.example.com/r/other` must never reach tenant
 * `other`). Reserved subdomains and everything else pass through untouched.
 */
export function decideRoute(input: TenantRouteInput): RouteDecision {
  const route = resolveTenantRoute(input);
  // Path form: reserved or invalid slugs never reach a page.
  if (pathSlug(input.pathname) !== null && route.kind !== "tenant") return { action: "notFound" };
  if (route.kind !== "tenant" || route.source !== "subdomain") return { action: "next" };
  if (input.pathname === "/r" || input.pathname.startsWith("/r/")) return { action: "notFound" };
  const rest = input.pathname === "/" ? "" : input.pathname;
  return { action: "rewrite", pathname: `/r/${route.slug}${rest}` };
}
