import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  AREA_GRID_MAX,
  AREA_GRID_MIN,
  DELETE_TABLE_RESULTS,
  MANAGE_ERROR_CODES,
  MAX_AREAS_PER_TENANT,
  MAX_MAP_ELEMENTS_PER_AREA,
  MAX_TABLES_PER_TENANT,
  MAP_ELEMENT_LABEL_MAX,
  MAP_ELEMENT_SIZE_MAX,
  TABLES_POSITION_MAX,
  TABLE_LABEL_MAX,
  TABLE_SEATS_MAX,
  TABLE_SIZE_MAX,
  deleteTableResultSchema,
  moveTableInputSchema,
  tablesEventSchema,
  tablesTopic,
  upsertAreaInputSchema,
  upsertMapElementInputSchema,
  upsertTableInputSchema,
} from "./index";

const migrationsDir = new URL("../../../supabase/migrations/", import.meta.url);
const sql = readdirSync(migrationsDir)
  .filter((f) => f >= "20270110000000" && f.endsWith(".sql"))
  .sort()
  .map((f) => readFileSync(new URL(f, migrationsDir), "utf8"))
  .join("\n");
const id = "22000000-0000-0000-0000-000000000001";
const area = "22a00000-0000-0000-0000-000000000001";
const version = "2026-12-25T16:16:11.144545+00:00";

describe("tables: parity with the migrations", () => {
  it("the error codes of 006c exist", () => {
    expect(MANAGE_ERROR_CODES.area_not_empty).toBe("MG003");
    expect(MANAGE_ERROR_CODES.map_conflict).toBe("MG004");
    expect(MANAGE_ERROR_CODES.stale_version).toBe("MG005");
    expect(MANAGE_ERROR_CODES.table_in_use).toBe("MG006");
  });
  it("the definers of the part exist with the names of the plan", () => {
    for (const fn of [
      "manage_upsert_area",
      "manage_move_area",
      "manage_delete_area",
      "manage_upsert_table",
      "manage_move_table",
      "manage_delete_table",
      "manage_upsert_map_element",
      "manage_move_map_element",
      "manage_delete_map_element",
    ]) {
      expect(sql).toContain(`create function public.${fn}(`);
    }
  });
  it("the limits match the SQL", () => {
    expect(sql).toContain(`p_grid_width not between ${AREA_GRID_MIN} and ${AREA_GRID_MAX}`);
    expect(sql).toContain(`length(v_label) not between 1 and ${TABLE_LABEL_MAX}`);
    expect(sql).toContain(`p_seats not between 1 and ${TABLE_SEATS_MAX}`);
    expect(sql).toContain(`p_width not between 1 and ${TABLE_SIZE_MAX}`);
    expect(sql).toContain(`p_width not between 1 and ${MAP_ELEMENT_SIZE_MAX}`);
    expect(sql).toContain(`length(v_label) > ${MAP_ELEMENT_LABEL_MAX}`);
    expect(sql).toContain(`p_x not between 0 and ${TABLES_POSITION_MAX}`);
  });
  it("the abuse caps match the SQL", () => {
    expect(sql).toContain(`a.tenant_id = p_tenant_id) >= ${MAX_AREAS_PER_TENANT} then`);
    expect(sql).toContain("'too_many_areas'");
    expect(sql).toContain(`d.archived_at is null) >= ${MAX_TABLES_PER_TENANT} then`);
    expect(sql).toContain(`m.area_id = p_area_id) >= ${MAX_MAP_ELEMENTS_PER_AREA} then`);
    expect(sql).toContain("'too_many_tables'");
    expect(sql).toContain("'too_many_map_elements'");
  });
  it("the delete results and the topic match the SQL", () => {
    for (const r of DELETE_TABLE_RESULTS) expect(sql).toContain(`return '${r}'`);
    expect(sql).toContain("'tenant:' || p_tenant_id::text || ':tables'");
    expect(tablesTopic(id)).toBe(`tenant:${id}:tables`);
  });
});

