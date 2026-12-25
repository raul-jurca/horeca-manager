import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/routing/tenant-path.server", () => ({
  tenantHref: async (slug: string, path: string) => `/r/${slug}${path === "/" ? "" : path}`,
}));

const state = vi.hoisted(() => ({
  features: null as string[] | null,
  fail: false,
  isDemo: false,
}));
vi.mock("@/lib/tenant/get-tenant", () => ({
  getTenantBySlug: async () => ({ id: "t1", is_demo: state.isDemo }),
}));
vi.mock("@/lib/tenant/get-membership", () => ({
  getMembership: async () => {
    if (state.fail) throw new Error("db down");
    return state.features ? { features: state.features, planCode: "menu" } : null;
  },
}));

import { GET } from "./route";

/** `url` is the ORIGINAL request URL, as a route handler behind a proxy rewrite sees it. */
const call = (slug: string, feature: string, url = `http://x.test/r/${slug}/pos`) =>
  GET(new Request(url), { params: Promise.resolve({ tenant: slug, feature }) } as never);

describe("not-in-plan/[feature] route (the proxy's rewrite target)", () => {
  afterEach(() => {
    state.features = null;
    state.fail = false;
    state.isDemo = false;
  });

  it("answers 403, uncached, naming the plan, from the path segment alone", async () => {
    // The original URL carries no ?feature: that is exactly what the proxy rewrite produces.
    const res = await call("bistro", "kds");
    expect(res.status).toBe(403);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const html = await res.text();
    expect(html).toContain("Service");
    expect(html).toContain('href="/r/bistro"');
  });

  it("offers the kitchen display when the plan has only that", async () => {
    state.features = ["kds"];
    const html = await (await call("bistro", "pos")).text();
    expect(html).toContain('href="/r/bistro/pos/kitchen"');
  });

  it("offers the POS link when the plan has the POS", async () => {
    state.features = ["pos", "kds"];
    const html = await (await call("bistro", "reservations")).text();
    expect(html).toContain('href="/r/bistro/pos"');
    expect(html).toContain(">Open the POS<");
  });

  it("still answers 403 with only the public link when the lookup fails", async () => {
    state.fail = true;
    const res = await call("bistro", "pos");
    expect(res.status).toBe(403);
    const html = await res.text();
    expect(html).not.toContain("Open the");
    expect(html).not.toContain("<form");
  });

  it("shows the plan switch form only to a member of the demo tenant", async () => {
    state.features = ["public_page"];
    expect(await (await call("bistro", "pos")).text()).not.toContain("<form");
    state.isDemo = true;
    const html = await (await call("bistro", "pos")).text();
    expect(html).toContain('<form class="switch" method="post" action="/r/bistro/not-in-plan">');
    expect(html).toContain('name="return_to" value="/pos"');
    state.features = null; // signed out
    expect(await (await call("bistro", "pos")).text()).not.toContain("<form");
  });

  it("returns to the page that was asked for, not to an unsafe or looping path", async () => {
    state.features = ["public_page"];
    state.isDemo = true;
    const html = await (
      await call("bistro", "pos", "http://x.test/r/bistro/pos/tables?a=1")
    ).text();
    expect(html).toContain('value="/pos/tables?a=1"');
    const direct = await (
      await call("bistro", "pos", "http://x.test/r/bistro/not-in-plan/pos")
    ).text();
    expect(direct).not.toContain('name="return_to"');
  });

  it("answers 404 for an unknown feature or a bad slug", async () => {
    expect((await call("bistro", "teleport")).status).toBe(404);
    expect((await call("Bad Slug", "pos")).status).toBe(404);
  });
});
