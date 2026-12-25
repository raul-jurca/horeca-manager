import { safeNext } from "@/lib/auth/safe-next";
import { bareSegment, pathCandidates, segmentViews, staffAreaOf } from "./staff-areas";

/**
 * Pages of `/manage` and the manage token (spec 006 AC 2, 4). Pure: no Next.js imports.
 *
 * - `unlock`: the password form. Open to a signed-in owner or manager without a token.
 * - `area`: every other `/manage` path. Needs the token.
 */
export const MANAGE_BASE = "/manage";
export const MANAGE_UNLOCK_PATH = "/manage/unlock";

export type ManagePage = "unlock" | "area";

/**
 * Which `/manage` page a tenant-relative path is, or null when it is not under `/manage`. Every reading of
 * the path is checked (percent-decoding, dot segments, `.rsc` / `;x` suffixes, as `staffAreaOf` does) and
 * the STRICTEST hit wins, so an encoding trick can only tighten the gate. `unlock` is recognised only for
 * the exact, lowercase, unsuffixed spelling `/manage/unlock`.
 */
export function managePageOf(relPath: string): ManagePage | null {
  let found: ManagePage | null = null;
  for (const candidate of pathCandidates(relPath)) {
    for (const segments of segmentViews(candidate)) {
      if (bareSegment(segments[0] ?? "").toLowerCase() !== "manage") continue;
      const page: ManagePage =
        segments.length === 2 && segments[0] === "manage" && segments[1] === "unlock"
          ? "unlock"
          : "area";
      if (found === null || page === "area") found = page;
    }
  }
  return found;
}

/**
 * `next` after unlocking: a same-origin path (`safeNext`) that is a `/manage` page and not the unlock page
 * itself. Returns the path with its query, or null when it is anything else.
 */
export function safeManageNext(raw: string | null | undefined): string | null {
  const next = safeNext(raw);
  if (!next) return null;
  const pathOnly = next.split(/[?#]/)[0] ?? "";
  if (staffAreaOf(pathOnly) !== "manage" || managePageOf(pathOnly) !== "area") return null;
  const literal = pathOnly === MANAGE_BASE || pathOnly.startsWith(`${MANAGE_BASE}/`);
  return literal ? next : null;
}

/**
 * Is a BROWSER pathname (`/manage/qr` on a subdomain, `/r/<slug>/manage/qr` in the path form) inside `/manage`
 * of this tenant? Client use (`ManageExit`): a literal reading is enough, the server decides everything else.
 */
export function isManagePathname(pathname: string, slug: string): boolean {
  const under = (base: string) => pathname === base || pathname.startsWith(`${base}/`);
  return under(MANAGE_BASE) || under(`/r/${slug}${MANAGE_BASE}`);
}

/**
 * Where a BROWSER on a `/manage` page goes when its token is gone (`ManageExit`): the unlock page of the same
 * host form (path `/r/<slug>/manage/unlock`, or `/manage/unlock` on a subdomain), with the page it was on as
 * `next`. The server re-validates `next` (`safeManageNext`); this only builds the link.
 */
export function manageUnlockHref(pathname: string, search: string, slug: string): string {
  const prefix =
    pathname === `/r/${slug}` || pathname.startsWith(`/r/${slug}/`) ? `/r/${slug}` : "";
  const rel = prefix ? pathname.slice(prefix.length) || "/" : pathname;
  const unlock = `${prefix}${MANAGE_UNLOCK_PATH}`;
  const here = `${rel}${search}`;
  if (rel === MANAGE_UNLOCK_PATH || here === MANAGE_BASE) return unlock;
  return `${unlock}?next=${encodeURIComponent(here)}`;
}
