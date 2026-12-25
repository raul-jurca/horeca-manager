import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { NOT_FOUND_PATH, decideRoute } from "@/lib/domain/tenant-host";
import { isPlatformPath } from "./auth-path";

const DEFAULT_ROOT_DOMAIN = "localhost:3000";

/**
 * Root domain for subdomain resolution. Outside production it falls back to
 * localhost:3000. In production an unset ROOT_DOMAIN yields "" which disables
 * subdomain resolution (the path form `/r/<slug>` still works).
 */
export function rootDomain(): string {
  const configured = process.env.ROOT_DOMAIN;
  if (configured) return configured;
  return process.env.NODE_ENV === "production" ? "" : DEFAULT_ROOT_DOMAIN;
}

/**
 * Tenant routing for a request. proxy.ts refreshes the Supabase session first
 * and passes the resulting `requestHeaders` here, so the downstream render
 * sees the refreshed cookies (for `next` and `rewrite` alike). Defaults to the
 * incoming request headers.
 *
 * - `/api/*` is never rewritten: route handlers are platform-level and derive
 *   the tenant themselves; the client's host is never trusted for that.
 * - `/auth/confirm` and `/auth/reset` pass through on every host (spec 010 N4): never tenant-rewritten.
 * - 404s rewrite to NOT_FOUND_PATH (matches no route), so the root not-found
 *   page renders with status 404.
 */
export function routeRequest(
  request: NextRequest,
  requestHeaders: Headers = request.headers,
): NextResponse {
  const init = { request: { headers: requestHeaders } };
  const { pathname } = request.nextUrl;
  if (pathname === "/api" || pathname.startsWith("/api/")) return NextResponse.next(init);
  if (isPlatformPath(pathname)) return NextResponse.next(init);

  const decision = decideRoute({
    host: request.headers.get("host"),
    pathname,
    rootDomain: rootDomain(),
  });

  switch (decision.action) {
    case "rewrite": {
      const url = request.nextUrl.clone();
      url.pathname = decision.pathname;
      return NextResponse.rewrite(url, init);
    }
    case "notFound": {
      const url = request.nextUrl.clone();
      url.pathname = NOT_FOUND_PATH;
      return NextResponse.rewrite(url, init);
    }
    default:
      return NextResponse.next(init);
  }
}
