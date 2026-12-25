import type { NextRequest } from "next/server";
import { gateAdminRequest } from "@/lib/routing/gate-admin";
import { isPlatformPath } from "@/lib/routing/auth-path";
import { applyPrivateLinkHeaders, isPrivateLinkRequest } from "@/lib/routing/private-link";
import { gateTenantRequest } from "@/lib/routing/gate-tenant";
import { rootDomain, routeRequest } from "@/lib/routing/route-request";
import { refreshSession } from "@/lib/supabase/proxy";

let warnedMissingRoot = false;

export async function proxy(request: NextRequest) {
  if (process.env.NODE_ENV === "production" && !process.env.ROOT_DOMAIN && !warnedMissingRoot) {
    warnedMissingRoot = true;
    console.warn("ROOT_DOMAIN is not set: tenant subdomains will not resolve.");
  }
  // Refresh first so the same request's render sees the new cookies, then route.
  const session = await refreshSession(request);
  const routed = routeRequest(request, session.requestHeaders);
  // /auth/confirm, /auth/reset and /invite/<id>: same on every host, no tenant, staff or admin gate (spec 010 N4).
  if (isPlatformPath(request.nextUrl.pathname)) return session.apply(routed);
  // 404 / 307 / 403 must be decided here: with cacheComponents a layout or page
  // can no longer change the status once the static shell is streaming (issue #18).
  // The admin gate runs first: /admin lives on the root host only and is never a tenant route.
  const gated =
    (await gateAdminRequest(request, session)) ?? (await gateTenantRequest(request, session));
  const response = session.apply(gated ?? routed);
  // The private booking link (`/book/<token>`): no Referer, no indexing, no caching (spec 004 AC 7).
  if (
    isPrivateLinkRequest({
      host: request.headers.get("host"),
      pathname: request.nextUrl.pathname,
      rootDomain: rootDomain(),
    })
  ) {
    applyPrivateLinkHeaders(response);
  }
  return response;
}

export const config = {
  // Skip only Next internals and the favicon. Static-looking paths still go
  // through routeRequest so `/r/<other>/x.png` cannot bypass the /r guard.
  matcher: ["/((?!_next/|favicon\.ico$).*)"],
};
