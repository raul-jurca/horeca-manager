import { describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  upsertCategory: vi.fn(async () => "a"),
  moveCategory: vi.fn(async () => "b"),
  deleteCategory: vi.fn(async () => "c"),
  upsertItem: vi.fn(async () => "d"),
  setItemFeatured: vi.fn(async () => "g"),
  moveItem: vi.fn(async () => "e"),
  deleteItem: vi.fn(async () => "f"),
}));
vi.mock("@/lib/manage/menu", () => m);

import * as actions from "./actions";

describe("menu Server Actions delegate to lib/manage/menu with the slug and the input", () => {
  it.each([
    ["upsertCategoryAction", "upsertCategory"],
    ["moveCategoryAction", "moveCategory"],
    ["deleteCategoryAction", "deleteCategory"],
    ["upsertItemAction", "upsertItem"],
    ["setItemFeaturedAction", "setItemFeatured"],
    ["moveItemAction", "moveItem"],
    ["deleteItemAction", "deleteItem"],
  ] as const)("%s -> %s", async (action, fn) => {
    const input = { x: 1 };
    await (actions[action] as (s: string, i: unknown) => Promise<unknown>)("bistro", input);
    expect(m[fn]).toHaveBeenCalledWith("bistro", input);
  });
});
