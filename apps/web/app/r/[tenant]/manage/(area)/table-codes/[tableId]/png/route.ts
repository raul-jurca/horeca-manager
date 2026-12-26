import { menuQrPng } from "@/lib/qr/menu-qr";
import { tableCodeDownload } from "@/lib/qr/table-code-download";

export async function GET(
  _request: Request,
  { params }: RouteContext<"/r/[tenant]/manage/table-codes/[tableId]/png">,
) {
  const { tenant, tableId } = await params;
  return tableCodeDownload(tenant, tableId, "png", menuQrPng, "image/png");
}
