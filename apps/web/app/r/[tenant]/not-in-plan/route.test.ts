import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/routing/tenant-path.server", () => ({
  tenantHref: async (slug: string, path: string) => `/r/${slug}${path === "/" ? "" : path}`,
}));

const membership = vi.hoisted(() => ({ features: null as string[] | null }));
vi.mock("@/lib/tenant/get-tenant", () => ({ getTenantBySlug: async () => ({ id: "t1" }) }));
vi.mock("@/lib/tenant/get-membership", () => ({
  getMembership: async () => (membership.features ? { features: membership.features } : null),
}));

import { GET } from "./route";

const call = (slug: string, query: string) =>
  GET(new Request(`http://x.test/r/${slug}/not-in-plan${query}`), {
    params: Promise.resolve({ tenant: slug }),
  } as never);

describe("not-in-plan route", () => {
  it("answers 403, uncached, naming the plan", async () => {
    const res = await call("bistro", "?feature=kds");
    expect(res.status).toBe(403);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const html = await res.text();
    expect(html).toContain("Service");
    expect(html).toContain('href="/r/bistro"');
  });

  it("offers the kitchen display when the plan has only that", async () => {
    membership.features = ["kds"];
    const html = await (await call("bistro", "?feature=pos")).text();
    expect(html).toContain('href="/r/bistro/pos/kitchen"');
    expect(html).toContain('href="/r/bistro"');
    membership.features = null;
  });

  it("offers only the public page when signed out", async () => {
    membership.features = null;
    const html = await (await call("bistro", "?feature=pos")).text();
    expect(html).not.toContain("/pos/kitchen");
  });

  it("answers 404 for an unknown feature or a bad slug", async () => {
    expect((await call("bistro", "?feature=teleport")).status).toBe(404);
    expect((await call("bistro", "")).status).toBe(404);
    expect((await call("Bad Slug", "?feature=pos")).status).toBe(404);
  });
});
