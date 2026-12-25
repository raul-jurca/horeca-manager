import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  requireManagePage: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth/require-manage", () => ({ requireManagePage: m.requireManagePage }));

import { menuQrSvg } from "@/lib/qr/menu-qr";
import { GET as getPng } from "@/app/r/[tenant]/manage/(area)/qr/png/route";
import { GET as getSvg } from "@/app/r/[tenant]/manage/(area)/qr/svg/route";

const tenant = { id: "11111111-1111-4111-8111-111111111111", slug: "bistro", name: "Bistro" };
const ctx = (slug: string) => ({ params: Promise.resolve({ tenant: slug }) }) as never;
const req = (url = "https://evil.test/x?url=https://evil.test") =>
  new Request(url, { headers: { host: "evil.test", "x-forwarded-host": "evil.test" } });

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://example.com");
  m.requireManagePage.mockResolvedValue({
    tenant,
    role: "manager",
    user: { id: "u" },
    features: ["menu_admin"],
  });
});

describe("QR download handlers", () => {
  it("serves the SVG as an attachment, uncached", async () => {
    const res = await getSvg(req(), ctx("bistro"));
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toMatch(/^image\/svg\+xml/);
    expect(res.headers.get("content-disposition")).toBe(
      'attachment; filename="bistro-menu-qr.svg"',
    );
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(await res.text()).toContain("<svg");
  });

  it("serves the PNG as an attachment, uncached", async () => {
    const res = await getPng(req(), ctx("bistro"));
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/png");
    expect(res.headers.get("content-disposition")).toBe(
      'attachment; filename="bistro-menu-qr.png"',
    );
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    const bytes = Buffer.from(await res.arrayBuffer());
    expect(bytes.readUInt32BE(16)).toBeGreaterThanOrEqual(1024);
  });

  it("requires owner or manager and the manage token for the route slug itself", async () => {
    await getSvg(req(), ctx("bistro"));
    expect(m.requireManagePage).toHaveBeenCalledWith("bistro", "menu_admin", {
      next: "/manage/qr",
    });
  });

  it("encodes the site origin plus route slug, ignoring host headers and query", async () => {
    const res = await getSvg(req(), ctx("bistro"));
    expect(await res.text()).toBe(await menuQrSvg("https://example.com/r/bistro/menu"));
  });

  it.each([
    ["a waiter or non-member", "FORBIDDEN"],
    ["an unknown tenant", "NEXT_NOT_FOUND"],
    ["a signed-out visitor", "REDIRECT"],
    ["a manager without the manage token", "REDIRECT:/manage/unlock"],
  ])("does not render for %s", async (_label, error) => {
    m.requireManagePage.mockRejectedValue(new Error(error));
    await expect(getSvg(req(), ctx("bistro"))).rejects.toThrow(error);
    await expect(getPng(req(), ctx("nope"))).rejects.toThrow(error);
    // The handler authorises before it renders anything.
    expect(m.requireManagePage).toHaveBeenCalledTimes(2);
  });
});
