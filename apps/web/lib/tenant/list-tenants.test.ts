import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ result: { data: null as unknown, error: null as unknown } }));

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ cacheTag: vi.fn(), cacheLife: vi.fn() }));
vi.mock("@/lib/supabase/public", () => ({
  createPublicClient: () => ({
    from: () => ({ select: () => ({ order: () => Promise.resolve(m.result) }) }),
  }),
}));

import { listTenantSlugs } from "./list-tenants";

beforeEach(() => {
  m.result = { data: null, error: null };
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
