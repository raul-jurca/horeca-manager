import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { idSchema, memberContextSchema } from "@repo/shared";
import { REAUTH_COOKIES, verifyReauthToken } from "@/lib/auth/reauth-token-core";
import { currentSessionId } from "@/lib/auth/session-id";
import { safeNext } from "@/lib/auth/safe-next";
import { closedTenantPath } from "@/lib/domain/closed-tenant";
import { MANAGE_UNLOCK_PATH, managePageOf, safeManageNext } from "@/lib/domain/manage-area";
import {
  featuresForPath,
  loginNextFor,
  publicFeaturesForPath,
  roleLanding,
  roleMayOpen,
  roleMayOpenPath,
  staffAreaOf,
} from "@/lib/domain/staff-areas";
import { NOT_FOUND_PATH, decideRoute, resolveTenantRoute } from "@/lib/domain/tenant-host";
import type { SessionRefresh } from "@/lib/supabase/proxy";
import { menuItemExists } from "@/lib/tenant/proxy-menu-item";
import { missingTenantFeature } from "@/lib/tenant/proxy-plan";
import { lookupTenant } from "@/lib/tenant/proxy-tenant";
import {
  isUserNavigation,
  revokeManageCookie,
  slideManageCookie,
  type ResponseEffects,
} from "./manage-token";
import { withProxyMark } from "./proxy-rewrite-mark";
import { isTopLevelNavigation } from "./real-navigation";
import { rootDomain } from "./route-request";
import { buildTenantHref } from "./tenant-path";

/** Tenant-relative route handler that answers 403 with the access-denied document. */
export const ACCESS_DENIED_SEGMENT = "access-denied";
/** Tenant-relative route handler that answers 403 with "Your access to <restaurant> is off" (spec 006 AC 26). */
export const ACCESS_OFF_SEGMENT = "access-off";
/**
 * Tenant-relative route handler that answers 403 with the "Not in your plan" document. The feature
 * key is a PATH segment (`/not-in-plan/<key>`), not a query: a route handler reached through a
 * rewrite sees the ORIGINAL request URL, so a rewritten `?feature=` never arrives (issue: locked
 * /pos answered a plain 404 in `next dev`). Route params do follow the rewrite.
 */
export const NOT_IN_PLAN_SEGMENT = "not-in-plan";
/** Tenant-relative route handler that answers 403: "<Restaurant> is deactivated on this platform" (spec 009 amendment 3, AC 9). */
export const TENANT_OFF_SEGMENT = "tenant-off";
/** Tenant-relative route handler that answers 503 "temporarily closed" for the public pages of a deactivated restaurant (AC 10). */
export const TENANT_CLOSED_SEGMENT = "tenant-closed";

/**
 * Pre-render gate for tenant requests (issue #18).
 *
 * With `cacheComponents` the prerendered shell is sent with status 200 before
 * any request-time check in a layout or page runs, so `notFound()`,
 * `redirect()` and `forbidden()` there cannot set a real status and the page
 * segment is streamed to unauthorized visitors. The only place that runs
 * before the response starts is the proxy, so it answers:
 *
 * - unknown tenant            -> 404 (rewrite to the not-found page)
 * - unknown / malformed / foreign
 *   menu item id              -> 404 (same rewrite; spec 002 AC 8)
 * - staff area, signed out    -> 307 to the tenant login, `?next=<path>`
 * - staff area, wrong role or
 *   not a member              -> 403 (rewrite to the access-denied route handler)
 * - deactivated tenant (spec 009 amendment 3), before anything else about the user:
 *     staff area (incl. /account)   -> 403 (rewrite to the tenant-off route handler; a /manage request also revokes
 *                                     the manage cookie), even for a member
 *     public path                   -> 503 (rewrite to the tenant-closed route handler), except the guest's private
 *                                     booking and queue links and the sign-in pages (`closedTenantPath`)
 * - staff area, member turned off -> 403 (rewrite to the access-off route handler, "Your access to <restaurant> is off")
 * - staff route whose plan
 *   feature is locked         -> 403 (rewrite to the not-in-plan route handler)
 * - /manage page (not /manage/unlock), no valid manage token -> 307 to /manage/unlock?next=... (a Server
 *   Action POST is answered by the action, `requireManage`: `reauth_required`). The token must be bound to
 *   THIS route's tenant id and user. A valid one is slid forward through `effects` (real navigations only,
 *   never a prefetch or an action POST: actions slide it themselves). The role check above runs first, so a demoted member
 *   gets the 403 and the token is revoked.
 *
 * Role and plan come from ONE `member_context` RPC per request, never cached:
 * not the 30 s tenant-id cache above (spec 013 AC 11).
 *
 * Returns null when the request needs no intervention (platform pages, /api,
 * invalid slugs, which `routeRequest` already 404s). Layouts and pages still
 * call `requireMember` (the server-side authority for data access; a layout guard
 * alone does not protect a page's own static output, so staff pages must not
 * prerender private content); this gate only
 * moves the same decision before streaming starts.
 */
