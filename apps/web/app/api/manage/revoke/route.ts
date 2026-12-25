import { NextResponse, type NextRequest } from "next/server";
import { REAUTH_COOKIES, reauthCookieOptions } from "@/lib/auth/reauth-token-core";
import { isSameOriginBeacon } from "@/lib/routing/same-origin";

/**
 * Client exit of `/manage` (spec 006 AC 3, decision U16): `ManageExit` calls it when the user left `/manage`
 * by a client-side navigation (to `/pos`, `/account`), which the proxy cannot tell from a prefetch. Clears the
 * manage cookie at once. A route handler and not a Server Action on purpose: an action is only found by the
 * routes whose bundle includes it, and this call is made from the page the user just arrived on.
 *
 * Same-origin only (`Sec-Fetch-Site` or `Origin` against `Host`), no session needed (the cookie is the bearer
 * and the call only removes it). Always 204 with the cookie expired, so it reveals nothing.
 */
export async function POST(request: NextRequest) {
  if (!isSameOriginBeacon(request.headers)) return new NextResponse(null, { status: 403 });
  const res = new NextResponse(null, { status: 204, headers: { "cache-control": "no-store" } });
  res.cookies.set(REAUTH_COOKIES.manage.name, "", { ...reauthCookieOptions("manage"), maxAge: 0 });
  return res;
}
