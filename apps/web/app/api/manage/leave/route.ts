import { NextResponse, type NextRequest } from "next/server";
import {
  REAUTH_COOKIES,
  reauthCookieOptions,
  shortenManageToken,
} from "@/lib/auth/reauth-token-core";
import { isSameOriginBeacon } from "@/lib/routing/same-origin";

/**
 * `pagehide` beacon of `/manage` (spec 006 AC 3, decision U16): the page that held the manage token is going
 * away. It does not clear the cookie but shortens the token to a few seconds (`shortenManageToken`), because
 * `pagehide` also fires on a reload and between full-page `/manage` loads, which must stay unlocked. A closed
 * tab locks seconds later; the 10-minute idle timeout stays the backstop.
 *
 * Same-origin only (`Sec-Fetch-Site` or `Origin` against `Host`): a cross-site page cannot make a visitor's
 * browser shorten the token (it could do no harm, but it would be a nuisance). It needs no session: the cookie
 * is the bearer, and the call can only weaken it. Always 204, so it reveals nothing. Not under the proxy's
 * tenant routing (`/api` is platform-level); the cookie is host-only on path `/`, so the browser sends it.
 */
export async function POST(request: NextRequest) {
  const res = new NextResponse(null, { status: 204, headers: { "cache-control": "no-store" } });
  if (!isSameOriginBeacon(request.headers)) return new NextResponse(null, { status: 403 });
  let shortened: string | null = null;
  try {
    shortened = shortenManageToken(request.cookies.get(REAUTH_COOKIES.manage.name)?.value);
  } catch {
    return res; // secret unusable: nothing to shorten
  }
  if (shortened)
    res.cookies.set(REAUTH_COOKIES.manage.name, shortened, reauthCookieOptions("manage"));
  return res;
}