export async function gateTenantRequest(
  request: NextRequest,
  session: Pick<SessionRefresh, "supabase" | "requestHeaders">,
  effects: ResponseEffects = { cookies: [] },
): Promise<NextResponse | null> {
  const { pathname } = request.nextUrl;
  if (pathname === "/api" || pathname.startsWith("/api/")) return null;

  const host = request.headers.get("host");
  const root = rootDomain();
  const route = resolveTenantRoute({ host, pathname, rootDomain: root });
  if (route.kind !== "tenant") return null;
  if (decideRoute({ host, pathname, rootDomain: root }).action === "notFound") return null;

  const { slug } = route;
  const init = { request: { headers: session.requestHeaders } };
  const relPath =
    route.source === "subdomain" ? pathname : pathname.slice(`/r/${slug}`.length) || "/";
  const area = staffAreaOf(relPath);

  let tenant: Awaited<ReturnType<typeof lookupTenant>>;
  try {
    tenant = await lookupTenant(slug);
  } catch {
    // Public pages decide for themselves; a staff area must not guess.
    return area ? unavailable() : null;
  }
  if (!tenant) {
    const url = request.nextUrl.clone();
    url.pathname = NOT_FOUND_PATH;
    return NextResponse.rewrite(url, init);
  }
  const tenantId = tenant.id;
  if (tenant.deactivated) {
    // Before `member_context`: even an active member of the deactivated restaurant gets this page, not "access denied".
    if (area) {
      if (area === "manage") effects.cookies.push(revokeManageCookie());
      return rewriteTo(request, init, `/r/${slug}/${TENANT_OFF_SEGMENT}`, { marked: true });
    }
    // A public Server Action (join the queue, book) is not a page: the 503 HTML would break the client's parse. The
    // action's own database call refuses a deactivated restaurant (QU010, RS011), and the form shows that.
    if (isServerActionRequest(request)) return null;
    return closedTenantPath(relPath) === "closed"
      ? rewriteTo(request, init, `/r/${slug}/${TENANT_CLOSED_SEGMENT}`, { marked: true })
      : null;
  }
  if (!area) {
    const locked = await publicFeatureGate(request, relPath, slug, tenantId, init);
    return locked ?? menuItemGate(request, relPath, tenantId, init);
  }

  const supabase = session.supabase;
  let userId: string | null = null;
  let sessionId: string | null = null;
  if (supabase) {
    // getUser() validates the token with Supabase Auth (getClaims() alone would
    // accept a revoked session until expiry).
    const { data, error } = await supabase.auth.getUser();
    if (data.user) {
      userId = data.user.id;
      sessionId = area === "manage" ? await currentSessionId(supabase) : null;
    } else if (error && (!error.status || error.status >= 500)) return unavailable();
  }

  if (!userId || !supabase) {
    return redirectToLogin({
      request,
      slug,
      host,
      root,
      next: safeNext(loginNextFor(relPath, request.nextUrl.search)),
    });
  }

  const { data, error } = await supabase
    .rpc("member_context", { p_tenant_id: tenantId })
    .maybeSingle();
  if (error) return unavailable();
  if (data == null) {
    // Not a member (or turned off, or removed): a manage token for this browser must not outlive that.
    if (area === "manage") effects.cookies.push(revokeManageCookie());
    // A restaurant deactivated within the 30-second cache window has no members either (`member_context` checks the
    // tenant). Ask again without the cache, so its staff meet the "deactivated" page and not "access denied". Only on
    // this refusal path; a failed lookup keeps the plain 403 (fail closed).
    if (await deactivatedNow(slug))
      return rewriteTo(request, init, `/r/${slug}/${TENANT_OFF_SEGMENT}`, { marked: true });
    // `member_context` has no row for a turned-off member either; only they get the "access is off" page.
    // The call reveals nothing about anyone else (it answers for the caller's own row). A failed call is the
    // plain 403 (fail closed).
    const off = await supabase.rpc("my_membership_off", { p_tenant_id: tenantId });
    const target = off.data === true ? ACCESS_OFF_SEGMENT : ACCESS_DENIED_SEGMENT;
    return rewriteTo(request, init, `/r/${slug}/${target}`);
  }
  const ctx = memberContextSchema.safeParse(data);
  if (!ctx.success) return unavailable(); // unknown role/plan/feature: do not guess
  if (!roleMayOpen(area, ctx.data.role)) {
    // Demoted or never allowed: whatever manage token the browser holds goes too.
    if (area === "manage") effects.cookies.push(revokeManageCookie());
    return rewriteTo(request, init, `/r/${slug}/${ACCESS_DENIED_SEGMENT}`);
  }
  // `roleRoutes` (kitchen opens /pos/kitchen and /pos/bar only): its root goes to its landing page, the rest is a 403.
  const landing = roleLanding(relPath, ctx.data.role);
  if (landing) return redirectToPath({ request, slug, host, root, path: landing });
  if (!roleMayOpenPath(relPath, ctx.data.role)) {
    return rewriteTo(request, init, `/r/${slug}/${ACCESS_DENIED_SEGMENT}`);
  }
  const locked = featuresForPath(relPath).find((f) => !ctx.data.features.includes(f));
  if (locked) {
    // A Server Action POST (`Next-Action` header) is answered by the action itself: it re-checks
    // session, role and feature (`runPosAction` / `requireFeatureResult`) and returns the PL001
    // result, which the client shows as "Not in your plan". The proxy's 403 HTML rewrite would make
    // that response unparseable ("Something went wrong"). The header is client-controlled, so it
    // grants nothing: only this FEATURE gate is skipped, after the auth and role gates above, and
    // the server guards stay the source of truth (ADR 0009). GET/HEAD and header-less POSTs stay gated.
    if (isServerActionRequest(request)) return null;
    return rewriteTo(request, init, `/r/${slug}/${NOT_IN_PLAN_SEGMENT}/${locked}`);
  }
  if (managePageOf(relPath) === "area") {
    let verified: ReturnType<typeof verifyReauthToken>;
    try {
      verified = verifyReauthToken(request.cookies.get(REAUTH_COOKIES.manage.name)?.value, {
        sub: userId,
        scope: "manage",
        tid: tenantId, // from the route, never from the cookie
        sid: sessionId ?? "", // empty never matches: no session id, no token
      });
    } catch {
      return unavailable(); // secret missing or too short in production: never open, never guess
    }
    if (!verified) {
      // The action answers for itself (`reauth_required`); a 307 would make its response unparseable.
      if (isServerActionRequest(request)) return null;
      const here = loginNextFor(relPath, request.nextUrl.search);
      return redirectToUnlock({ request, slug, host, root, next: safeManageNext(here) });
    }
    // Only a top-level page load slides here. Production strips Next's prefetch headers, so an RSC fetch of
    // /manage cannot be told from a prefetch (a /manage link prefetched from /pos would otherwise bring a
    // revoked token back): `ManageExit` slides the token on every client-side move inside /manage instead,
    // and a Server Action slides it itself (`requireManage`), so its own cookie writes (Close now) are not raced.
    if (isUserNavigation(request) && isTopLevelNavigation(request)) {
      effects.cookies.push(slideManageCookie(verified.refreshed));
    }
    // Only after the token: a visitor without one learns nothing about which orders exist.
    const missingOrder = await orderGate(request, relPath, supabase, tenantId, init);
    if (missingOrder) return missingOrder;
  }
  return null;
}

