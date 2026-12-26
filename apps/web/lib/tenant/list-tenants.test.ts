import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  result: { data: null as unknown, error: null as unknown },
  tenants: { data: null as unknown, error: null as unknown },
  isFilter: null as unknown,
  items: ((): { data: unknown; error: unknown } => ({ data: [], error: null })) as (id: string) => {
    data: unknown;
    error: unknown;
  },
}));

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ cacheTag: vi.fn(), cacheLife: vi.fn() }));
vi.mock("@/lib/supabase/public", () => ({
  createPublicClient: () => ({
    from: (table: string) => ({
      select: () =>
        table === "menu_items"
          ? {
              eq: (_c: string, id: string) => ({
                eq: () => ({ is: () => ({ limit: () => Promise.resolve(m.items(id)) }) }),
              }),
            }
          : {
              order: () => Promise.resolve(m.tenants.data ? m.tenants : m.result),
              is: (column: string, value: unknown) => {
                m.isFilter = [column, value];
                return { order: () => Promise.resolve(m.tenants.data ? m.tenants : m.result) };
              },
            },
    }),
  }),
}));

import { listIndexableTenantSlugs, listTenantSlugs } from "./list-tenants";

beforeEach(() => {
  m.result = { data: null, error: null };
  m.tenants = { data: null, error: null };
  m.isFilter = null;
});

describe("listTenantSlugs", () => {
  it("returns the slugs", async () => {
    m.result = { data: [{ slug: "bistro" }, { slug: "barul-vechi" }], error: null };
    expect(await listTenantSlugs()).toEqual(["bistro", "barul-vechi"]);
  });

  it("returns an empty list when there are no tenants", async () => {
    m.result = { data: [], error: null };
    expect(await listTenantSlugs()).toEqual([]);
  });

  it("throws on a database error", async () => {
    m.result = { data: null, error: { message: "boom" } };
    await expect(listTenantSlugs()).rejects.toThrow("Failed to list tenants: boom");
  });

  it("rejects an invalid slug", async () => {
    m.result = { data: [{ slug: "Bad Slug" }], error: null };
    await expect(listTenantSlugs()).rejects.toThrow();
  });
});

describe("listIndexableTenantSlugs", () => {
  const A = "11111111-1111-4111-8111-111111111111";
  const B = "22222222-2222-4222-8222-222222222222";

  it("skips tenants without an available menu item", async () => {
    m.tenants = {
      data: [
        { id: A, slug: "bistro" },
        { id: B, slug: "run-xyz" },
      ],
      error: null,
    };
    m.items = (id) => ({ data: id === A ? [{ id: "i" }] : [], error: null });
    expect(await listIndexableTenantSlugs()).toEqual(["bistro"]);
  });

  it("asks only for tenants that are not deactivated (the sitemap, spec 009 amendment 3, AC 10)", async () => {
    m.tenants = { data: [{ id: A, slug: "bistro" }], error: null };
    m.items = () => ({ data: [{ id: "i" }], error: null });
    await listIndexableTenantSlugs();
    expect(m.isFilter).toEqual(["deactivated_at", null]);
  });

  it("throws on a database error", async () => {
    m.tenants = { data: [{ id: A, slug: "bistro" }], error: null };
    m.items = () => ({ data: null, error: { message: "boom" } });
    await expect(listIndexableTenantSlugs()).rejects.toThrow("Failed to list tenants: boom");
  });
});
