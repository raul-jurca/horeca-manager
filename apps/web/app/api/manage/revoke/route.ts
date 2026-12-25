import { NextResponse, type NextRequest } from "next/server";
import { REAUTH_COOKIES, reauthCookieOptions } from "@/lib/auth/reauth-token-core";
import { isNotCrossOrigin } from "@/lib/routing/same-origin";
import { createClient } from "@/lib/supabase/server";

/**
 * Client exit of `/manage` (spec 006 AC 3, decision U16): `ManageExit` calls it when the user left `/manage`
 * by a client-side navigation (to `/pos`, `/account`), which the proxy cannot tell from a prefetch. Clears the
 * manage cookie at once. A route handler and not a Server Action on purpose: an action is only found by the
 * routes whose bundle includes it, and this call is made from the page the user just arrived on.
 *
 * Also ends the database sessions of this Auth session (`manage_close_my_sessions`, ADR 0016), best effort: the
 * call acts only on the caller's own JWT session.
 *
 * Same-origin only (`Sec-Fetch-Site` or `Origin` against `Host`), no session needed for the cookie (it is the bearer
 * and the call only removes it). Always 204 with the cookie expired, so it reveals nothing.
 */
export async function POST(request: NextRequest) {
  if (!isNotCrossOrigin(request.headers)) return new NextResponse(null, { status: 403 });
  const res = new NextResponse(null, { status: 204, headers: { "cache-control": "no-store" } });
  res.cookies.set(REAUTH_COOKIES.manage.name, "", { ...reauthCookieOptions("manage"), maxAge: 0 });
  try {
    // Every manage session of THIS Auth session, in any restaurant: there is one cookie, so unlocking another
    // restaurant replaced this one's token, and an invalid token names no tenant at all.
    await (await createClient()).rpc("manage_close_my_sessions", { p_all: false });
  } catch {
    // best effort: the cookie is gone either way and the database's idle limit is the backstop
  }
  return res;
}
