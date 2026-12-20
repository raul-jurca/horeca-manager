import "server-only";
import QRCode from "qrcode";

export const QR_PNG_WIDTH = 1024;

// Literal black on white, not design tokens: scanners need maximum contrast
// and a light background, and a dark theme must never invert the code.
const options = {
  errorCorrectionLevel: "M",
  margin: 4, // the quiet zone the QR spec requires
  color: { dark: "#000000", light: "#ffffff" },
} as const;

function assertUrl(url: string): void {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error("QR target must be an absolute URL");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("QR target must be an http(s) URL");
  }
}

/** QR code for `url` as an SVG document string. Generated locally, no network call. */
export async function menuQrSvg(url: string): Promise<string> {
  assertUrl(url);
  return QRCode.toString(url, { ...options, type: "svg" });
}

/** QR code for `url` as a PNG, `QR_PNG_WIDTH` px square. */
export async function menuQrPng(url: string): Promise<Buffer> {
  assertUrl(url);
  return QRCode.toBuffer(url, { ...options, type: "png", width: QR_PNG_WIDTH });
}
