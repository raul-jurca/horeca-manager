import { beforeEach, describe, expect, it, vi } from "vitest";

const { getMenu } = vi.hoisted(() => ({ getMenu: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("./get-menu", () => ({ getMenu }));

import { getMenuItem } from "./get-menu-item";

const T = "11111111-1111-4111-8111-111111111111";
const C1 = "22222222-2222-4222-8222-222222222222";
const C2 = "33333333-3333-4333-8333-333333333333";
const ts = "2026-01-01T00:00:00+00:00";
const item = (n: number, category_id: string) => ({
  id: `44444444-4444-4444-8444-44444444444${n}`,
  tenant_id: T,
  category_id,
  name: `Item ${n}`,
  description: null,
  price_minor: 1500,
  currency: "RON",
  available: true,
  sort_order: n,
  allergens: ["milk"],
  dietary: ["vegetarian"],
  created_at: ts,
  updated_at: ts,
});
const menu = () => [
  {
    id: C1,
    tenant_id: T,
    name: "Starters",
    sort_order: 0,
    created_at: ts,
    updated_at: ts,
    items: [item(1, C1)],
  },
  {
    id: C2,
    tenant_id: T,
    name: "Mains",
    sort_order: 1,
    created_at: ts,
    updated_at: ts,
    items: [item(2, C2)],
  },
];

beforeEach(() => {
  vi.clearAllMocks();
  getMenu.mockResolvedValue(menu());
});

describe("getMenuItem", () => {
  it("returns the item with its category name, including allergens and dietary", async () => {
    const found = await getMenuItem(T, item(2, C2).id);
    expect(found).toMatchObject({
      name: "Item 2",
      categoryName: "Mains",
      allergens: ["milk"],
      dietary: ["vegetarian"],
    });
    expect(getMenu).toHaveBeenCalledWith(T);
  });

  it("returns null for an unknown item", async () => {
    await expect(getMenuItem(T, "44444444-4444-4444-8444-444444444499")).resolves.toBeNull();
  });

  it("returns null for another tenant's item (not in this tenant's menu)", async () => {
    getMenu.mockResolvedValue([]);
    await expect(getMenuItem(T, item(1, C1).id)).resolves.toBeNull();
  });

  it("returns null for a malformed id without loading the menu", async () => {
    await expect(getMenuItem(T, "../etc")).resolves.toBeNull();
    expect(getMenu).not.toHaveBeenCalled();
  });
});
