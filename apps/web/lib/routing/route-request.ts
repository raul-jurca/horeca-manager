import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { NOT_FOUND_PATH, decideRoute } from "@/lib/domain/tenant-host";

const DEFAULT_ROOT_DOMAIN = "localhost:3000";

/**
 * Root domain for subdomain resolution. Outside production it falls back to
 * localhost:3000. In production an unset ROOT_DOMAIN yields "" which disables
 * subdomain resolution (the path form `/r/<slug>` still works).
 */
function rootDomain(): string {
  const configured = process.env.ROOT_DOMAIN;
  if (configured) return configured;
  return process.env.NODE_ENV === "production" ? "" : DEFAULT_ROOT_DOMAIN;
}

/**
 * Tenant routing for a request. proxy.ts wraps this with the Supabase session
 * refresh (it builds the response here, then attaches refreshed cookies).
 *
 * - `/api/*` is never rewritten: route handlers are platform-level and derive
 *   the tenant themselves; the client's host is never trusted for that.
 * - 404s rewrite to NOT_FOUND_PATH (matches no route), so the root not-found
 *   page renders with status 404.
 */
export function routeRequest(request: NextRequest): NextResponse {
  const { pathname } = request.nextUrl;
  if (pathname === "/api" || pathname.startsWith("/api/")) return NextResponse.next();

  const decision = decideRoute({
    host: request.headers.get("host"),
    pathname,
    rootDomain: rootDomain(),
  });

  switch (decision.action) {
    case "rewrite": {
      const url = request.nextUrl.clone();
      url.pathname = decision.pathname;
      return NextResponse.rewrite(url);
    }
    case "notFound": {
      const url = request.nextUrl.clone();
      url.pathname = NOT_FOUND_PATH;
      return NextResponse.rewrite(url);
    }
    default:
      return NextResponse.next();
  }
}