/** Whether the restaurant is deactivated right now (the cached answer skipped). False when the lookup fails. */
async function deactivatedNow(slug: string): Promise<boolean> {
  try {
    return (await lookupTenant(slug, { fresh: true }))?.deactivated === true;
  } catch {
    return false;
  }
}

const ORDER_TIMELINE_PATH = /^\/manage\/activity\/orders\/([^/]+)\/?$/;

/**
 * Real 404 for `/manage/activity/orders/<orderId>` when the id is not an order of this tenant (spec 006 amendment 1
 * AC 1, MG016). The page's own `notFound()` runs after the prerendered shell has been sent with 200 (see the note at
 * the top), so the existence check sits here. A malformed id never reaches the database. The lookup is the manager's own
 * (RLS) and scoped by the tenant resolved from the route; a failed lookup is a 503. The page and the definer still check
 * everything again.
 */
async function orderGate(
  request: NextRequest,
  relPath: string,
  supabase: NonNullable<SessionRefresh["supabase"]>,
  tenantId: string,
  init: { request: { headers: Headers } },
): Promise<NextResponse | null> {
  const match = ORDER_TIMELINE_PATH.exec(relPath);
  if (!match) return null;
  const id = match[1] ?? "";
  if (idSchema.safeParse(id).success) {
    const { data, error } = await supabase
      .from("orders")
      .select("id")
      .eq("tenant_id", tenantId)
      .eq("id", id)
      .maybeSingle();
    if (error) return unavailable();
    if (data) return null;
  }
  const url = request.nextUrl.clone();
  url.pathname = NOT_FOUND_PATH;
  return NextResponse.rewrite(url, init);
}

