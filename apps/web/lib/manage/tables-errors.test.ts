import { describe, expect, it } from "vitest";
import { TABLE_HOLDERS } from "@repo/shared";
import { fieldOfTablesIssue, mapTablesRpcError, parseHolder } from "./tables-errors";

const ID = "22222222-2222-4222-8222-222222222222";
const err = (code: string, details?: string | null) => mapTablesRpcError({ code, details });

describe("mapTablesRpcError", () => {
  it.each([
    ["22023", "label_taken", { error: "label_taken" }],
    ["22023", "too_many_areas", { error: "too_many_areas" }],
    ["22023", "too_many_tables", { error: "too_many_tables" }],
    ["22023", "too_many_map_elements", { error: "too_many_map_elements" }],
    ["22023", "seats", { error: "invalid_input", detail: "seats" }],
    ["22023", "version", { error: "invalid_input", detail: "version" }],
    ["22023", "<script>", { error: "invalid_input" }],
    ["22023", "", { error: "invalid_input" }],
    ["PL002", "max_areas", { error: "max_areas" }],
    ["PL002", "max_staff", { error: "unavailable" }],
    ["PL001", "tables_admin", { error: "not_in_plan" }],
    ["42501", "", { error: "forbidden" }],
    ["MG010", "", { error: "not_found" }],
    ["MG005", "", { error: "stale_version" }],
    ["MG004", "bounds", { error: "map_conflict", detail: "bounds" }],
    ["MG004", "overlap", { error: "map_conflict", detail: "overlap" }],
    ["MG004", "whatever", { error: "map_conflict" }],
    ["MG003", "tables", { error: "area_not_empty", detail: "tables" }],
    ["MG003", "map_elements", { error: "area_not_empty", detail: "map_elements" }],
    ["MG003", "x", { error: "area_not_empty" }],
    ["MG017", "", { error: "reauth_required" }],
    ["XX000", "boom", { error: "unavailable" }],
  ])("%s %s", (code, detail, want) => {
    const got = err(code, detail);
    expect(got).toEqual({ ok: false, ...want });
  });

  it.each(TABLE_HOLDERS)("MG006 %s:<id> names the holder", (kind) => {
    expect(err("MG006", `${kind}:${ID}`)).toEqual({
      ok: false,
      error: "table_in_use",
      holder: { kind, id: ID },
    });
  });

  it.each([
    "",
    "order",
    "order:",
    "order:not-a-uuid",
    `fridge:${ID}`,
    `order:${ID}:x`,
    `ORDER:${ID}`,
  ])("MG006 with an unusable detail (%j) has no holder", (detail) => {
    expect(err("MG006", detail)).toEqual({ ok: false, error: "table_in_use" });
  });

  it("never passes the database message, hint or a raw detail through", () => {
    const got = mapTablesRpcError({ code: "MG006", details: "order:1; drop table x" });
    expect(JSON.stringify(got)).not.toContain("drop");
    expect(mapTablesRpcError(null)).toEqual({ ok: false, error: "unavailable" });
  });
});

describe("parseHolder / fieldOfTablesIssue", () => {
  it("parses", () => {
    expect(parseHolder(`seats:${ID}`)).toEqual({ kind: "seats", id: ID });
    expect(parseHolder(null)).toBeUndefined();
  });
  it("names only known top-level fields", () => {
    expect(fieldOfTablesIssue({ path: ["label"] })).toBe("label");
    expect(fieldOfTablesIssue({ path: ["tenant_id"] })).toBeUndefined();
    expect(fieldOfTablesIssue({ path: [] })).toBeUndefined();
    expect(fieldOfTablesIssue(undefined)).toBeUndefined();
  });
});
