import { menuQrSvg } from "@/lib/qr/menu-qr";
import { tableCodeDownload } from "@/lib/qr/table-code-download";

export async function GET(
  _request: Request,
  { params }: RouteContext<"/r/[tenant]/manage/table-codes/[tableId]/svg">,
) {
  const { tenant, tableId } = await params;
  return tableCodeDownload(tenant, tableId, "svg", menuQrSvg, "image/svg+xml; charset=utf-8");
}