/**
 * `/book` needs the plan feature `reservations` for everyone, signed in or not (spec 004 AC 4): the
 * not-in-plan page. The plan is read fresh (no cache, spec 013 AC 11). A Server Action POST is answered
 * by the action, whose database function raises the same plan error. A failed lookup is a 503.
 */
async function publicFeatureGate(
  request: NextRequest,
  relPath: string,
  slug: string,
  tenantId: string,
  init: { request: { headers: Headers } },
): Promise<NextResponse | null> {
  const needed = publicFeaturesForPath(relPath);
  if (needed.length === 0 || isServerActionRequest(request)) return null;
  let missing: string | null;
  try {
    missing = await missingTenantFeature(tenantId, needed);
  } catch {
    return unavailable();
  }
  if (!missing) return null;
  return rewriteTo(request, init, `/r/${slug}/${NOT_IN_PLAN_SEGMENT}/${missing}`);
}

function isServerActionRequest(request: NextRequest): boolean {
  return request.method === "POST" && request.headers.has("next-action");
}

function rewriteTo(
  request: NextRequest,
  init: { request: { headers: Headers } },
  pathname: string,
  { marked = false }: { marked?: boolean } = {},
): NextResponse {
  const url = request.nextUrl.clone();
  url.pathname = pathname;
  url.search = "";
  // `marked`: the rewrite to `tenant-closed` / `tenant-off` says so (issue #238), so the route renders its page even
  // when the cached state it came from is already stale. The headers were stripped of any client-sent mark first.
  return NextResponse.rewrite(
    url,
    marked ? { request: { headers: withProxyMark(init.request.headers) } } : init,
  );
}

const MENU_ITEM_PATH = /^\/menu\/([^/]+)\/?$/;

