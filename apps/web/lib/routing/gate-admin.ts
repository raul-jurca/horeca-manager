import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { safeAdminNext } from "@/lib/auth/admin-next";
import {
  REAUTH_COOKIES,
  reauthCookieOptions,
  verifyReauthToken,
} from "@/lib/auth/reauth-token-core";
import {
  ADMIN_ACCESS_DENIED_PATH,
  ADMIN_HOST_REDIRECT_PATH,
  ADMIN_LOGIN_PATH,
  ADMIN_REAUTH_PATH,
  adminPageOf,
  isAdminSubdomainHost,
  isRootHost,
} from "@/lib/domain/admin-area";
import { NOT_FOUND_PATH } from "@/lib/domain/tenant-host";
import type { SessionRefresh } from "@/lib/supabase/proxy";
import { currentSessionId } from "@/lib/auth/session-id";
import { requestOrigin, unavailable } from "./gate-tenant";
import { rootDomain } from "./route-request";

/**
 * Pre-render gate for the platform admin area (spec 009 AC 8-9, plan 009 L2). Returns null when the
 * request is not an admin request (the tenant gate and router carry on).
 *
 * - `admin.<root>` (any path)        -> 308 to `<root>/admin[/...]` (one host, host-only cookies); answered
 *   by a route handler (rewrite), because Next relativises a proxy redirect whose target host is the
 *   server's own listen host, and a relative Location would loop on `admin.<root>`
 * - /admin on any other host         -> 404 (the area exists on the root host only)
 * - /admin/login                     -> open
 * - signed out                       -> 307 /admin/login?next=...
 * - signed in, not a platform admin  -> 403 (rewrite to the access-denied route handler)
 * - /admin/reauth                    -> open to a signed-in platform admin
 * - everything else, no valid token  -> 307 /admin/reauth?next=...
 * - valid token                      -> pass, with the token's idle timer slid forward
 *
 * Server Action POSTs get no exemption: the same gates apply (there is no feature gate here).
 * `requireAdmin()` repeats every check on the server; this only moves them before streaming starts.
 */
export async function gateAdminRequest(
  request: NextRequest,
  session: Pick<SessionRefresh, "supabase" | "requestHeaders">,
): Promise<NextResponse | null> {
  const { pathname } = request.nextUrl;
  if (pathname === "/api" || pathname.startsWith("/api/")) return null;

  const host = request.headers.get("host");
  const root = rootDomain();
  const init = { request: { headers: session.requestHeaders } };

  if (isAdminSubdomainHost(host, root)) return rewriteTo(request, init, ADMIN_HOST_REDIRECT_PATH);

  const page = adminPageOf(pathname);
  if (page === null) return null;

  if (!isRootHost(host, root)) {
    const url = request.nextUrl.clone();
    url.pathname = NOT_FOUND_PATH;
    return NextResponse.rewrite(url, init);
  }
  if (page === "login") return null;

  const supabase = session.supabase;
  let userId: string | null = null;
  if (supabase) {
    // getUser() validates the token with Supabase Auth (getClaims() would accept a revoked session).
    const { data, error } = await supabase.auth.getUser();
    if (data.user) userId = data.user.id;
    else if (error && (!error.status || error.status >= 500)) return unavailable();
  }
  const here = `${pathname}${request.nextUrl.search}`;
  if (!userId || !supabase) {
    // The reauth page forwards its own `next`; any other page returns to itself.
    const next =
      page === "reauth"
        ? safeAdminNext(request.nextUrl.searchParams.get("next"))
        : safeAdminNext(here);
    return redirectTo(request, ADMIN_LOGIN_PATH, next);
  }

  const { data: isAdmin, error } = await supabase.rpc("is_platform_admin");
  if (error) return unavailable();
  if (isAdmin !== true) return rewriteTo(request, init, ADMIN_ACCESS_DENIED_PATH);
  if (page === "reauth") return null;

  let verified: ReturnType<typeof verifyReauthToken>;
  try {
    verified = verifyReauthToken(request.cookies.get(REAUTH_COOKIES.admin.name)?.value, {
      sub: userId,
      scope: "admin",
      sid: (await currentSessionId(supabase)) ?? "", // empty never matches: no session id, no token
    });
  } catch {
    return unavailable(); // secret missing or too short in production: never open, never guess
  }
  if (!verified) return redirectTo(request, ADMIN_REAUTH_PATH, safeAdminNext(here));

  const response = NextResponse.next(init);
  response.cookies.set(REAUTH_COOKIES.admin.name, verified.refreshed, reauthCookieOptions("admin"));
  response.headers.set("cache-control", "no-store");
  return response;
}

function rewriteTo(
  request: NextRequest,
  init: { request: { headers: Headers } },
  pathname: string,
): NextResponse {
  const url = request.nextUrl.clone();
  url.pathname = pathname;
  url.search = "";
  const response = NextResponse.rewrite(url, init);
  response.headers.set("cache-control", "no-store");
  return response;
}

/** 307 on the same host the visitor used, with `?next=` encoded exactly once. */
function redirectTo(request: NextRequest, path: string, next: string | null): NextResponse {
  const url = new URL(path, requestOrigin(request));
  if (next) url.searchParams.set("next", next);
  const response = NextResponse.redirect(url, 307);
  response.headers.set("cache-control", "no-store");
  return response;
}
