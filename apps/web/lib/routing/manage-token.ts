import type { NextRequest } from "next/server";
import { REAUTH_COOKIES, reauthCookieOptions } from "@/lib/auth/reauth-token-core";
import { managePageOf } from "@/lib/domain/manage-area";
import { staffAreaOf } from "@/lib/domain/staff-areas";
import { resolveTenantRoute } from "@/lib/domain/tenant-host";
import { isRealNavigation } from "./real-navigation";

/** A cookie the proxy writes on its final response (sliding or revoking the manage token). */
export type CookieEffect = { name: string; value: string; options: object };

/** Cookie effects a gate asks the proxy to apply to whatever response it ends up sending. */
export type ResponseEffects = { cookies: CookieEffect[] };

/** The expiring cookie that revokes the manage token. */
export function revokeManageCookie(): CookieEffect {
  return {
    name: REAUTH_COOKIES.manage.name,
    value: "",
    options: { ...reauthCookieOptions("manage"), maxAge: 0 },
  };
}

/** The sliding refresh of a verified manage token. */
export function slideManageCookie(refreshed: string): CookieEffect {
  return {
    name: REAUTH_COOKIES.manage.name,
    value: refreshed,
    options: reauthCookieOptions("manage"),
  };
}

/**
 * Does this request count as activity (sliding the idle window) or as leaving /manage (revoking)? Only a
 * real navigation does: a GET or HEAD page load or client navigation that is not a prefetch. A Server
 * Action POST counts as activity but never as leaving, because it is not a navigation.
 */
export function isUserNavigation(request: Pick<NextRequest, "method" | "headers">): boolean {
  return (request.method === "GET" || request.method === "HEAD") && isRealNavigation(request);
}

/**
 * Should the proxy clear `hm_manage` for this request? Yes when there is a cookie and the request is a
 * real navigation to a staff page OUTSIDE `/manage` (`/pos/**`, `/account`) of a tenant (spec 006 AC 3).
 * No for prefetches (partialPrefetching prefetches the `/pos` links in the manage header), for
 * non-navigations such as Server Action POSTs, and for public pages.
 */
export function shouldRevokeManage(request: NextRequest, rootDomain: string): boolean {
  if (!request.cookies.has(REAUTH_COOKIES.manage.name)) return false;
  if (!isUserNavigation(request)) return false;
  const { pathname } = request.nextUrl;
  if (pathname === "/api" || pathname.startsWith("/api/")) return false;
  const route = resolveTenantRoute({
    host: request.headers.get("host"),
    pathname,
    rootDomain,
  });
  if (route.kind !== "tenant") return false;
  const relPath =
    route.source === "subdomain" ? pathname : pathname.slice(`/r/${route.slug}`.length) || "/";
  const area = staffAreaOf(relPath);
  // a path that any reading of which is `/manage` counts as /manage (`managePageOf`), so an
  // encoding trick cannot make a /manage request look like a revoking one.
  return area !== null && area !== "manage" && managePageOf(relPath) === null;
}
