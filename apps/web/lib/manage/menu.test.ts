import { beforeEach, describe, expect, it, vi } from "vitest";

const FORMAT = {
  currency: "RON",
  currency_symbol: "lei",
  symbol_position: "suffix",
  symbol_space: true,
  decimal_separator: ",",
  thousands_separator: ".",
};
const TENANT = {
  id: "11111111-1111-4111-8111-111111111111",
  slug: "bistro",
  is_demo: false,
  format: FORMAT,
};
const OTHER = "99999999-9999-4999-8999-999999999999";
const USER = "55555555-5555-4555-8555-555555555555";
const C1 = "22222222-2222-4222-8222-222222222221";
const C2 = "22222222-2222-4222-8222-222222222222";
const I1 = "33333333-3333-4333-8333-333333333331";
const I2 = "33333333-3333-4333-8333-333333333332";
const I3 = "33333333-3333-4333-8333-333333333333";
const TS = "2027-01-07T10:00:00+00:00";

const m = vi.hoisted(() => ({
  requireManage: vi.fn(),
  requireManagePage: vi.fn(),
  rpc: vi.fn(),
  tables: {} as Record<string, { data: unknown; error: unknown }>,
  filters: [] as { table: string; col: string; val: unknown }[],
  updateTag: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ updateTag: m.updateTag }));
vi.mock("@/lib/auth/require-manage", () => ({
  requireManage: m.requireManage,
  requireManagePage: m.requireManagePage,
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    rpc: (name: string, args: unknown) => m.rpc(name, args),
    from: (table: string) => {
      const chain: Record<string, unknown> = {};
      chain.select = () => chain;
      chain.order = () => chain;
      chain.eq = (col: string, val: unknown) => {
        m.filters.push({ table, col, val });
        return chain;
      };
      chain.is = (col: string, val: unknown) => {
        m.filters.push({ table, col, val: `is ${String(val)}` });
        return chain;
      };
      chain.then = (resolve: (v: unknown) => unknown) => resolve(m.tables[table]);
      return chain;
    },
  }),
}));

import {
  deleteCategory,
  deleteItem,
  loadMenuAdminPage,
  moveCategory,
  moveItem,
  setItemFeatured,
  upsertCategory,
  upsertItem,
} from "./menu";

const category = (id: string, name: string, sort_order: number) => ({
  id,
  tenant_id: TENANT.id,
  name,
  sort_order,
  station: "kitchen",
  created_at: TS,
  updated_at: TS,
});
const item = (id: string, category_id: string, name: string, sort_order: number, extra = {}) => ({
  id,
  tenant_id: TENANT.id,
  category_id,
  name,
  description: null,
  price_minor: 4200,
  currency: "RON",
  available: true,
  sort_order,
  allergens: [],
  dietary: [],
  featured: false,
  archived_at: null,
  created_at: TS,
  updated_at: TS,
  ...extra,
});

beforeEach(() => {
  vi.clearAllMocks();
  m.filters.length = 0;
  m.requireManage.mockResolvedValue({
    ok: true,
    data: { tenant: TENANT, user: { id: USER }, role: "manager" },
  });
  m.rpc.mockResolvedValue({ data: null, error: null });
});

const dbError = (code: string, details = "") => ({
  data: null,
  error: { code, details, message: "x" },
});
const MENU_TAG = `tenant:${TENANT.id}:menu`;

const itemInput = {
  item_id: null,
  category_id: C1,
  name: " Pizza ",
  description: "",
  price_minor: 4200,
};

