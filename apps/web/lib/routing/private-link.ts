import { resolveTenantRoute } from "@/lib/domain/tenant-host";

/**
 * Headers of the private booking link `/book/<token>` and everything under it (spec 004 AC 7): the token
 * must not leak through the Referer header, the page must not be indexed, and nothing is cached.
 * Applied by `proxy.ts` (so the subdomain form is covered) and by the calendar route itself.
 */
export const PRIVATE_LINK_HEADERS = {
  "referrer-policy": "no-referrer",
  "x-robots-tag": "noindex, nofollow",
  "cache-control": "private, no-store",
} as const;

/**
 * True for a tenant-relative path under `/book/<something>` (the link page and its files), false for `/book`
 * itself and every other path. Every decoded form is checked (Next decodes before routing), and any hit counts.
 */
export function isPrivateLinkPath(relPath: string): boolean {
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
  return [...forms].some((p) => {
    const segments = p
      .replace(/\\/g, "/")
      .split("/")
      .filter((s) => s !== "" && s !== ".");
    return /^book(?:[.;].*)?$/.test(segments[0] ?? "") && segments.length >= 2;
  });
}

/** Set the private-link headers on a response. */
export function applyPrivateLinkHeaders(response: { headers: Headers }): void {
  for (const [k, v] of Object.entries(PRIVATE_LINK_HEADERS)) response.headers.set(k, v);
}

/**
 * Whether a request (host + pathname, as in `resolveTenantRoute`) is a private booking link of some tenant,
 * on either the subdomain or the path form.
 */
export function isPrivateLinkRequest(input: {
  host: string | null;
  pathname: string;
  rootDomain: string;
}): boolean {
  const route = resolveTenantRoute(input);
  if (route.kind !== "tenant") return false;
  const relPath =
    route.source === "subdomain"
      ? input.pathname
      : input.pathname.slice(`/r/${route.slug}`.length) || "/";
  return isPrivateLinkPath(relPath);
}
