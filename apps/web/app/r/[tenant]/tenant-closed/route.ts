import { tenantSlugSchema } from "@repo/shared";
import {
  TENANT_CLOSED_RETRY_AFTER,
  TENANT_STATE_HEADERS,
  tenantClosedHtml,
} from "@/lib/routing/tenant-state-html";
import { getTenantBySlug } from "@/lib/tenant/get-tenant";
import { isTenantDeactivated } from "@/lib/tenant/get-tenant-status";

// Internal target of proxy.ts for every public path of a deactivated restaurant except the guests' private links
// (rewritten to, never linked): 503 with `Retry-After: 86400`, so a search engine keeps the page as a temporary outage
// (spec 009 amendment 3, AC 10). `no-store` and `X-Robots-Tag: noindex` keep it out of every cache and index, the
// service worker's included. The name is the only tenant data on the page.
async function respond(_request: Request, { params }: RouteContext<"/r/[tenant]/tenant-closed">) {
  const parsed = tenantSlugSchema.safeParse((await params).tenant);
  if (!parsed.success) return new Response("Not found", { status: 404 });
  // Only for a deactivated restaurant: a shared link to this internal path must not call an open restaurant closed.
  if (!(await isTenantDeactivated(parsed.data))) return new Response("Not found", { status: 404 });
  const tenant = await getTenantBySlug(parsed.data);
  return new Response(tenantClosedHtml({ restaurant: tenant.name }), {
    status: 503,
    headers: { ...TENANT_STATE_HEADERS, "retry-after": TENANT_CLOSED_RETRY_AFTER },
  });
}

export { respond as GET, respond as POST, respond as PUT, respond as PATCH, respond as DELETE };
