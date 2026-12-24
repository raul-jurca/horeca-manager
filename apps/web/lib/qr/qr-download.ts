import "server-only";
import { areaRoles } from "@/lib/domain/staff-areas";
import { requireFeature } from "@/lib/plans/require-feature";
import { canonicalUrl } from "@/lib/seo/canonical";

/**
 * Shared by the SVG and PNG handlers. Authorises itself (the proxy gate is a
 * second layer, not the only one), and builds the target from the site origin
 * plus the route slug, never from request headers or the query string.
 * Auth failures surface as 404/307/403 through notFound/redirect/forbidden.
 */
export async function qrDownload(
  slug: string,
  ext: "svg" | "png",
  render: (url: string) => Promise<string | Buffer>,
  contentType: string,
): Promise<Response> {
  const { tenant } = await requireFeature(slug, "menu_admin", areaRoles("manage"), {
    next: "/manage/qr",
  });
  const body = await render(canonicalUrl(tenant.slug, "/menu"));
  return new Response(typeof body === "string" ? body : new Uint8Array(body), {
    headers: {
      "content-type": contentType,
      "content-disposition": `attachment; filename="${tenant.slug}-menu-qr.${ext}"`,
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
    },
  });
}
