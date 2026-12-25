import { bareSegment, pathCandidates, segmentViews } from "./staff-areas";
import { canonicalPath, normalizeHost, subdomainOf } from "./tenant-host";

/**
 * The platform admin area (`/admin`, spec 009 AC 8-9). Pure: no Next.js imports.
 *
 * It lives on the ROOT host only. This module decides which requests belong to it, reusing the
 * staff gate's path reading (percent-decoding up to twice, resolved and literal dot segments, `.rsc`
 * / `;x` suffixes stripped from the first segment), so `/%61dmin`, `/admin;x`, `/admin.rsc`,
 * `/ADMIN` and `/foo/..%2fadmin` all count as admin and fail closed.
 */

export const ADMIN_BASE = "/admin";
export const ADMIN_LOGIN_PATH = "/admin/login";
export const ADMIN_REAUTH_PATH = "/admin/reauth";
/** Public like the login: asking for a reset email needs no session (spec 010 AC 5). */
export const ADMIN_FORGOT_PATH = "/admin/forgot-password";
/** Internal target of the proxy's 403 (a route handler, so the status is real). */
export const ADMIN_ACCESS_DENIED_PATH = "/admin/access-denied";
/** Internal target of the proxy for `admin.<root>`: a route handler that answers the 308. */
export const ADMIN_HOST_REDIRECT_PATH = "/admin/host-redirect";

/**
 * - `login`: open to everyone (it is where you sign in; `forgot-password` is public the same way);
 * - `reauth`: signed-in platform admin, no token needed yet;
 * - `area`: everything else under /admin (admin plus a valid re-auth token).
 */
export type AdminPage = "login" | "reauth" | "area";

const STRICTNESS: Record<AdminPage, number> = { login: 0, reauth: 1, area: 2 };

/**
 * Which admin page a request path is, or null when it is not under /admin. Every reading of the
 * path is checked and the STRICTEST hit wins, so an encoding trick can only tighten the gate.
 * `login` (and `forgot-password`) and `reauth` are recognised only for the exact, lowercase, unsuffixed spelling.
 */
export function adminPageOf(pathname: string): AdminPage | null {
  let found: AdminPage | null = null;
  for (const candidate of pathCandidates(pathname)) {
    for (const segments of segmentViews(candidate)) {
      if (bareSegment(segments[0] ?? "").toLowerCase() !== "admin") continue;
      let page: AdminPage = "area";
      if (segments.length === 2 && segments[0] === "admin") {
        if (segments[1] === "login" || segments[1] === "forgot-password") page = "login";
        else if (segments[1] === "reauth") page = "reauth";
      }
      if (found === null || STRICTNESS[page] > STRICTNESS[found]) found = page;
    }
  }
  return found;
}

/**
 * `next` after sign-in or re-auth: an admin page that is neither login nor reauth. `safeNext` has
 * already vetted the value as a same-origin path; this also requires it to stay in /admin.
 */
export function isAdminReturnPath(path: string): boolean {
  const pathOnly = path.split(/[?#]/)[0] ?? "";
  const literal = pathOnly === ADMIN_BASE || pathOnly.startsWith(`${ADMIN_BASE}/`);
  return literal && adminPageOf(pathOnly) === "area";
}

/** Is `host` exactly the root domain (port ignored)? An empty root (unset in production) never matches. */
export function isRootHost(host: string | null | undefined, rootDomain: string): boolean {
  const root = normalizeHost(rootDomain);
  return root !== "" && normalizeHost(host) === root;
}

/** Is `host` the reserved `admin.<root>` host, which only redirects to `<root>/admin`? */
export function isAdminSubdomainHost(host: string | null | undefined, rootDomain: string): boolean {
  return subdomainOf(normalizeHost(host), normalizeHost(rootDomain)) === "admin";
}

/**
 * Path on the root host that `admin.<root>/<path>` redirects to: always under /admin, built from the
 * canonical segments (no `..`, no empty segments), so the redirect cannot leave the admin area.
 */
export function adminRedirectPath(pathname: string): string {
  const segments = canonicalPath(pathname)
    .split("/")
    .filter((s) => s !== "" && s !== "." && s !== "..");
  if (segments[0]?.toLowerCase() === "admin") segments.shift();
  return [ADMIN_BASE, ...segments.map(encodeURIComponent)].join("/");
}
