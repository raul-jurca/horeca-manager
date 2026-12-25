import { beforeEach, describe, expect, it, vi } from "vitest";

const { results, from, isCalls } = vi.hoisted(() => {
  const results: Record<string, { data: unknown; error: unknown }> = {};
  const isCalls: Array<{ table: string; col: string; val: unknown }> = [];
  const from = vi.fn((table: string) => {
    const chain: Record<string, unknown> = {};
    chain.select = () => chain;
    chain.eq = () => chain;
    chain.is = (col: string, val: unknown) => {
      isCalls.push({ table, col, val });
      return chain;
    };
    chain.order = () => chain;
    chain.then = (resolve: (v: unknown) => unknown) => resolve(results[table]);
    return chain;
  });
  return { results, from, isCalls };
});

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ cacheTag: vi.fn(), cacheLife: vi.fn() }));
vi.mock("@/lib/supabase/public", () => ({ createPublicClient: () => ({ from }) }));

import { getMenu } from "./get-menu";

const T = "11111111-1111-4111-8111-111111111111";
const C1 = "22222222-2222-4222-8222-222222222222";
const C2 = "33333333-3333-4333-8333-333333333333";
const ts = "2026-01-01T00:00:00+00:00";
const cat = (id: string, name: string, sort_order: number) => ({
  id,
  tenant_id: T,
  name,
  sort_order,
  station: "kitchen",
  created_at: ts,
  updated_at: ts,
});
const item = (n: number, category_id: string, available = true) => ({
  id: `44444444-4444-4444-8444-44444444444${n}`,
  tenant_id: T,
  category_id,
  name: `Item ${n}`,
  description: null,
  price_minor: 1500,
  currency: "RON",
  available,
  sort_order: n,
  allergens: [],
  dietary: [],
  featured: false,
  archived_at: null,
  created_at: ts,
  updated_at: ts,
});

beforeEach(() => {
  results.menu_categories = { data: [cat(C1, "Starters", 0), cat(C2, "Mains", 1)], error: null };
  results.menu_items = { data: [item(1, C1), item(2, C2, false), item(3, C1)], error: null };
});

describe("getMenu", () => {
  it("asks only for items that are not archived (spec 006 AC 11)", async () => {
    isCalls.length = 0;
    await getMenu(T);
    expect(isCalls).toEqual([{ table: "menu_items", col: "archived_at", val: null }]);
  });

  it("groups items under their category, keeping order and availability", async () => {
    const menu = await getMenu(T);
    expect(menu.map((c) => c.name)).toEqual(["Starters", "Mains"]);
    expect(menu[0]!.items.map((i) => i.name)).toEqual(["Item 1", "Item 3"]);
    expect(menu[1]!.items[0]!.available).toBe(false);
  });

  it("returns an empty list for a tenant without a menu", async () => {
    results.menu_categories = { data: [], error: null };
    results.menu_items = { data: [], error: null };
    await expect(getMenu(T)).resolves.toEqual([]);
  });

  it("keeps categories with no items", async () => {
    results.menu_items = { data: [], error: null };
    const menu = await getMenu(T);
    expect(menu).toHaveLength(2);
    expect(menu[0]!.items).toEqual([]);
  });

  it("rejects a malformed tenant id without querying", async () => {
    from.mockClear();
    await expect(getMenu("not-a-uuid")).rejects.toThrow();
    expect(from).not.toHaveBeenCalled();
  });

  it("surfaces Zod parse failures", async () => {
    results.menu_items = { data: [{ ...item(1, C1), price_minor: -5 }], error: null };
    await expect(getMenu(T)).rejects.toThrow();
  });

  it("surfaces database errors", async () => {
    results.menu_categories = { data: null, error: { message: "boom" } };
    await expect(getMenu(T)).rejects.toThrow("boom");
  });
});
