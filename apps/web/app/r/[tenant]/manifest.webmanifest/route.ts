import { tenantSlugSchema } from "@repo/shared";
import { MANIFEST_CONTENT_TYPE, staffManifest } from "@/lib/pwa/manifest";
import { tenantHref } from "@/lib/routing/tenant-path.server";
import { getTenantBySlug } from "@/lib/tenant/get-tenant";
import { isTenantDeactivated } from "@/lib/tenant/get-tenant-status";

// The staff app's manifest (spec 007 AC 26): `/r/<tenant>/manifest.webmanifest`, or `/manifest.webmanifest` on the
// tenant's subdomain (the proxy rewrites it). It holds the restaurant's public name and generic icons, nothing private,
// so it needs no sign-in (a browser fetches a manifest without credentials). An unknown or deactivated restaurant is
// a 404, and the proxy lets a deactivated restaurant's request reach here for that (`closedTenantPath`).
export async function GET(
  _request: Request,
  { params }: RouteContext<"/r/[tenant]/manifest.webmanifest">,
) {
  const slug = tenantSlugSchema.safeParse((await params).tenant);
  if (!slug.success) return new Response("Not found", { status: 404 });
  if (await isTenantDeactivated(slug.data)) return new Response("Not found", { status: 404 });
  const tenant = await getTenantBySlug(slug.data); // 404 for an unknown slug
  const [posHref, baseHref] = await Promise.all([
    tenantHref(slug.data, "/pos"),
    tenantHref(slug.data, "/"),
  ]);
  return new Response(
    JSON.stringify(staffManifest({ restaurantName: tenant.name, posHref, baseHref })),
    {
      headers: {
        "content-type": MANIFEST_CONTENT_TYPE,
        "cache-control": "public, max-age=3600",
      },
    },
  );
}