describe("every menu writer starts with requireManage and drops only the menu tag", () => {
  const writers: [string, () => Promise<unknown>, string, unknown][] = [
    [
      "upsertCategory",
      () => upsertCategory("bistro", { category_id: null, name: "Pizza", station: "kitchen" }),
      "manage_upsert_category",
      category(C1, "Pizza", 0),
    ],
    [
      "moveCategory",
      () => moveCategory("bistro", { category_id: C1, to_index: 0 }),
      "manage_move_category",
      [category(C1, "A", 0)],
    ],
    [
      "deleteCategory",
      () => deleteCategory("bistro", { category_id: C1 }),
      "manage_delete_category",
      C1,
    ],
    [
      "upsertItem",
      () => upsertItem("bistro", itemInput),
      "manage_upsert_item",
      item(I1, C1, "Pizza", 0),
    ],
    [
      "setItemFeatured",
      () => setItemFeatured("bistro", { item_id: I1, featured: true }),
      "manage_set_item_featured",
      item(I1, C1, "Pizza", 0, { featured: true }),
    ],
    [
      "moveItem",
      () => moveItem("bistro", { item_id: I1, to_index: 2 }),
      "manage_move_item",
      [item(I1, C1, "Pizza", 0)],
    ],
    ["deleteItem", () => deleteItem("bistro", { item_id: I1 }), "manage_delete_item", "deleted"],
  ];

  for (const [name, call, fn, answer] of writers) {
    it(`${name}: guard with menu_admin, the route tenant id, then the menu tag`, async () => {
      m.rpc.mockResolvedValue({ data: answer, error: null });
      const res = await call();
      expect(res).toMatchObject({ ok: true });
      expect(m.requireManage).toHaveBeenCalledWith("bistro", "menu_admin");
      expect(m.rpc).toHaveBeenCalledWith(fn, expect.objectContaining({ p_tenant_id: TENANT.id }));
      expect(m.updateTag.mock.calls.map((c) => c[0])).toEqual([MENU_TAG]);
    });

    it(`${name}: a guard failure stops before the database and the tag`, async () => {
      m.requireManage.mockResolvedValue({ ok: false, error: "reauth_required" });
      await expect(call()).resolves.toEqual({ ok: false, error: "reauth_required" });
      expect(m.rpc).not.toHaveBeenCalled();
      expect(m.updateTag).not.toHaveBeenCalled();
    });

    it(`${name}: a database refusal drops no tag`, async () => {
      m.rpc.mockResolvedValue(dbError("MG010"));
      await expect(call()).resolves.toEqual({ ok: false, error: "not_found" });
      expect(m.updateTag).not.toHaveBeenCalled();
    });
  }
});

