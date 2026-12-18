import type { NextRequest } from "next/server";
import { routeRequest } from "@/lib/routing/route-request";

let warnedMissingRoot = false;

export function proxy(request: NextRequest) {
  if (process.env.NODE_ENV === "production" && !process.env.ROOT_DOMAIN && !warnedMissingRoot) {
    warnedMissingRoot = true;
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
