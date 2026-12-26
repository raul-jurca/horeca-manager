import { tenantSlugSchema } from "@repo/shared";
import { TENANT_STATE_HEADERS, tenantOffHtml } from "@/lib/routing/tenant-state-html";
import { getTenantBySlug } from "@/lib/tenant/get-tenant";
import { isTenantDeactivated } from "@/lib/tenant/get-tenant-status";

// Internal target of proxy.ts for the staff areas of a deactivated restaurant (rewritten to, never linked): 403 with
// "<Restaurant> is deactivated on this platform" (spec 009 amendment 3, AC 9). A route handler, so the status is real
// (see `access-denied/route.ts`). The name is the public tenant name; nothing private.
async function respond(_request: Request, { params }: RouteContext<"/r/[tenant]/tenant-off">) {
  const parsed = tenantSlugSchema.safeParse((await params).tenant);
  if (!parsed.success) return new Response("Not found", { status: 404 });
  // Only for a deactivated restaurant: a shared link to this internal path must not call an open restaurant closed.
  if (!(await isTenantDeactivated(parsed.data))) return new Response("Not found", { status: 404 });
  const tenant = await getTenantBySlug(parsed.data);
  return new Response(tenantOffHtml({ restaurant: tenant.name }), {
    status: 403,
    headers: TENANT_STATE_HEADERS,
  });
}

export { respond as GET, respond as POST, respond as PUT, respond as PATCH, respond as DELETE };