describe("categories", () => {
  it("a client tenant_id is ignored", async () => {
    m.rpc.mockResolvedValue({ data: category(C1, "Pizza", 0), error: null });
    await upsertCategory("bistro", {
      category_id: null,
      name: "Pizza",
      station: "bar",
      tenant_id: OTHER,
    });
    expect(m.rpc).toHaveBeenCalledWith("manage_upsert_category", {
      p_tenant_id: TENANT.id,
      p_category_id: null,
      p_name: "Pizza",
      p_station: "bar",
    });
  });

  it.each([
    ["an empty name", { category_id: null, name: " ", station: "kitchen" }],
    ["a bad station", { category_id: null, name: "A", station: "patio" }],
    ["a category id that is not a uuid", { category_id: "abc", name: "A", station: "bar" }],
  ])("invalid input (%s) is refused", async (_n, bad) => {
    await expect(upsertCategory("bistro", bad)).resolves.toMatchObject({
      ok: false,
      error: "invalid_input",
    });
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("deleting a category that still has items is category_not_empty", async () => {
    m.rpc.mockResolvedValue(dbError("MG002", "items"));
    await expect(deleteCategory("bistro", { category_id: C1 })).resolves.toEqual({
      ok: false,
      error: "category_not_empty",
    });
  });

  it("moving answers the categories in the new order; a negative or huge index is refused", async () => {
    m.rpc.mockResolvedValue({
      data: [category(C2, "B", 0), category(C1, "A", 1)],
      error: null,
    });
    const res = await moveCategory("bistro", { category_id: C1, to_index: 1 });
    expect(res.ok && res.data.map((c) => c.id)).toEqual([C2, C1]);
    for (const to_index of [-1, 10_001, 1.5]) {
      await expect(moveCategory("bistro", { category_id: C1, to_index })).resolves.toMatchObject({
        error: "invalid_input",
      });
    }
  });
});

describe("items", () => {
  it("sends the minor-unit price, null for 'leave as it is', and never a currency or a client tenant", async () => {
    m.rpc.mockResolvedValue({ data: item(I1, C1, "Pizza", 0), error: null });
    await upsertItem("bistro", {
      ...itemInput,
      currency: "USD",
      tenant_id: OTHER,
      allergens: ["gluten"],
    });
    expect(m.rpc).toHaveBeenCalledWith("manage_upsert_item", {
      p_tenant_id: TENANT.id,
      p_item_id: null,
      p_category_id: C1,
      p_name: "Pizza",
      p_description: null,
      p_price_minor: 4200,
      p_allergens: ["gluten"],
      p_dietary: [],
      p_available: null,
      p_featured: null,
    });
  });

  it("passes available and featured when set", async () => {
    m.rpc.mockResolvedValue({ data: item(I1, C1, "Pizza", 0, { featured: true }), error: null });
    const res = await upsertItem("bistro", {
      ...itemInput,
      item_id: I1,
      available: false,
      featured: true,
    });
    expect(res).toMatchObject({ ok: true, data: { featured: true } });
    expect(m.rpc).toHaveBeenCalledWith(
      "manage_upsert_item",
      expect.objectContaining({ p_item_id: I1, p_available: false, p_featured: true }),
    );
  });

  it.each([
    ["a negative price", { ...itemInput, price_minor: -1 }],
    ["a fractional price", { ...itemInput, price_minor: 10.5 }],
    ["a price over 1.000.000,00", { ...itemInput, price_minor: 100_000_001 }],
    ["an unknown allergen", { ...itemInput, allergens: ["unicorn"] }],
    ["a description of 1001 characters", { ...itemInput, description: "x".repeat(1001) }],
    ["no category", { ...itemInput, category_id: undefined }],
  ])("invalid input (%s) is refused before the database", async (_n, bad) => {
    await expect(upsertItem("bistro", bad)).resolves.toMatchObject({
      ok: false,
      error: "invalid_input",
    });
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("a price of 0 and of 1.000.000,00 are accepted", async () => {
    m.rpc.mockResolvedValue({ data: item(I1, C1, "Pizza", 0), error: null });
    for (const price_minor of [0, 100_000_000]) {
      await expect(upsertItem("bistro", { ...itemInput, price_minor })).resolves.toMatchObject({
        ok: true,
      });
    }
  });

  it("database refusals map to keys with the field", async () => {
    m.rpc.mockResolvedValue(dbError("22023", "category_id"));
    await expect(upsertItem("bistro", itemInput)).resolves.toEqual({
      ok: false,
      error: "invalid_input",
      detail: "category_id",
    });
    m.rpc.mockResolvedValue(dbError("PL001", "menu_admin"));
    await expect(upsertItem("bistro", itemInput)).resolves.toEqual({
      ok: false,
      error: "not_in_plan",
    });
  });

  it("setItemFeatured sends the id and the star only, from the route tenant", async () => {
    m.rpc.mockResolvedValue({ data: item(I1, C1, "Pizza", 0, { featured: true }), error: null });
    const res = await setItemFeatured("bistro", {
      item_id: I1,
      featured: true,
      tenant_id: OTHER,
      price_minor: 1,
    });
    expect(res).toMatchObject({ ok: true, data: { featured: true } });
    expect(m.rpc).toHaveBeenCalledWith("manage_set_item_featured", {
      p_tenant_id: TENANT.id,
      p_item_id: I1,
      p_featured: true,
    });
    for (const bad of [
      { item_id: I1 },
      { item_id: "x", featured: true },
      { item_id: I1, featured: "yes" },
    ]) {
      await expect(setItemFeatured("bistro", bad)).resolves.toMatchObject({
        ok: false,
        error: "invalid_input",
      });
    }
    m.rpc.mockResolvedValue(dbError("22023", "featured"));
    await expect(setItemFeatured("bistro", { item_id: I1, featured: true })).resolves.toEqual({
      ok: false,
      error: "invalid_input",
      detail: "featured",
    });
  });

  it("deleteItem answers deleted or archived, and anything else is unavailable", async () => {
    m.rpc.mockResolvedValue({ data: "archived", error: null });
    await expect(deleteItem("bistro", { item_id: I1 })).resolves.toEqual({
      ok: true,
      data: "archived",
    });
    m.rpc.mockResolvedValue({ data: "gone", error: null });
    await expect(deleteItem("bistro", { item_id: I1 })).resolves.toEqual({
      ok: false,
      error: "unavailable",
    });
  });

  it("moveItem answers the category's items in the new order", async () => {
    m.rpc.mockResolvedValue({
      data: [item(I2, C1, "B", 0), item(I1, C1, "A", 1)],
      error: null,
    });
    const res = await moveItem("bistro", { item_id: I1, to_index: 1 });
    expect(res.ok && res.data.map((i) => i.id)).toEqual([I2, I1]);
  });
});

describe("loadMenuAdminPage", () => {
  beforeEach(() => {
    m.requireManagePage.mockResolvedValue({ tenant: TENANT, role: "owner" });
    m.tables.menu_categories = {
      data: [category(C1, "Starters", 0), category(C2, "Mains", 1)],
      error: null,
    };
    m.tables.menu_items = {
      data: [
        item(I1, C2, "Pizza", 0, { featured: true }),
        item(I2, C1, "Soup", 1, { available: false }),
        item(I3, C1, "Bread", 0),
      ],
      error: null,
    };
  });

  it("guards the page and lists categories with counts and items in menu order", async () => {
    const res = await loadMenuAdminPage("bistro");
    expect(m.requireManagePage).toHaveBeenCalledWith("bistro", "menu_admin", {
      next: "/manage/menu",
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.data.categories.map((c) => [c.name, c.item_count])).toEqual([
      ["Starters", 2],
      ["Mains", 1],
    ]);
    expect(res.data.items.map((i) => i.name)).toEqual(["Bread", "Soup", "Pizza"]);
    expect(res.data.total).toBe(3);
    expect(res.data.viewerRole).toBe("owner");
    expect(res.data.format).toEqual(FORMAT);
    expect(res.data.items.find((i) => i.id === I2)!.available).toBe(false);
    expect(res.data.items.find((i) => i.id === I1)!.featured).toBe(true);
  });

  it("reads only this tenant's non-archived items", async () => {
    await loadMenuAdminPage("bistro");
    expect(m.filters).toContainEqual({ table: "menu_items", col: "tenant_id", val: TENANT.id });
    expect(m.filters).toContainEqual({ table: "menu_items", col: "archived_at", val: "is null" });
  });

  it("never lists an archived item even if one came back", async () => {
    m.tables.menu_items = {
      data: [item(I1, C1, "Old", 0, { archived_at: TS }), item(I2, C1, "New", 1)],
      error: null,
    };
    const res = await loadMenuAdminPage("bistro");
    expect(res.ok && res.data.items.map((i) => i.name)).toEqual(["New"]);
    expect(res.ok && res.data.categories[0]!.item_count).toBe(1);
    expect(res.ok && res.data.total).toBe(1);
  });

  it("an empty menu has no categories and a zero total", async () => {
    m.tables.menu_categories = { data: [], error: null };
    m.tables.menu_items = { data: [], error: null };
    const res = await loadMenuAdminPage("bistro");
    expect(res).toMatchObject({ ok: true, data: { categories: [], items: [], total: 0 } });
  });

  it.each([
    ["menu_categories", { data: null, error: { message: "x" } }],
    ["menu_items", { data: null, error: { message: "x" } }],
    ["menu_items", { data: [{ id: "x" }], error: null }],
  ])("a failed or malformed read (%s) fails the load", async (table, answer) => {
    m.tables[table] = answer;
    await expect(loadMenuAdminPage("bistro")).resolves.toEqual({ ok: false, error: "unavailable" });
  });
});

describe("a refused menu input names its field", () => {
  it.each([
    [
      "category name",
      () => upsertCategory("bistro", { category_id: null, name: " ", station: "bar" }),
      "name",
    ],
    [
      "category station",
      () => upsertCategory("bistro", { category_id: null, name: "A", station: "patio" }),
      "station",
    ],
    ["item price", () => upsertItem("bistro", { ...itemInput, price_minor: -1 }), "price_minor"],
    [
      "item allergens",
      () => upsertItem("bistro", { ...itemInput, allergens: ["unicorn"] }),
      "allergens",
    ],
    [
      "item category",
      () => upsertItem("bistro", { ...itemInput, category_id: undefined }),
      "category_id",
    ],
    ["move index", () => moveItem("bistro", { item_id: I1, to_index: -1 }), "to_index"],
  ])("%s", async (_n, call, detail) => {
    await expect(call()).resolves.toEqual({ ok: false, error: "invalid_input", detail });
  });
});
