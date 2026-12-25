import { NextResponse, type NextRequest } from "next/server";
import {
  REAUTH_COOKIES,
  reauthCookieOptions,
  slideManageToken,
} from "@/lib/auth/reauth-token-core";
import { isSameOriginBeacon } from "@/lib/routing/same-origin";

/**
 * `/manage` page mounted (`ManageExit`): slide the token back to the full idle window. It undoes the
 * `/api/manage/leave` beacon that the PREVIOUS page sent on `pagehide` when this page came from a reload or a
 * full load of another `/manage` page (that beacon reaches the server after the new page's response, so it
 * shortens the fresh token). A closed tab never calls this and locks after the grace.
 *
 * Same-origin only; a valid token only (a lapsed one cannot be revived); no session needed because it
 * grants nothing: the proxy slides a valid token on every navigation anyway, and every use of the token
 * re-checks user, tenant, role and plan. Always 204.
 */
export async function POST(request: NextRequest) {
  if (!isSameOriginBeacon(request.headers)) return new NextResponse(null, { status: 403 });
  const res = new NextResponse(null, { status: 204, headers: { "cache-control": "no-store" } });
  let slid: string | null = null;
  try {
    slid = slideManageToken(request.cookies.get(REAUTH_COOKIES.manage.name)?.value);
  } catch {
    return res;
  }
  if (slid) res.cookies.set(REAUTH_COOKIES.manage.name, slid, reauthCookieOptions("manage"));
  return res;
}
