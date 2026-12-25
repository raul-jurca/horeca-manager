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
 * unlock page (the cookie is cleared when the cause is the database session: ADR 0016): that is how a page restored from the back/forward cache or a hidden `<Activity>` after a revoke
 * learns that it must not show `/manage`. Every real use of the token still re-checks role, tenant and plan.
 * The session and the cookie are checked before the tenant lookup, so anonymous callers cost no query. 204 when
 * slid, 401 when not, 503 when the tenant lookup or the session touch itself failed (the client redirects only on 401, or when the
 * page is covered by a re-show check).
 */
export async function POST(request: NextRequest) {
  if (!isSameOriginBeacon(request.headers)) return new NextResponse(null, { status: 403 });
  const headers = { "cache-control": "no-store" };
  // 401 also drops the cookie: it is dead (the database no longer has the session), so it must not look valid.
  const gone = (clear = false) => {
    const res = new NextResponse(null, { status: 401, headers });
    if (clear)
      res.cookies.set(REAUTH_COOKIES.manage.name, "", {
        ...reauthCookieOptions("manage"),
        maxAge: 0,
      });
    return res;
  };
  const token = request.cookies.get(REAUTH_COOKIES.manage.name)?.value;
  const slug = tenantSlugSchema.safeParse(request.nextUrl.searchParams.get("tenant"));
  // Cheap checks first: no cookie or a bad slug never reaches Auth or the tenants table.
  if (!token || !slug.success) return gone();

  let who: { sub: string; sid: string };
  let supabase: Awaited<ReturnType<typeof createClient>>;
  try {
    supabase = await createClient();
    const { data } = await supabase.auth.getClaims();
    const sub = data?.claims?.sub;
    const sid = await currentSessionId(supabase);
    if (typeof sub !== "string" || !sub || !sid) return gone();
    who = { sub, sid };
  } catch {
    return gone();
  }

  // Only a caller with a session AND a manage cookie costs a tenant lookup. The tenant the page is for is
  // resolved here (never a tid from the client): the token must be bound to it.
  let tid: string | null;
  try {
    tid = await lookupTenantId(slug.data);
  } catch {
    // The lookup failed: neither yes nor no. 503 (not 401) so the client does not leave a page that may be fine.
    return new NextResponse(null, { status: 503, headers: { ...headers, "retry-after": "5" } });
  }
  if (!tid) return gone();

  let slid: string | null;
  try {
    slid = slideManageToken(token, { ...who, tid });
  } catch {
    return gone();
  }
  if (!slid) return gone();
  // The database session slides with the cookie (ADR 0016), and a session it no longer has ends the cookie too.
  // `manage_touch_session` never raises: an error here is a failed call (503), not an answer.
  const touched = await supabase.rpc("manage_touch_session", { p_tenant_id: tid }).then(
    (r) => r,
    () => ({ data: null, error: new Error("touch failed") }),
  );
  if (touched.error) {
    return new NextResponse(null, { status: 503, headers: { ...headers, "retry-after": "5" } });
  }
  if (touched.data !== true) return gone(true);
  const res = new NextResponse(null, { status: 204, headers });
  res.cookies.set(REAUTH_COOKIES.manage.name, slid, reauthCookieOptions("manage"));
  return res;
}
