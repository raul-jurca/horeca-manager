import { NextResponse, type NextRequest } from "next/server";
import {
  REAUTH_COOKIES,
  reauthCookieOptions,
  slideManageToken,
} from "@/lib/auth/reauth-token-core";
import { currentSessionId } from "@/lib/auth/session-id";
import { tenantSlugSchema } from "@repo/shared";
import { lookupTenantId } from "@/lib/tenant/proxy-tenant";
import { isSameOriginBeacon } from "@/lib/routing/same-origin";
import { createClient } from "@/lib/supabase/server";

/**
 * `/manage` page mounted or shown again (`ManageExit`): slide the token back to the full idle window, or say
 * that it is gone. It undoes the `/api/manage/leave` beacon that the PREVIOUS page sent on `pagehide` when this
 * page came from a reload or a full load of another `/manage` page (that beacon reaches the server after the
 * new page's response, so it shortens the fresh token). A closed tab never calls this and locks after the grace.
 *
 * Same-origin only. The page sends its tenant slug (`?tenant=`), resolved here to an id. A token slides only if it
 * is valid AND belongs to the session user (`sub` equals the session's user id, `sid` its session id) and that tenant (`tid`; `getClaims` checks the JWT locally, which is enough because a
 * token for someone else's session can never match). Otherwise it answers 401 and the client leaves for the
 * unlock page: that is how a page restored from the back/forward cache or a hidden `<Activity>` after a revoke
 * learns that it must not show `/manage`. Every real use of the token still re-checks role, tenant and plan.
 * 204 when slid, 401 when not.
 */
export async function POST(request: NextRequest) {
  if (!isSameOriginBeacon(request.headers)) return new NextResponse(null, { status: 403 });
  const headers = { "cache-control": "no-store" };
  let slid: string | null = null;
  try {
    const supabase = await createClient();
    // The tenant the page is for, resolved here (never a tid from the client): the token must be bound to it.
    const slug = tenantSlugSchema.safeParse(request.nextUrl.searchParams.get("tenant"));
    const tid = slug.success ? await lookupTenantId(slug.data) : null;
    if (!tid) return new NextResponse(null, { status: 401, headers });
    const { data } = await supabase.auth.getClaims();
    const sub = data?.claims?.sub;
    const sid = await currentSessionId(supabase);
    if (typeof sub === "string" && sub && sid) {
      slid = slideManageToken(request.cookies.get(REAUTH_COOKIES.manage.name)?.value, {
        sub,
        sid,
        tid,
      });
    }
  } catch {
    return new NextResponse(null, { status: 401, headers });
  }
  if (!slid) return new NextResponse(null, { status: 401, headers });
  const res = new NextResponse(null, { status: 204, headers });
  res.cookies.set(REAUTH_COOKIES.manage.name, slid, reauthCookieOptions("manage"));
  return res;
}
