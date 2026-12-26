import "server-only";
import { notFound } from "next/navigation";
import { idSchema } from "@repo/shared";
import { requireManagePage } from "@/lib/auth/require-manage";
import { listTableCodes } from "@/lib/manage/table-codes";
import { canonicalUrl } from "@/lib/seo/canonical";

/** "Sala mare 4" -> "sala-mare-4"; a label with no letters or digits falls back to `table`. Safe in a header. */
export function fileSafeLabel(label: string): string {
  const safe = label
    .normalize("NFKD")
    .replace(/[^\x20-\x7e]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  return safe === "" ? "table" : safe;
}

/**
 * Shared by the SVG and PNG handlers of a table code (spec 008 AC 4). Like `qrDownload`, it authorises itself (owner or
 * manager, plan feature `guest_requests`, manage token: the proxy is a second layer) and builds the target from the
 * site origin, the route slug and the token the database holds for that table, never from the request. An unknown table
 * id, another restaurant's or a deleted one is a 404.
 */
export async function tableCodeDownload(
  slug: string,
  tableId: string,
  ext: "svg" | "png",
  render: (url: string) => Promise<string | Buffer>,
  contentType: string,
): Promise<Response> {
  const { tenant } = await requireManagePage(slug, "guest_requests", {
    next: "/manage/table-codes",
  });
  if (!idSchema.safeParse(tableId).success) notFound();
  const row = (await listTableCodes(tenant.id)).find((r) => r.table_id === tableId);
  if (!row) notFound();
  const body = await render(canonicalUrl(tenant.slug, `/t/${row.token}`));
  return new Response(typeof body === "string" ? body : new Uint8Array(body), {
    headers: {
      "content-type": contentType,
      "content-disposition": `attachment; filename="${tenant.slug}-table-${fileSafeLabel(row.label)}-qr.${ext}"`,
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
    },
  });
}
