import { describe, expect, it } from "vitest";
import { DEFAULT_MONEY_FORMAT } from "@repo/shared";
import { filterItems, neighbourIndex, priceInputText } from "./menu-admin";

const items = [
  { id: "1", name: "Salată cu burrata", category_id: "a" },
  { id: "2", name: "Tartar", category_id: "a" },
  { id: "3", name: "Risotto", category_id: "b" },
];

describe("filterItems", () => {
  it("filters by category and by name, ignoring case", () => {
    expect(filterItems(items, "a", "").map((i) => i.id)).toEqual(["1", "2"]);
    expect(filterItems(items, null, "RISO").map((i) => i.id)).toEqual(["3"]);
    expect(filterItems(items, "a", "risotto")).toEqual([]);
    expect(filterItems(items, null, "  ")).toHaveLength(3);
  });
});

describe("priceInputText", () => {
  it("writes a price the way the tenant types it", () => {
    expect(priceInputText(1400, DEFAULT_MONEY_FORMAT)).toBe("14,00");
    expect(priceInputText(5, DEFAULT_MONEY_FORMAT)).toBe("0,05");
    expect(priceInputText(123450, { ...DEFAULT_MONEY_FORMAT, decimal_separator: "." })).toBe(
      "1234.50",
    );
  });
});

describe("neighbourIndex", () => {
  it("answers the place to move to, or null at the ends", () => {
    expect(neighbourIndex(items, "2", "up")).toBe(0);
    expect(neighbourIndex(items, "2", "down")).toBe(2);
    expect(neighbourIndex(items, "1", "up")).toBeNull();
    expect(neighbourIndex(items, "3", "down")).toBeNull();
    expect(neighbourIndex(items, "x", "up")).toBeNull();
  });
});
