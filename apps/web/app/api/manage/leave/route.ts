import { NextResponse, type NextRequest } from "next/server";
import {
  REAUTH_COOKIES,
  manageTokenTenant,
  reauthCookieOptions,
  shortenManageToken,
} from "@/lib/auth/reauth-token-core";
import { isNotCrossOrigin } from "@/lib/routing/same-origin";
import { createClient } from "@/lib/supabase/server";

/**
 * `pagehide` beacon of `/manage` (spec 006 AC 3, decision U16): the page that held the manage token is going
 * away. It does not clear the cookie but shortens the token to a few seconds (`shortenManageToken`), because
 * `pagehide` also fires on a reload and between full-page `/manage` loads, which must stay unlocked. A closed
 * tab locks seconds later; the 10-minute idle timeout stays the backstop.
 *
 * The database session (ADR 0016) gets the same treatment, so it never outlives the cookie: `manage_leave_session`
 * moves its idle clock back so it ends `LEAVE_GRACE_MS` from now, and the stay call (`manage_touch_session`) of a
 * reload's new page slides it back to the full window. It does NOT close it: a reload would then lock. The tenant is
 * the one inside the (valid, signed) token; the database call acts only on the caller's own JWT session.
 *
 * Same-origin only (`Sec-Fetch-Site` or `Origin` against `Host`): a cross-site page cannot make a visitor's
 * browser shorten the token (it could do no harm, but it would be a nuisance). It needs no session: the cookie
 * is the bearer, and the call can only weaken it. Always 204, so it reveals nothing. Not under the proxy's
 * tenant routing (`/api` is platform-level); the cookie is host-only on path `/`, so the browser sends it.
 */
export async function POST(request: NextRequest) {
  const res = new NextResponse(null, { status: 204, headers: { "cache-control": "no-store" } });
  if (!isNotCrossOrigin(request.headers)) return new NextResponse(null, { status: 403 });
  const token = request.cookies.get(REAUTH_COOKIES.manage.name)?.value;
  let shortened: string | null = null;
  let tenantId: string | null = null;
  try {
    shortened = shortenManageToken(token);
    tenantId = manageTokenTenant(token);
  } catch {
    return res; // secret unusable: nothing to shorten
  }
  if (shortened)
    res.cookies.set(REAUTH_COOKIES.manage.name, shortened, reauthCookieOptions("manage"));
  if (tenantId) {
    try {
      await (await createClient()).rpc("manage_leave_session", { p_tenant_id: tenantId });
    } catch {
      // best effort: the database's own 10-minute idle limit is the backstop
    }
  }
  return res;
}
