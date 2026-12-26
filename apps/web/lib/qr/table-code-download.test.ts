import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ requireManagePage: vi.fn(), list: vi.fn() }));

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
}));
vi.mock("@/lib/auth/require-manage", () => ({ requireManagePage: m.requireManagePage }));
vi.mock("@/lib/manage/table-codes", () => ({ listTableCodes: m.list }));

import { menuQrSvg } from "./menu-qr";
import { fileSafeLabel, tableCodeDownload } from "./table-code-download";

const tenant = { id: "11111111-1111-4111-8111-111111111111", slug: "bistro", name: "Bistro" };
const TABLE = "22222222-2222-4222-8222-222222222222";
const TOKEN = "AbCdEfGhIjKlMnOpQrStUv";

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://example.com");
  m.requireManagePage.mockResolvedValue({ tenant });
  m.list.mockResolvedValue([{ table_id: TABLE, label: "Sala 4", token: TOKEN }]);
});

describe("tableCodeDownload (spec 008 AC 4)", () => {
  it("serves the code of the table as an attachment, uncached, built from the site origin and the token", async () => {
    const res = await tableCodeDownload("bistro", TABLE, "svg", menuQrSvg, "image/svg+xml");
    expect(res.headers.get("content-disposition")).toBe(
      'attachment; filename="bistro-table-sala-4-qr.svg"',
    );
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(await res.text()).toBe(await menuQrSvg(`https://example.com/r/bistro/t/${TOKEN}`));
  });

  it("needs the plan feature guest_requests and the manage token, for the route slug", async () => {
    await tableCodeDownload("bistro", TABLE, "svg", menuQrSvg, "image/svg+xml");
    expect(m.requireManagePage).toHaveBeenCalledWith("bistro", "guest_requests", {
      next: "/manage/table-codes",
    });
    expect(m.list).toHaveBeenCalledWith(tenant.id);
  });

  it("is a 404 for a table that is not on the list, and for a malformed id (no database call)", async () => {
    await expect(
      tableCodeDownload("bistro", "33333333-3333-4333-8333-333333333333", "svg", menuQrSvg, "x"),
    ).rejects.toThrow("NEXT_NOT_FOUND");
    m.list.mockClear();
    await expect(tableCodeDownload("bistro", "nope", "svg", menuQrSvg, "x")).rejects.toThrow(
      "NEXT_NOT_FOUND",
    );
    expect(m.list).not.toHaveBeenCalled();
  });

  it("does not render for someone the guard refuses", async () => {
    m.requireManagePage.mockRejectedValue(new Error("FORBIDDEN"));
    await expect(tableCodeDownload("bistro", TABLE, "svg", menuQrSvg, "x")).rejects.toThrow(
      "FORBIDDEN",
    );
    expect(m.list).not.toHaveBeenCalled();
  });
});

describe("fileSafeLabel", () => {
  it.each([
    ["Sala 4", "sala-4"],
    ["S2", "s2"],
    ["Terasă / 7", "terasa-7"],
    ['"><script>', "script"],
    ["   ", "table"],
    ["日本", "table"],
  ])("%j -> %s", (label, out) => expect(fileSafeLabel(label)).toBe(out));
});
