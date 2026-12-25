import { menuQrSvg } from "@/lib/qr/menu-qr";
import { qrDownload } from "@/lib/qr/qr-download";

export async function GET(
  _request: Request,
  { params }: RouteContext<"/r/[tenant]/manage/qr/svg">,
) {
  const { tenant } = await params;
  return qrDownload(tenant, "svg", menuQrSvg, "image/svg+xml; charset=utf-8");
}
