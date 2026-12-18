import type { NextRequest } from "next/server";
import { routeRequest } from "@/lib/routing/route-request";
import { refreshSession } from "@/lib/supabase/proxy";

let warnedMissingRoot = false;

export async function proxy(request: NextRequest) {
  if (process.env.NODE_ENV === "production" && !process.env.ROOT_DOMAIN && !warnedMissingRoot) {
    warnedMissingRoot = true;
    console.warn("ROOT_DOMAIN is not set: tenant subdomains will not resolve.");
  }
  // Refresh first so the same request's render sees the new cookies, then route.
  const session = await refreshSession(request);
  return session.apply(routeRequest(request, session.requestHeaders));
}

export const config = {
  // Skip only Next internals and the favicon. Static-looking paths still go
  // through routeRequest so `/r/<other>/x.png` cannot bypass the /r guard.
  matcher: ["/((?!_next/|favicon\.ico$).*)"],
};