/**
 * 404 for `/menu/<itemId>` when the id is not an item of this tenant. Only that
 * route shape is checked. A malformed id never reaches the database. The lookup
 * is scoped by the tenant resolved from the route. A failed lookup is a 503.
 */
async function menuItemGate(
  request: NextRequest,
  relPath: string,
  tenantId: string,
  init: { request: { headers: Headers } },
): Promise<NextResponse | null> {
  const match = MENU_ITEM_PATH.exec(relPath);
  if (!match) return null;
  const id = match[1] ?? "";
  // Lowercase only: the page matches ids exactly, so an uppercase uuid is not found there either.
  const valid = idSchema.safeParse(id).success && id === id.toLowerCase();
  if (valid) {
    try {
      if (await menuItemExists(tenantId, id)) return null;
    } catch {
      return unavailable();
    }
  }
  const url = request.nextUrl.clone();
  url.pathname = NOT_FOUND_PATH;
  return NextResponse.rewrite(url, init);
}

/**
 * Origin the visitor used. The proxy's `nextUrl.host` is the server's own
 * listen host, not the tenant subdomain, and a redirect must stay on the host
 * the visitor used (cookies are host-only). The Host header is only echoed back
 * into a `no-store` redirect Location, never used to pick the tenant; values
 * that are not a plain host[:port] fall back to `nextUrl`.
 */
export function requestOrigin(request: Pick<Request, "headers" | "url">): string {
  const url = new URL(request.url);
  const host = request.headers.get("host");
  const forwarded = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
  const protocol = forwarded === "https" || forwarded === "http" ? forwarded : undefined;
  const scheme = protocol ?? url.protocol.replace(/:$/, "");
  if (host && /^[a-z0-9.-]+(?::\d{1,5})?$/i.test(host)) return `${scheme}://${host}`;
  return url.origin;
}

/**
 * 307 to the tenant login, on the same host the visitor used (subdomain or path
 * form). Proxy responses need an absolute Location (a relative one makes Next
 * throw ERR_INVALID_URL).
 */
export function redirectToLogin(opts: {
  request: NextRequest;
  slug: string;
  host: string | null;
  root: string;
  next: string | null;
}): NextResponse {
  const path = buildTenantHref({
    slug: opts.slug,
    path: "/login",
    host: opts.host,
    rootDomain: opts.root,
  });
  const url = new URL(path, requestOrigin(opts.request));
  // URLSearchParams encodes exactly once: "/manage" -> "next=%2Fmanage".
  if (opts.next) url.searchParams.set("next", opts.next);
  const response = NextResponse.redirect(url, 307);
  response.headers.set("cache-control", "no-store");
  return response;
}

/** 307 to a tenant-relative path, on the same host form the visitor used. */
export function redirectToPath(opts: {
  request: NextRequest;
  slug: string;
  host: string | null;
  root: string;
  path: string;
}): NextResponse {
  const href = buildTenantHref({
    slug: opts.slug,
    path: opts.path,
    host: opts.host,
    rootDomain: opts.root,
  });
  const response = NextResponse.redirect(new URL(href, requestOrigin(opts.request)), 307);
  response.headers.set("cache-control", "no-store");
  return response;
}

/** 307 to the manage re-auth form (`/manage/unlock`), same host form as the visitor used. */
export function redirectToUnlock(opts: {
  request: NextRequest;
  slug: string;
  host: string | null;
  root: string;
  next: string | null;
}): NextResponse {
  const path = buildTenantHref({
    slug: opts.slug,
    path: MANAGE_UNLOCK_PATH,
    host: opts.host,
    rootDomain: opts.root,
  });
  const url = new URL(path, requestOrigin(opts.request));
  if (opts.next) url.searchParams.set("next", opts.next);
  const response = NextResponse.redirect(url, 307);
  response.headers.set("cache-control", "no-store");
  return response;
}

export function unavailable(): NextResponse {
  return new NextResponse("Service temporarily unavailable", {
    status: 503,
    headers: { "cache-control": "no-store", "retry-after": "5" },
  });
}
