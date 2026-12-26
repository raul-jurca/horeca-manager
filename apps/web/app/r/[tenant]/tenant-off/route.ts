import { tenantSlugSchema } from "@repo/shared";
import { TENANT_STATE_HEADERS, tenantOffHtml } from "@/lib/routing/tenant-state-html";
import { cameThroughProxyRewrite } from "@/lib/routing/proxy-rewrite-mark";
import { staleTenantStateResponse } from "@/lib/routing/tenant-state-stale";
import { getTenantBySlug } from "@/lib/tenant/get-tenant";
import { isTenantDeactivated } from "@/lib/tenant/get-tenant-status";

// Internal target of proxy.ts for the staff areas of a deactivated restaurant (rewritten to, never linked): 403 with
// "<Restaurant> is deactivated on this platform" (spec 009 amendment 3, AC 9). A route handler, so the status is real
// (see `access-denied/route.ts`). The name is the public tenant name; nothing private.
async function respond(request: Request, { params }: RouteContext<"/r/[tenant]/tenant-off">) {
  const parsed = tenantSlugSchema.safeParse((await params).tenant);
  if (!parsed.success) return new Response("Not found", { status: 404 });
  // Only for a deactivated restaurant: a shared link to this internal path must not call an open restaurant closed.
  // A request the proxy rewrote here (marked; it strips any client-sent mark) is different: the proxy decided from its
  // 30-second cache, so an active restaurant means a reactivation inside that window. Answer 503 "try again", not 404
  // (issue #238). A failed read on a marked request is the same: the proxy already decided, never a 500 or a 404.
  const marked = cameThroughProxyRewrite(request);
  let deactivated: boolean;
  try {
    deactivated = await isTenantDeactivated(parsed.data);
  } catch (error) {
    if (!marked) throw error;
    deactivated = false;
  }
  if (!deactivated) {
    return marked ? staleTenantStateResponse() : new Response("Not found", { status: 404 });
  }
  const tenant = await getTenantBySlug(parsed.data);
  return new Response(tenantOffHtml({ restaurant: tenant.name }), {
    status: 403,
    headers: TENANT_STATE_HEADERS,
  });
}

export { respond as GET, respond as POST, respond as PUT, respond as PATCH, respond as DELETE };
