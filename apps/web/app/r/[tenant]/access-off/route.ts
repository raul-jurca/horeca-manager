import { tenantSlugSchema } from "@repo/shared";
import { accessOffHtml } from "@/lib/routing/access-off-html";
import { tenantHref } from "@/lib/routing/tenant-path.server";
import { getTenantBySlug } from "@/lib/tenant/get-tenant";

// Internal target of proxy.ts for a turned-off member (rewritten to, never linked). A route handler, so the
// status is a real 403 (see `access-denied/route.ts`). The name is the public tenant name; nothing private.
async function respond(_request: Request, { params }: RouteContext<"/r/[tenant]/access-off">) {
  const parsed = tenantSlugSchema.safeParse((await params).tenant);
  if (!parsed.success) return new Response("Not found", { status: 404 });
  const tenant = await getTenantBySlug(parsed.data);
  const html = accessOffHtml({
    restaurant: tenant.name,
    home: await tenantHref(tenant.slug, "/"),
    login: await tenantHref(tenant.slug, "/login"),
  });
  return new Response(html, {
    status: 403,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "x-robots-tag": "noindex",
    },
  });
}

export { respond as GET, respond as POST, respond as PUT, respond as PATCH, respond as DELETE };
