import type { NextRequest } from "next/server";
import { gateAdminRequest } from "@/lib/routing/gate-admin";
import { isPlatformPath } from "@/lib/routing/auth-path";
import {
  applyNoindexHeaders,
  applyPrivateLinkHeaders,
  isPrivateLinkRequest,
  isQueueScreenRequest,
} from "@/lib/routing/private-link";
import { gateTenantRequest } from "@/lib/routing/gate-tenant";
import {
  applyNoFramingHeaders,
  isManageRequest,
  isNoFramingRequest,
} from "@/lib/routing/no-framing";
import {
  shouldRevokeManage,
  revokeManageCookie,
  type ResponseEffects,
} from "@/lib/routing/manage-token";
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
  const where = {
    host: request.headers.get("host"),
    pathname: request.nextUrl.pathname,
    rootDomain: rootDomain(),
  };
  // Staff areas and password pages are never framed (decided on the normalised path, both host forms).
  const noFraming = isNoFramingRequest(where);
  if (isPlatformPath(request.nextUrl.pathname)) {
    const platform = session.apply(routed);
    if (noFraming) applyNoFramingHeaders(platform);
    return platform;
  }
  // 404 / 307 / 403 must be decided here: with cacheComponents a layout or page
  // can no longer change the status once the static shell is streaming (issue #18).
  // The admin gate runs first: /admin lives on the root host only and is never a tenant route.
  // Cookie effects of the manage token (slide or revoke) are collected by the gate and written on whichever
  // response is sent, so a subdomain rewrite keeps working.
  const effects: ResponseEffects = { cookies: [] };
  const gated =
    (await gateAdminRequest(request, session)) ??
    (await gateTenantRequest(request, session, effects));
  // Leaving /manage by a real navigation to another staff page revokes the manage token (spec 006 AC 3).
  if (shouldRevokeManage(request, rootDomain())) effects.cookies.push(revokeManageCookie());
  const response = session.apply(gated ?? routed);
  for (const { name, value, options } of effects.cookies)
    response.cookies.set(name, value, options);
  // The private links (`/book/<token>`, `/queue/<token>`): no Referer, no indexing, no caching (specs 004 AC 7,
  // 005 AC 4). The queue's entrance screen is public but not indexed.
  if (noFraming) applyNoFramingHeaders(response);
  if (isManageRequest(where)) response.headers.set("cache-control", "no-store");
  if (isPrivateLinkRequest(where)) applyPrivateLinkHeaders(response);
  else if (isQueueScreenRequest(where)) applyNoindexHeaders(response);
  return response;
}

export const config = {
  // Skip only Next internals, the favicon and the service worker script. Static-looking paths still go
  // through routeRequest so `/r/<other>/x.png` cannot bypass the /r guard. `/sw.js` is the one file that must
  // answer on every host (a tenant subdomain would rewrite it to `/r/<slug>/sw.js`, a 404): it is a public
  // static file with no tenant data.
  matcher: ["/((?!_next/|favicon\\.ico$|sw\\.js$).*)"],
};
