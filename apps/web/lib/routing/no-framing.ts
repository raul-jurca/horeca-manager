import { isAuthPath, isInvitePath } from "@/lib/routing/auth-path";
import { bareSegment, pathCandidates, segmentViews, staffAreaOf } from "@/lib/domain/staff-areas";
import { resolveTenantRoute } from "@/lib/domain/tenant-host";

/**
 * Pages that must never be framed (clickjacking of password forms and staff actions): every staff area
 * (`/manage`, `/pos`, `/account`, and the platform `/admin`), the sign-in and password pages (`/login`,
 * `/forgot-password`, `/auth/reset`, `/invite/<id>`). Nothing in the app frames any page. Both headers:
 * `frame-ancestors` for current browsers, `X-Frame-Options` for old ones.
 */
export const NO_FRAMING_HEADERS = {
  "content-security-policy": "frame-ancestors 'none'",
  "x-frame-options": "DENY",
} as const;

/**
 * Tenant-relative first segments: the staff areas and the password forms. Lower-cased and listed here as well as
 * asked of `staffAreaOf`, so a spelling the router would 404 anyway can still only add the headers.
 */
const NO_FRAMING_PAGES = new Set(["manage", "pos", "account", "login", "forgot-password"]);

/** Does any reading of the path (percent-decoding, dot segments, `.rsc` / `;x` suffixes) start with one of `names`? */
function startsWith(path: string, names: ReadonlySet<string>): boolean {
  return pathCandidates(path).some((candidate) =>
    segmentViews(candidate).some((segments) =>
      names.has(bareSegment(segments[0] ?? "").toLowerCase()),
    ),
  );
}
const ADMIN = new Set(["admin"]);

/**
 * Whether a request (host + raw pathname, as `proxy.ts` sees it, before any rewrite) is for a page that must not
 * be framed. Decided in the proxy, on the normalised path, for the path form (`/r/<slug>/manage`) and the
 * subdomain form (`bistro.<root>/manage`) alike. Every reading of the path counts and any hit wins, so an
 * encoded spelling can only add the headers, never skip them.
 */
export function isNoFramingRequest(input: {
  host: string | null;
  pathname: string;
  rootDomain: string;
}): boolean {
  const { pathname } = input;
  if (isAuthPath(pathname) || isInvitePath(pathname)) return true;
  if (startsWith(pathname, ADMIN)) return true;
  const route = resolveTenantRoute(input);
  if (route.kind !== "tenant") return false;
  const rel =
    route.source === "subdomain" ? pathname : pathname.slice(`/r/${route.slug}`.length) || "/";
  return staffAreaOf(rel) !== null || startsWith(rel, NO_FRAMING_PAGES);
}

export function applyNoFramingHeaders(response: { headers: Headers }): void {
  for (const [k, v] of Object.entries(NO_FRAMING_HEADERS)) response.headers.set(k, v);
}
