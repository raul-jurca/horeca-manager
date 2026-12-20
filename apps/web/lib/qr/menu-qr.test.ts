import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { QR_PNG_WIDTH, menuQrPng, menuQrSvg } from "./menu-qr";

const url = "https://example.com/r/bistro/menu";

describe("menuQrSvg", () => {
  it("returns an SVG document in black on white", async () => {
    const svg = await menuQrSvg(url);
    expect(svg).toContain("<svg");
    expect(svg.toLowerCase()).toContain("#000000");
    expect(svg.toLowerCase()).toContain("#ffffff");
  });

  it.each(["javascript:alert(1)", "ftp://x.test", "not a url", ""])("rejects %s", async (bad) => {
    await expect(menuQrSvg(bad)).rejects.toThrow();
  });
});

describe("menuQrPng", () => {
  it("returns a PNG of at least 1024 px", async () => {
    const png = await menuQrPng(url);
    expect(png.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
    // IHDR width and height are big-endian uint32 at byte 16 and 20.
    expect(png.readUInt32BE(16)).toBeGreaterThanOrEqual(1024);
    expect(png.readUInt32BE(16)).toBe(QR_PNG_WIDTH);
    expect(png.readUInt32BE(20)).toBe(QR_PNG_WIDTH);
  });

  it("rejects a non-http URL", async () => {
    await expect(menuQrPng("data:text/html,hi")).rejects.toThrow();
  });
});