describe("tables: input schemas", () => {
  it("a table keeps the shape rules of the database", () => {
    const ok = {
      table_id: null,
      version: null,
      area_id: area,
      label: " T1 ",
      seats: 4,
      shape: "square",
      width: 2,
      height: 2,
      pos_x: 0,
      pos_y: 0,
    };
    expect(upsertTableInputSchema.parse(ok).label).toBe("T1");
    expect(upsertTableInputSchema.safeParse({ ...ok, height: 3 }).success).toBe(false);
    expect(upsertTableInputSchema.safeParse({ ...ok, shape: "rectangle", height: 3 }).success).toBe(
      true,
    );
    expect(
      upsertTableInputSchema.safeParse({ ...ok, shape: "stool", width: 1, height: 1, seats: 2 })
        .success,
    ).toBe(false);
    expect(
      upsertTableInputSchema.safeParse({ ...ok, shape: "stool", width: 1, height: 1, seats: 1 })
        .success,
    ).toBe(true);
    expect(upsertTableInputSchema.safeParse({ ...ok, seats: 100 }).success).toBe(false);
    expect(upsertTableInputSchema.safeParse({ ...ok, label: "x".repeat(41) }).success).toBe(false);
    expect(upsertTableInputSchema.safeParse({ ...ok, label: "  " }).success).toBe(false);
    expect(upsertTableInputSchema.safeParse({ ...ok, shape: "round" }).success).toBe(false);
    expect(upsertTableInputSchema.safeParse({ ...ok, pos_x: -1 }).success).toBe(false);
    expect(upsertTableInputSchema.safeParse({ ...ok, tenant_id: id }).success).toBe(true); // stripped, never read
    expect("tenant_id" in upsertTableInputSchema.parse({ ...ok, tenant_id: id })).toBe(false);
  });
  it("the version is the updated_at string as PostgREST writes it", () => {
    const base = { table_id: id, pos_x: 1, pos_y: 1 };
    expect(moveTableInputSchema.safeParse({ ...base, version }).success).toBe(true);
    expect(
      moveTableInputSchema.safeParse({ ...base, version: "2026-12-25 16:16:11.144545+00" }).success,
    ).toBe(true);
    expect(moveTableInputSchema.safeParse({ ...base, version: "yesterday" }).success).toBe(false);
    for (const ok of [
      "2026-12-25T16:16:11+00:00",
      "2026-12-25T16:16:11.1+02:00",
      "2026-12-25T16:16:11.123456Z",
    ]) {
      expect(moveTableInputSchema.safeParse({ ...base, version: ok }).success, ok).toBe(true);
    }
    for (const bad of [
      "2026-12-25T16:16:11.1234567+00:00", // 7 fractional digits
      "2026-12-25T16:16:11.+00:00",
      "2026-12-25T16:16:11", // no offset
      "2026-12-25",
      "2026-12-25T16:16+00:00", // no seconds
      " 2026-12-25T16:16:11+00:00",
      "2026-12-25T16:16:11+00:00\n",
    ]) {
      expect(moveTableInputSchema.safeParse({ ...base, version: bad }).success, bad).toBe(false);
    }
    expect(moveTableInputSchema.safeParse({ ...base }).success).toBe(false);
  });
  it("areas: grid 4 to 200", () => {
    const ok = { area_id: null, version: null, name: " Salon ", grid_width: 4, grid_height: 200 };
    expect(upsertAreaInputSchema.parse(ok).name).toBe("Salon");
    expect(upsertAreaInputSchema.safeParse({ ...ok, grid_width: 3 }).success).toBe(false);
    expect(upsertAreaInputSchema.safeParse({ ...ok, grid_height: 201 }).success).toBe(false);
    expect(upsertAreaInputSchema.safeParse({ ...ok, name: "" }).success).toBe(false);
  });
  it("map elements: a blank label is none", () => {
    const ok = {
      element_id: null,
      version: null,
      area_id: area,
      kind: "bar",
      label: "  ",
      width: 4,
      height: 1,
      pos_x: 0,
      pos_y: 0,
    };
    expect(upsertMapElementInputSchema.parse(ok).label).toBeNull();
    expect(upsertMapElementInputSchema.safeParse({ ...ok, kind: "door" }).success).toBe(false);
    expect(upsertMapElementInputSchema.safeParse({ ...ok, width: 201 }).success).toBe(false);
    expect(upsertMapElementInputSchema.safeParse({ ...ok, label: "x".repeat(41) }).success).toBe(
      false,
    );
  });
  it("results and the Realtime payload", () => {
    expect(deleteTableResultSchema.safeParse("archived").success).toBe(true);
    expect(deleteTableResultSchema.safeParse("gone").success).toBe(false);
    expect(tablesEventSchema.safeParse({ id, kind: "table", action: "moved" }).success).toBe(true);
    expect(tablesEventSchema.safeParse({ id, kind: "table", action: "restored" }).success).toBe(
      false,
    );
  });
});
