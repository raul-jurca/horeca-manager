import { describe, expect, it } from "vitest";
import type { ManageTableCode } from "@repo/shared";
import { groupTableCodes } from "./table-code-groups";

const row = (label: string, area: string | null): ManageTableCode => ({
  table_id: `00000000-0000-4000-8000-${label.padStart(12, "0")}`,
  label,
  area_id: area ? `11111111-1111-4111-8111-${area.padStart(12, "0")}` : null,
  area_name: area ? `Area ${area}` : null,
  area_sort_order: area ? 1 : null,
  token: "AbCdEfGhIjKlMnOpQrStUv",
  created_at: "2027-01-16T10:00:00Z",
  replaced_at: null,
});

describe("groupTableCodes", () => {
  it("is empty for no tables", () => {
    expect(groupTableCodes([])).toEqual([]);
  });

  it("groups by area in the given order", () => {
    const g = groupTableCodes([row("1", "a"), row("2", "a"), row("3", "b")]);
    expect(g.map((x) => [x.name, x.rows.map((r) => r.label)])).toEqual([
      ["Area a", ["1", "2"]],
      ["Area b", ["3"]],
    ]);
  });

  it("puts the tables with no area last, whatever the input order", () => {
    const g = groupTableCodes([row("9", null), row("1", "a")]);
    expect(g.map((x) => x.name)).toEqual(["Area a", null]);
  });
});
