import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ getTenantBySlug: vi.fn(), isTenantDeactivated: vi.fn() }));
vi.mock("@/lib/tenant/get-tenant-status", () => ({ isTenantDeactivated: m.isTenantDeactivated }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/tenant/get-tenant", () => ({ getTenantBySlug: m.getTenantBySlug }));

import { GET, POST } from "./route";

const ctx = (tenant: string) => ({ params: Promise.resolve({ tenant }) }) as never;

beforeEach(() => {
  vi.clearAllMocks();
  m.isTenantDeactivated.mockResolvedValue(true);
  m.getTenantBySlug.mockResolvedValue({ slug: "bistro", name: "Bistro <b>&" });
});

describe("tenant-off route handler", () => {
  it("answers a real 403, uncached and noindex, naming the restaurant (escaped)", async () => {
    const res = await GET(new Request("http://x/"), ctx("bistro"));
    expect(res.status).toBe(403);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("x-robots-tag")).toBe("noindex");
    expect(res.headers.get("retry-after")).toBeNull();
    const html = await res.text();
    expect(html).toContain("is deactivated on this platform. Contact the platform administrator.");
    expect(html).not.toContain("<b>");
  });

  it("answers a Server Action POST the same way", async () => {
    const res = await POST(new Request("http://x/", { method: "POST" }), ctx("bistro"));
    expect(res.status).toBe(403);
  });

  it("404s an invalid slug without a lookup", async () => {
    const res = await GET(new Request("http://x/"), ctx("Bad_Slug"));
    expect(res.status).toBe(404);
    expect(m.getTenantBySlug).not.toHaveBeenCalled();
  });

  it("404s an active restaurant, so a shared link cannot call it closed", async () => {
    m.isTenantDeactivated.mockResolvedValue(false);
    const res = await GET(new Request("http://x/"), ctx("bistro"));
    expect(res.status).toBe(404);
  });

  describe("a request the proxy rewrote here (issue #238)", () => {
    const marked = (value = "1") =>
      new Request("http://x/", { headers: { "x-hm-proxy-rewrite": value } });

    it("still answers the page while the restaurant is deactivated", async () => {
      const res = await GET(marked(), ctx("bistro"));
      expect(res.status).toBe(403);
    });

    it("answers an honest 503 with Retry-After, never 404, when the restaurant is active again", async () => {
      m.isTenantDeactivated.mockResolvedValue(false);
      const res = await GET(marked(), ctx("bistro"));
      expect(res.status).toBe(503);
      expect(res.headers.get("retry-after")).toBe("5");
      expect(res.headers.get("cache-control")).toBe("no-store");
      expect(res.headers.get("x-robots-tag")).toBe("noindex");
      expect(await res.text()).not.toContain("closed");
    });

    it("answers 503, not an error, when the state cannot be read", async () => {
      m.isTenantDeactivated.mockRejectedValue(new Error("db down"));
      const res = await GET(marked(), ctx("bistro"));
      expect(res.status).toBe(503);
      expect(res.headers.get("retry-after")).toBe("5");
    });

    it("still 404s an invalid slug", async () => {
      expect((await GET(marked(), ctx("Bad_Slug"))).status).toBe(404);
    });
  });

  describe("a direct visit with a forged mark", () => {
    it.each(["0", "true", "", "yes", "1,1"])(
      "404s an active restaurant for mark %j (only the exact proxy value counts)",
      async (value) => {
        m.isTenantDeactivated.mockResolvedValue(false);
        const res = await GET(
          new Request("http://x/", { headers: { "x-hm-proxy-rewrite": value } }),
          ctx("bistro"),
        );
        expect(res.status).toBe(404);
      },
    );

    it("does not go through a failed read quietly without the mark", async () => {
      m.isTenantDeactivated.mockRejectedValue(new Error("db down"));
      await expect(GET(new Request("http://x/"), ctx("bistro"))).rejects.toThrow("db down");
    });
  });
});
