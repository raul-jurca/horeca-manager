import { beforeEach, describe, expect, it, vi } from "vitest";

const tenantFeatures = vi.fn();
vi.mock("@/lib/tenant/proxy-plan", () => ({
  tenantFeatures: (...a: unknown[]) => tenantFeatures(...a),
}));
vi.mock("@/lib/routing/tenant-path.server", () => ({
  tenantHref: async (slug: string, path: string) => `/r/${slug}${path}`,
}));

import { BookLink } from "./BookLink";

describe("BookLink", () => {
  beforeEach(() => vi.clearAllMocks());

  it("renders a link to /book when the plan has reservations", async () => {
    tenantFeatures.mockResolvedValue(["menu", "reservations"]);
    const el = await BookLink({ slug: "bistro", tenantId: "t1" });
    expect(el?.props.href).toBe("/r/bistro/book");
    expect(el?.props.children).toBe("Book a table");
  });

  it("renders nothing without the feature", async () => {
    tenantFeatures.mockResolvedValue(["menu"]);
    expect(await BookLink({ slug: "bistro", tenantId: "t1" })).toBeNull();
  });

  it("renders nothing when the plan lookup fails", async () => {
    tenantFeatures.mockRejectedValue(new Error("down"));
    expect(await BookLink({ slug: "bistro", tenantId: "t1" })).toBeNull();
  });
});
