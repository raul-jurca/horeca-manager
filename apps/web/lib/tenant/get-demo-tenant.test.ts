import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ maybeSingle: vi.fn(), eq: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ cacheTag: vi.fn(), cacheLife: vi.fn() }));
vi.mock("@/lib/supabase/public", () => ({
  createPublicClient: () => ({
    from: () => ({
      select: () => ({
        eq: m.eq.mockReturnValue({
          order: () => ({ limit: () => ({ maybeSingle: m.maybeSingle }) }),
        }),
      }),
    }),
  }),
}));

import { getDemoTenant } from "./get-demo-tenant";

const row = {
  id: "11111111-1111-4111-8111-111111111111",
  slug: "bistro",
  name: "Bistro",
  timezone: "Europe/Bucharest",
  is_demo: true,
};

beforeEach(() => vi.clearAllMocks());

describe("getDemoTenant", () => {
  it("returns the tenant flagged is_demo", async () => {
    m.maybeSingle.mockResolvedValue({ data: row, error: null });
    await expect(getDemoTenant()).resolves.toEqual(row);
    expect(m.eq).toHaveBeenCalledWith("is_demo", true);
  });

  it("returns null when there is no demo tenant", async () => {
    m.maybeSingle.mockResolvedValue({ data: null, error: null });
    await expect(getDemoTenant()).resolves.toBeNull();
  });

  it("returns null on a database error or a malformed row, never throws", async () => {
    m.maybeSingle.mockResolvedValue({ data: null, error: { message: "down" } });
    await expect(getDemoTenant()).resolves.toBeNull();
    m.maybeSingle.mockResolvedValue({ data: { ...row, slug: "x" }, error: null });
    await expect(getDemoTenant()).resolves.toBeNull();
  });
});
