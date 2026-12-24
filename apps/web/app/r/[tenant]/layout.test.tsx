import { isValidElement, type ReactElement, type ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ getTenantBySlug: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/tenant/get-tenant", () => ({ getTenantBySlug: m.getTenantBySlug }));

import { DemoBanner } from "@/components/DemoBanner";
import TenantLayout from "./layout";

const tenant = { id: "t1", slug: "bistro", name: "Bistro", timezone: "Europe/Bucharest" };

/** The layout returns a fragment; collect the element types of its children. */
async function childTypes(slug: string): Promise<unknown[]> {
  const el = (await TenantLayout({
    children: <main>page</main>,
    params: Promise.resolve({ tenant: slug }),
  } as never)) as ReactElement<{ children: ReactNode }>;
  const kids = Array.isArray(el.props.children) ? el.props.children : [el.props.children];
  return kids.filter(isValidElement).map((k) => (k as ReactElement).type);
}

beforeEach(() => vi.clearAllMocks());

describe("TenantLayout", () => {
  it("shows the demo banner on the demo tenant", async () => {
    m.getTenantBySlug.mockResolvedValue({ ...tenant, is_demo: true });
    expect(await childTypes("bistro")).toContain(DemoBanner);
  });

  it("shows no banner on a normal tenant", async () => {
    m.getTenantBySlug.mockResolvedValue({ ...tenant, slug: "barul-vechi", is_demo: false });
    const types = await childTypes("barul-vechi");
    expect(types).not.toContain(DemoBanner);
    expect(types).toContain("main");
  });
});
