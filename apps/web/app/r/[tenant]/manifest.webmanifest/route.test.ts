import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  getTenantBySlug: vi.fn(),
  isTenantDeactivated: vi.fn(),
  tenantHref: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/tenant/get-tenant", () => ({ getTenantBySlug: m.getTenantBySlug }));
vi.mock("@/lib/tenant/get-tenant-status", () => ({ isTenantDeactivated: m.isTenantDeactivated }));
vi.mock("@/lib/routing/tenant-path.server", () => ({ tenantHref: m.tenantHref }));

import { GET } from "./route";

const ctx = (tenant: string) => ({ params: Promise.resolve({ tenant }) }) as never;

beforeEach(() => {
  vi.clearAllMocks();
  m.isTenantDeactivated.mockResolvedValue(false);
  m.getTenantBySlug.mockResolvedValue({ slug: "bistro", name: "Bistro Central" });
  m.tenantHref.mockImplementation(async (slug: string, path: string) =>
    path === "/" ? `/r/${slug}` : `/r/${slug}${path}`,
  );
});

describe("staff manifest route", () => {
  it("answers the manifest of the restaurant (spec 007 AC 26)", async () => {
    const res = await GET(new Request("http://x/"), ctx("bistro"));
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("application/manifest+json");
    const body = await res.json();
    expect(body).toMatchObject({
      name: "Bistro Central · Staff",
      start_url: "/r/bistro/pos",
      scope: "/r/bistro/",
      display: "standalone",
    });
  });

  it("follows the host form: relative to the subdomain", async () => {
    m.tenantHref.mockImplementation(async (_s: string, path: string) => path);
    const body = await (await GET(new Request("http://x/"), ctx("bistro"))).json();
    expect(body.start_url).toBe("/pos");
    expect(body.scope).toBe("/");
  });

  it("404s a deactivated restaurant and an invalid slug", async () => {
    m.isTenantDeactivated.mockResolvedValue(true);
    expect((await GET(new Request("http://x/"), ctx("bistro"))).status).toBe(404);
    expect((await GET(new Request("http://x/"), ctx("Bad_Slug"))).status).toBe(404);
  });
});
