import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { decideRoute } from "@/lib/domain/tenant-host";

const DEFAULT_ROOT_DOMAIN = "localhost:3000";

/**
 * Tenant routing. T5 adds the Supabase session refresh: build the response
 * from `routeRequest(request)` and attach refreshed cookies to it.
 */
export function routeRequest(request: NextRequest): NextResponse {
  const decision = decideRoute({
    host: request.headers.get("host"),
    pathname: request.nextUrl.pathname,
    rootDomain: process.env.ROOT_DOMAIN || DEFAULT_ROOT_DOMAIN,
  });

  switch (decision.action) {
    case "rewrite": {
      const url = request.nextUrl.clone();
      url.pathname = decision.pathname;
      return NextResponse.rewrite(url);
    }
    case "notFound":
      return new NextResponse(null, { status: 404 });
    default:
      return NextResponse.next();
  }
}

export function proxy(request: NextRequest): NextResponse {
  if (process.env.NODE_ENV === "production" && !process.env.ROOT_DOMAIN) {
    console.warn("ROOT_DOMAIN is not set: tenant subdomains will not resolve.");
  }
  return routeRequest(request);
}

export const config = {
  // Skip Next internals, the favicon and known static asset types only.
  // Do NOT skip every dotted path: that would bypass the /r/ guard on subdomains.
  matcher: [
    "/((?!_next/|favicon\\.ico$|.*\\.(?:svg|png|jpe?g|gif|webp|avif|ico|css|js|map|txt|xml|woff2?|webmanifest)$).*)",
  ],
};
