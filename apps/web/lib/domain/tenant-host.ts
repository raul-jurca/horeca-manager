import { RESERVED_SUBDOMAINS, tenantSlugSchema } from "@repo/shared";

/**
 * Tenant resolution from host + path. Pure: no Next.js imports.
 *
 * Slug validity comes from `tenantSlugSchema` in @repo/shared, which mirrors
 * the DB checks on tenants.slug (format, length, reserved names, no IDNA
 * `xx--` prefix).
 */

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
  return tenantSlugSchema.safeParse(value).success;
}

function isReserved(name: string): boolean {
  return (RESERVED_SUBDOMAINS as readonly string[]).includes(name);
}

/** Lowercase, drop port and trailing dot. Returns "" when unusable. */
export function normalizeHost(raw: string | null | undefined): string {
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
export function subdomainOf(host: string, root: string): string | null {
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
 * Internal path the proxy rewrites to for a 404. It matches no route, so the
 * App Router renders the root not-found page with status 404.
 */
export const NOT_FOUND_PATH = "/_not-found-tenant";

/**
 * Decisions:
 * - Only a valid single-label subdomain of the root domain is a subdomain
 *   tenant. Every other host (apex, reserved subdomain such as www, nested
 *   a.b.example.com, invalid label, foreign host/IP, missing host) is
 *   "platform-like" and resolves a tenant through the path form `/r/<slug>`
 *   only, independent of the host.
 * - Path form: valid slug -> tenant; reserved slug -> reserved; invalid slug
 *   -> platform (callers 404 it, see decideRoute).
 * - A reserved host without a `/r/` path is `reserved` (never rewritten).
 * - A tenant subdomain wins over the path: `bistro.example.com/r/other` is
 *   still tenant `bistro` (decideRoute 404s it).
 * - Path slugs are case-sensitive (must be lowercase); hosts are not.
 */
export function resolveTenantRoute({ host, pathname, rootDomain }: TenantRouteInput): TenantRoute {
  const label = subdomainOf(normalizeHost(host), normalizeHost(rootDomain));

  if (label !== null && !isReserved(label) && isValidTenantSlug(label)) {
    return { kind: "tenant", slug: label, source: "subdomain" };
  }

  const slug = pathSlug(canonicalPath(pathname));
  if (slug !== null) {
    if (isReserved(slug)) return { kind: "reserved", subdomain: slug };
    if (isValidTenantSlug(slug)) return { kind: "tenant", slug, source: "path" };
    return { kind: "platform" };
  }
  if (label !== null && isReserved(label)) return { kind: "reserved", subdomain: label };
  return { kind: "platform" };
}

export type RouteDecision =
  { action: "next" } | { action: "rewrite"; pathname: string } | { action: "notFound" };

/**
 * Collapse repeated slashes and percent-decode (once) so `//r/x`, `/%72/x`
 * and `/r%2Fx` cannot slip past the `/r` guard. Undecodable input is kept.
 */
export function canonicalPath(pathname: string): string {
  let p = pathname;
  try {
    p = decodeURIComponent(pathname);
  } catch {
    // keep raw
  }
  p = p.replace(/\\/g, "/").replace(/\/{2,}/g, "/");
  const out: string[] = [];
  for (const seg of p.split("/")) {
    if (seg === ".") continue;
    if (seg === "..") {
      if (out.length > 1) out.pop();
      continue;
    }
    out.push(seg);
  }
  return out.join("/") || "/";
}

/**
 * Public-folder style files: served as-is, never rewritten under /r/<slug>. `.webmanifest` is not one of them: a
 * restaurant's manifests are routes (`/r/<slug>/manifest.webmanifest`, spec 007 AC 26), and the public folder has none.
 */
const STATIC_FILE = /\.(?:svg|png|jpe?g|gif|webp|avif|ico|css|js|map|txt|xml|woff2?)$/;

/** The service worker's offline page (spec 007 AC 29): one static file, the same on every host. */
const OFFLINE_PAGE = "/offline.html";

/**
 * What the proxy should do.
 * - Valid tenant subdomain: `bistro.example.com/pos` -> rewrite to
 *   `/r/bistro/pos`. A request already under `/r` (after canonicalisation:
 *   `//r/x`, `/%72/x`) is a 404, so `bistro.example.com/r/other` never reaches
 *   tenant `other` and there is no double prefix.
 * - Any other host: `/r/<valid>` passes through (path form); `/r/<reserved or
 *   invalid>` is a 404; everything else passes through untouched.
 * Path-form slugs are NOT decoded: `/r/%62istro` is an invalid slug -> 404.
 */
export function decideRoute(input: TenantRouteInput): RouteDecision {
  const route = resolveTenantRoute(input);

  if (route.kind === "tenant" && route.source === "subdomain") {
    const canonical = canonicalPath(input.pathname);
    if (canonical === "/r" || canonical.startsWith("/r/")) return { action: "notFound" };
    if (STATIC_FILE.test(canonical) || canonical === OFFLINE_PAGE) return { action: "next" };
    const rest = input.pathname === "/" ? "" : input.pathname;
    return { action: "rewrite", pathname: `/r/${route.slug}${rest}` };
  }

  // Path form must already be canonical: encoded, doubled-slash or dotted
  // variants of /r/<slug> are rejected rather than normalised.
  const canonicalSlug = pathSlug(canonicalPath(input.pathname));
  if (
    canonicalSlug !== null &&
    (route.kind !== "tenant" || pathSlug(input.pathname) !== canonicalSlug)
  ) {
    return { action: "notFound" };
  }
  return { action: "next" };
}
