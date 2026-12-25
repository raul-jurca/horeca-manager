import { describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  upsertArea: vi.fn(async () => "a"),
  moveArea: vi.fn(async () => "b"),
  deleteArea: vi.fn(async () => "c"),
  upsertTable: vi.fn(async () => "d"),
  moveTable: vi.fn(async () => "e"),
  deleteTable: vi.fn(async () => "f"),
  upsertMapElement: vi.fn(async () => "g"),
  moveMapElement: vi.fn(async () => "h"),
  deleteMapElement: vi.fn(async () => "i"),
}));
vi.mock("@/lib/manage/tables", () => m);

import * as actions from "./actions";

describe("tables Server Actions delegate to lib/manage/tables with the slug and the input", () => {
  it.each([
    ["upsertAreaAction", "upsertArea"],
    ["moveAreaAction", "moveArea"],
    ["deleteAreaAction", "deleteArea"],
    ["upsertTableAction", "upsertTable"],
    ["moveTableAction", "moveTable"],
    ["deleteTableAction", "deleteTable"],
    ["upsertMapElementAction", "upsertMapElement"],
    ["moveMapElementAction", "moveMapElement"],
    ["deleteMapElementAction", "deleteMapElement"],
  ] as const)("%s -> %s", async (action, fn) => {
    const input = { x: 1 };
    await expect(
      (actions[action] as (s: string, i: unknown) => Promise<unknown>)("bistro", input),
    ).resolves.toBeTruthy();
    expect(m[fn]).toHaveBeenCalledWith("bistro", input);
  });
});
