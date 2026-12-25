import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ getTenantBySlug: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/tenant/get-tenant", () => ({ getTenantBySlug: m.getTenantBySlug }));
vi.mock("@/lib/routing/tenant-path.server", () => ({
  tenantHref: async (slug: string, path: string) => `/r/${slug}${path}`,
}));

import { GET } from "./route";

const ctx = (tenant: string) => ({ params: Promise.resolve({ tenant }) }) as never;

beforeEach(() => {
  vi.clearAllMocks();
  m.getTenantBySlug.mockResolvedValue({ slug: "bistro", name: "Bistro <b>&" });
});

describe("access-off route handler", () => {
  it("answers a real 403, uncached and noindex, naming the restaurant (escaped)", async () => {
    const res = await GET(new Request("http://x/"), ctx("bistro"));
    expect(res.status).toBe(403);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("x-robots-tag")).toBe("noindex");
    const html = await res.text();
    expect(html).toContain("Your access to Bistro &#60;b&#62;&#38; is off");
    expect(html).not.toContain("<b>");
  });

  it("404s an invalid slug without a lookup", async () => {
    const res = await GET(new Request("http://x/"), ctx("Bad_Slug"));
    expect(res.status).toBe(404);
    expect(m.getTenantBySlug).not.toHaveBeenCalled();
  });
});
