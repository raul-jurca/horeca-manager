import { menuQrPng } from "@/lib/qr/menu-qr";
import { qrDownload } from "@/lib/qr/qr-download";

export async function GET(
  _request: Request,
  { params }: RouteContext<"/r/[tenant]/manage/qr/png">,
) {
  const { tenant } = await params;
  return qrDownload(tenant, "png", menuQrPng, "image/png");
}
