import { resolveTenantRoute } from "@/lib/domain/tenant-host";

/**
 * Headers of the private booking link `/book/<token>` and everything under it (spec 004 AC 7), of the queue's
 * live link `/queue/<token>` (spec 005 AC 4) and of the table page `/t/<token>` (spec 008): the token must not leak through the Referer header, the page must
 * not be indexed, and nothing is cached. Applied by `proxy.ts` (so the subdomain form is covered) and by the
 * calendar route itself.
 */
export const PRIVATE_LINK_HEADERS = {
  "referrer-policy": "no-referrer",
  "x-robots-tag": "noindex, nofollow",
  "cache-control": "private, no-store",
} as const;

/** The decoded forms of a path (Next decodes before routing): the raw one and up to two rounds of decoding. */
function decodedForms(relPath: string): Set<string> {
  const forms = new Set<string>([relPath]);
  let current = relPath;
  for (let i = 0; i < 2; i++) {
    try {
      const decoded = decodeURIComponent(current);
      if (decoded === current) break;
      forms.add(decoded);
      current = decoded;
    } catch {
      break;
    }
  }
  return forms;
}

function segmentsOf(p: string): string[] {
  return p
    .replace(/\\/g, "/")
    .split("/")
    .filter((s) => s !== "" && s !== ".");
}

const BOOK_SEGMENT = /^book(?:[.;].*)?$/;
const QUEUE_SEGMENT = /^queue(?:[.;].*)?$/;
// The guest page at a table, `/t/<table code>` (spec 008): a printed code is public, but it still keeps out of search
// engines, caches and the Referer header.
const TABLE_SEGMENT = /^t(?:[.;].*)?$/;
const SCREEN_SEGMENT = /^screen(?:[.;].*)?$/;

/** `/queue/screen`, the entrance screen: a public page that needs the feature, not a private link. */
function isScreenSegments(segments: string[]): boolean {
  return (
    QUEUE_SEGMENT.test(segments[0] ?? "") &&
    segments.length === 2 &&
    SCREEN_SEGMENT.test(segments[1] ?? "")
  );
}

/**
 * True for a tenant-relative path under `/book/<something>` (the link page and its files) or under
 * `/queue/<something>` other than the entrance screen `/queue/screen` (the live page and anything below it,
 * failing closed), false for `/book`, `/queue` themselves and every other path. Every decoded form is checked
 * (Next decodes before routing), and any hit counts.
 */
export function isPrivateLinkPath(relPath: string): boolean {
  return [...decodedForms(relPath)].some((p) => {
    const segments = segmentsOf(p);
    if (segments.length < 2) return false;
    if (BOOK_SEGMENT.test(segments[0] ?? "")) return true;
    if (TABLE_SEGMENT.test(segments[0] ?? "")) return true;
    return QUEUE_SEGMENT.test(segments[0] ?? "") && !isScreenSegments(segments);
  });
}

/** True for the entrance screen `/queue/screen` in any decoded form. */
export function isQueueScreenPath(relPath: string): boolean {
  return [...decodedForms(relPath)].some((p) => isScreenSegments(segmentsOf(p)));
}

/** The entrance screen is public and shown on a TV: it is not indexed, but it is not a private link. */
export const NOINDEX_HEADERS = { "x-robots-tag": "noindex, nofollow" } as const;

export function applyNoindexHeaders(response: { headers: Headers }): void {
  for (const [k, v] of Object.entries(NOINDEX_HEADERS)) response.headers.set(k, v);
}

/** Set the private-link headers on a response. */
export function applyPrivateLinkHeaders(response: { headers: Headers }): void {
  for (const [k, v] of Object.entries(PRIVATE_LINK_HEADERS)) response.headers.set(k, v);
}

function tenantRelativePath(input: {
  host: string | null;
  pathname: string;
  rootDomain: string;
}): string | null {
  const route = resolveTenantRoute(input);
  if (route.kind !== "tenant") return null;
  return route.source === "subdomain"
    ? input.pathname
    : input.pathname.slice(`/r/${route.slug}`.length) || "/";
}

/**
 * Whether a request (host + pathname, as in `resolveTenantRoute`) is a private link (booking or queue) of some
 * tenant, on either the subdomain or the path form.
 */
export function isPrivateLinkRequest(input: {
  host: string | null;
  pathname: string;
  rootDomain: string;
}): boolean {
  const relPath = tenantRelativePath(input);
  return relPath !== null && isPrivateLinkPath(relPath);
}

/** Whether a request is the queue's entrance screen of some tenant (path or subdomain form). */
export function isQueueScreenRequest(input: {
  host: string | null;
  pathname: string;
  rootDomain: string;
}): boolean {
  const relPath = tenantRelativePath(input);
  return relPath !== null && isQueueScreenPath(relPath);
}
