import { beforeEach, describe, expect, it, vi } from "vitest";

const TENANT = { id: "11111111-1111-4111-8111-111111111111", slug: "bistro", is_demo: false };
const OTHER = "99999999-9999-4999-8999-999999999999";
const USER = "55555555-5555-4555-8555-555555555555";
const A1 = "22222222-2222-4222-8222-222222222221";
const A2 = "22222222-2222-4222-8222-222222222222";
const T1 = "33333333-3333-4333-8333-333333333331";
const T2 = "33333333-3333-4333-8333-333333333332";
const E1 = "44444444-4444-4444-8444-444444444441";
const TS = "2027-01-10T10:00:00.123456+00:00";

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
  deleteArea,
  deleteMapElement,
  deleteTable,
  loadTablesEditorPage,
  moveArea,
  moveMapElement,
  moveTable,
  upsertArea,
  upsertMapElement,
  upsertTable,
} from "./tables";

const area = (id: string, name: string, sort_order: number, extra = {}) => ({
  id,
  tenant_id: TENANT.id,
  name,
  sort_order,
  grid_width: 20,
  grid_height: 12,
  created_at: TS,
  updated_at: TS,
  ...extra,
});
const table = (id: string, area_id: string | null, label: string, extra = {}) => ({
  id,
  tenant_id: TENANT.id,
  area_id,
  label,
  seats: 4,
  pos_x: 1,
  pos_y: 1,
  shape: "rectangle",
  width: 2,
  height: 1,
  archived_at: null,
  created_at: TS,
  updated_at: TS,
  ...extra,
});
const element = (id: string, area_id: string, extra = {}) => ({
  id,
  tenant_id: TENANT.id,
  area_id,
  kind: "bar",
  pos_x: 0,
  pos_y: 0,
  width: 6,
  height: 1,
  label: null,
  created_at: TS,
  updated_at: TS,
  ...extra,
});

const tableInput = {
  table_id: null,
  version: null,
  area_id: A1,
  label: " T1 ",
  seats: 4,
  shape: "rectangle",
  width: 2,
  height: 1,
  pos_x: 1,
  pos_y: 1,
};
const elementInput = {
  element_id: null,
  version: null,
  area_id: A1,
  kind: "bar",
  label: "",
  width: 6,
  height: 1,
  pos_x: 0,
  pos_y: 0,
};

beforeEach(() => {
  vi.clearAllMocks();
  m.filters.length = 0;
  for (const k of Object.keys(m.tables)) delete m.tables[k];
  m.requireManage.mockResolvedValue({
    ok: true,
    data: { tenant: TENANT, user: { id: USER }, role: "manager", planCode: "service" },
  });
  m.requireManagePage.mockResolvedValue({ tenant: TENANT, role: "manager", planCode: "service" });
  m.rpc.mockResolvedValue({ data: null, error: null });
});

const dbError = (code: string, details = "") => ({
  data: null,
  error: { code, details, message: "x" },
});

const writers: [string, () => Promise<unknown>, string, unknown][] = [
  [
    "upsertArea",
    () =>
      upsertArea("bistro", {
        area_id: null,
        version: null,
        name: "Hall",
        grid_width: 20,
        grid_height: 12,
      }),
    "manage_upsert_area",
    area(A1, "Hall", 0),
  ],
  [
    "moveArea",
    () => moveArea("bistro", { area_id: A1, to_index: 0 }),
    "manage_move_area",
    [area(A1, "Hall", 0)],
  ],
  ["deleteArea", () => deleteArea("bistro", { area_id: A1 }), "manage_delete_area", A1],
  [
    "upsertTable",
    () => upsertTable("bistro", tableInput),
    "manage_upsert_table",
    table(T1, A1, "T1"),
  ],
  [
    "moveTable",
    () => moveTable("bistro", { table_id: T1, version: TS, pos_x: 3, pos_y: 2 }),
    "manage_move_table",
    table(T1, A1, "T1"),
  ],
  ["deleteTable", () => deleteTable("bistro", { table_id: T1 }), "manage_delete_table", "archived"],
  [
    "upsertMapElement",
    () => upsertMapElement("bistro", elementInput),
    "manage_upsert_map_element",
    element(E1, A1),
  ],
  [
    "moveMapElement",
    () => moveMapElement("bistro", { element_id: E1, version: TS, pos_x: 1, pos_y: 1 }),
    "manage_move_map_element",
    element(E1, A1),
  ],
  [
    "deleteMapElement",
    () => deleteMapElement("bistro", { element_id: E1 }),
    "manage_delete_map_element",
    E1,
  ],
];

describe("every tables writer", () => {
  for (const [name, call, fn, answer] of writers) {
    it(`${name}: guard with tables_admin, the route tenant id, no cache tag (none caches tables)`, async () => {
      m.rpc.mockResolvedValue({ data: answer, error: null });
      await expect(call()).resolves.toMatchObject({ ok: true });
      expect(m.requireManage).toHaveBeenCalledWith("bistro", "tables_admin");
      expect(m.rpc).toHaveBeenCalledWith(fn, expect.objectContaining({ p_tenant_id: TENANT.id }));
      expect(m.updateTag).not.toHaveBeenCalled();
    });

    it.each(["signed_out", "forbidden", "access_off", "not_in_plan", "reauth_required"])(
      `${name}: guard failure %s stops before the database`,
      async (error) => {
        m.requireManage.mockResolvedValue({ ok: false, error });
        await expect(call()).resolves.toEqual({ ok: false, error });
        expect(m.rpc).not.toHaveBeenCalled();
      },
    );

    it(`${name}: a malformed answer is unavailable`, async () => {
      m.rpc.mockResolvedValue({ data: { id: "nope" }, error: null });
      await expect(call()).resolves.toEqual({ ok: false, error: "unavailable" });
    });

    it(`${name}: MG017 from the database is reauth_required`, async () => {
      m.rpc.mockResolvedValue(dbError("MG017"));
      await expect(call()).resolves.toEqual({ ok: false, error: "reauth_required" });
    });

    it(`${name}: PL001 is not_in_plan`, async () => {
      m.rpc.mockResolvedValue(dbError("PL001", "tables_admin"));
      await expect(call()).resolves.toEqual({ ok: false, error: "not_in_plan" });
    });
  }
});

describe("failures are narrowed by value", () => {
  it("a guard key this area does not know becomes unavailable", async () => {
    m.requireManage.mockResolvedValue({ ok: false, error: "something_new" });
    await expect(deleteArea("bistro", { area_id: A1 })).resolves.toEqual({
      ok: false,
      error: "unavailable",
    });
  });
});

describe("areas", () => {
  it("sends null for create, the route tenant, never a client tenant_id", async () => {
    m.rpc.mockResolvedValue({ data: area(A1, "Hall", 0), error: null });
    await upsertArea("bistro", {
      area_id: null,
      version: null,
      name: " Hall ",
      grid_width: 20,
      grid_height: 12,
      tenant_id: OTHER,
    });
    expect(m.rpc).toHaveBeenCalledWith("manage_upsert_area", {
      p_tenant_id: TENANT.id,
      p_area_id: null,
      p_version: null,
      p_name: "Hall",
      p_grid_width: 20,
      p_grid_height: 12,
    });
  });

  it("passes the version string verbatim (microseconds kept)", async () => {
    m.rpc.mockResolvedValue({ data: area(A1, "Hall", 0), error: null });
    await upsertArea("bistro", {
      area_id: A1,
      version: TS,
      name: "Hall",
      grid_width: 20,
      grid_height: 12,
    });
    expect(m.rpc).toHaveBeenCalledWith(
      "manage_upsert_area",
      expect.objectContaining({ p_version: TS }),
    );
  });

  it.each([
    ["an empty name", { name: " " }, "name"],
    ["a grid of 3", { grid_width: 3 }, "grid_width"],
    ["a grid of 201", { grid_height: 201 }, "grid_height"],
    ["a control character", { name: "a\u202eb" }, "name"],
    ["a bad version", { version: "yesterday" }, "version"],
  ])("refuses %s before the database, naming the field", async (_n, over, field) => {
    const res = await upsertArea("bistro", {
      area_id: A1,
      version: TS,
      name: "Hall",
      grid_width: 20,
      grid_height: 12,
      ...over,
    });
    expect(res).toEqual({ ok: false, error: "invalid_input", detail: field });
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("maps the plan limit, the abuse cap, stale version and bounds", async () => {
    const call = () =>
      upsertArea("bistro", {
        area_id: null,
        version: null,
        name: "H",
        grid_width: 20,
        grid_height: 12,
      });
    m.rpc.mockResolvedValue(dbError("PL002", "max_areas"));
    await expect(call()).resolves.toEqual({ ok: false, error: "max_areas" });
    m.rpc.mockResolvedValue(dbError("22023", "too_many_areas"));
    await expect(call()).resolves.toEqual({ ok: false, error: "too_many_areas" });
    m.rpc.mockResolvedValue(dbError("MG005"));
    await expect(call()).resolves.toEqual({ ok: false, error: "stale_version" });
    m.rpc.mockResolvedValue(dbError("MG004", "bounds"));
    await expect(call()).resolves.toEqual({ ok: false, error: "map_conflict", detail: "bounds" });
  });

  it("moving answers the new order; an out-of-range index is refused", async () => {
    m.rpc.mockResolvedValue({ data: [area(A2, "B", 0), area(A1, "A", 1)], error: null });
    const res = await moveArea("bistro", { area_id: A1, to_index: 1 });
    expect(res.ok && res.data.map((a) => a.id)).toEqual([A2, A1]);
    for (const to_index of [-1, 10_001, 0.5]) {
      await expect(moveArea("bistro", { area_id: A1, to_index })).resolves.toMatchObject({
        error: "invalid_input",
        detail: "to_index",
      });
    }
  });

  it("deleting a non-empty area names what is left", async () => {
    m.rpc.mockResolvedValue(dbError("MG003", "tables"));
    await expect(deleteArea("bistro", { area_id: A1 })).resolves.toEqual({
      ok: false,
      error: "area_not_empty",
      detail: "tables",
    });
  });
});

describe("tables", () => {
  it("sends every field, null ids on create, and a trimmed label", async () => {
    m.rpc.mockResolvedValue({ data: table(T1, A1, "T1"), error: null });
    await upsertTable("bistro", { ...tableInput, tenant_id: OTHER });
    expect(m.rpc).toHaveBeenCalledWith("manage_upsert_table", {
      p_tenant_id: TENANT.id,
      p_table_id: null,
      p_version: null,
      p_area_id: A1,
      p_label: "T1",
      p_seats: 4,
      p_shape: "rectangle",
      p_width: 2,
      p_height: 1,
      p_pos_x: 1,
      p_pos_y: 1,
    });
  });

  it.each([
    ["a square that is not square", { shape: "square", width: 2, height: 1 }, "height"],
    ["a stool with two seats", { shape: "stool", width: 1, height: 1, seats: 2 }, "seats"],
    ["0 seats", { seats: 0 }, "seats"],
    ["100 seats", { seats: 100 }, "seats"],
    ["a 41-char label", { label: "x".repeat(41) }, "label"],
    ["a negative position", { pos_x: -1 }, "pos_x"],
    ["an unknown shape", { shape: "round" }, "shape"],
    ["a width of 21", { width: 21 }, "width"],
  ])("refuses %s", async (_n, over, field) => {
    const res = await upsertTable("bistro", { ...tableInput, ...over });
    expect(res).toEqual({ ok: false, error: "invalid_input", detail: field });
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("moving sends the position, null for no area change, and the version", async () => {
    m.rpc.mockResolvedValue({ data: table(T1, A1, "T1"), error: null });
    await moveTable("bistro", { table_id: T1, version: TS, pos_x: 3, pos_y: 2 });
    expect(m.rpc).toHaveBeenCalledWith("manage_move_table", {
      p_tenant_id: TENANT.id,
      p_table_id: T1,
      p_version: TS,
      p_pos_x: 3,
      p_pos_y: 2,
      p_area_id: null,
    });
    await moveTable("bistro", { table_id: T1, version: TS, pos_x: 3, pos_y: 2, area_id: A2 });
    expect(m.rpc).toHaveBeenLastCalledWith(
      "manage_move_table",
      expect.objectContaining({ p_area_id: A2 }),
    );
  });

  it("a move without a version is refused", async () => {
    await expect(moveTable("bistro", { table_id: T1, pos_x: 3, pos_y: 2 })).resolves.toMatchObject({
      error: "invalid_input",
      detail: "version",
    });
  });

  it.each([
    ["MG004", "overlap", { error: "map_conflict", detail: "overlap" }],
    ["MG005", "", { error: "stale_version" }],
    ["MG010", "", { error: "not_found" }],
    ["22023", "label_taken", { error: "label_taken" }],
    ["22023", "too_many_tables", { error: "too_many_tables" }],
    ["22023", "seats", { error: "invalid_input", detail: "seats" }],
  ])("upsert: %s %s", async (code, detail, want) => {
    m.rpc.mockResolvedValue(dbError(code, detail));
    await expect(upsertTable("bistro", tableInput)).resolves.toEqual({ ok: false, ...want });
  });

  it("delete answers deleted or archived", async () => {
    for (const r of ["deleted", "archived"]) {
      m.rpc.mockResolvedValue({ data: r, error: null });
      await expect(deleteTable("bistro", { table_id: T1 })).resolves.toEqual({ ok: true, data: r });
    }
    m.rpc.mockResolvedValue({ data: "gone", error: null });
    await expect(deleteTable("bistro", { table_id: T1 })).resolves.toEqual({
      ok: false,
      error: "unavailable",
    });
  });

  it.each(["order", "booking", "seated", "called", "queue_seated", "seats"])(
    "delete / move / seats refusal MG006 %s carries the checked holder",
    async (kind) => {
      m.rpc.mockResolvedValue(dbError("MG006", `${kind}:${A2}`));
      const want = { ok: false, error: "table_in_use", holder: { kind, id: A2 } };
      await expect(deleteTable("bistro", { table_id: T1 })).resolves.toEqual(want);
      await expect(
        moveTable("bistro", { table_id: T1, version: TS, pos_x: 1, pos_y: 1, area_id: A2 }),
      ).resolves.toEqual(want);
      await expect(upsertTable("bistro", tableInput)).resolves.toEqual(want);
    },
  );

  it("an unchecked MG006 detail is dropped", async () => {
    m.rpc.mockResolvedValue(dbError("MG006", "order:<img src=x>"));
    await expect(deleteTable("bistro", { table_id: T1 })).resolves.toEqual({
      ok: false,
      error: "table_in_use",
    });
  });
});

describe("map elements", () => {
  it("a blank label is sent as null", async () => {
    m.rpc.mockResolvedValue({ data: element(E1, A1), error: null });
    await upsertMapElement("bistro", elementInput);
    expect(m.rpc).toHaveBeenCalledWith(
      "manage_upsert_map_element",
      expect.objectContaining({ p_label: null, p_kind: "bar", p_element_id: null }),
    );
  });

  it("refuses an unknown kind and a 0 size", async () => {
    await expect(
      upsertMapElement("bistro", { ...elementInput, kind: "door" }),
    ).resolves.toMatchObject({ error: "invalid_input", detail: "kind" });
    await expect(upsertMapElement("bistro", { ...elementInput, width: 0 })).resolves.toMatchObject({
      error: "invalid_input",
      detail: "width",
    });
  });

  it("maps the cap and the conflicts", async () => {
    m.rpc.mockResolvedValue(dbError("22023", "too_many_map_elements"));
    await expect(upsertMapElement("bistro", elementInput)).resolves.toEqual({
      ok: false,
      error: "too_many_map_elements",
    });
    m.rpc.mockResolvedValue(dbError("MG004", "overlap"));
    await expect(
      moveMapElement("bistro", { element_id: E1, version: TS, pos_x: 0, pos_y: 0 }),
    ).resolves.toEqual({ ok: false, error: "map_conflict", detail: "overlap" });
  });
});

describe("loadTablesEditorPage", () => {
  const data = () => {
    m.tables.areas = { data: [area(A1, "Hall", 0), area(A2, "Terrace", 1)], error: null };
    m.tables.dining_tables = {
      data: [
        table(T1, A1, "T1"),
        table(T2, A2, "T2"),
        table("33333333-3333-4333-8333-333333333399", A1, "Old", { archived_at: TS }),
        table("33333333-3333-4333-8333-333333333398", null, "Orphan"),
      ],
      error: null,
    };
    m.tables.map_elements = { data: [element(E1, A1)], error: null };
  };

  it("guards the page with tables_admin and the next path", async () => {
    data();
    await loadTablesEditorPage("bistro");
    expect(m.requireManagePage).toHaveBeenCalledWith("bistro", "tables_admin", {
      next: "/manage/tables",
    });
  });

  it("groups tables and elements per area in order, drops archived rows, counts against the limits", async () => {
    data();
    const res = await loadTablesEditorPage("bistro");
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.data.viewerRole).toBe("manager");
    expect(res.data.tenant).toEqual({ id: TENANT.id, slug: "bistro" });
    expect(
      res.data.areas.map((a) => [a.id, a.tables.map((t) => t.id), a.map_elements.map((e) => e.id)]),
    ).toEqual([
      [A1, [T1], [E1]],
      [A2, [T2], []],
    ]);
    expect(res.data.areas[0]?.updated_at).toBe(TS); // the version, verbatim
    expect(res.data.counts).toEqual({
      areas: 2,
      tables: 2,
      plan: { maxAreas: 3 },
      caps: { areas: 20, tables: 100, mapElementsPerArea: 100 },
    });
  });

  it("the Full plan has no area limit", async () => {
    data();
    m.requireManagePage.mockResolvedValue({ tenant: TENANT, role: "owner", planCode: "full" });
    const res = await loadTablesEditorPage("bistro");
    expect(res.ok && res.data.counts.plan.maxAreas).toBeNull();
  });

  it("filters by the route tenant and asks for non-archived tables", async () => {
    data();
    await loadTablesEditorPage("bistro");
    for (const table of ["areas", "dining_tables", "map_elements"]) {
      expect(m.filters).toContainEqual({ table, col: "tenant_id", val: TENANT.id });
    }
    expect(m.filters).toContainEqual({
      table: "dining_tables",
      col: "archived_at",
      val: "is null",
    });
  });

  it("a failed or malformed read is unavailable", async () => {
    data();
    m.tables.areas = { data: null, error: { message: "x" } };
    await expect(loadTablesEditorPage("bistro")).resolves.toEqual({
      ok: false,
      error: "unavailable",
    });
    data();
    m.tables.map_elements = { data: [{ id: "bad" }], error: null };
    await expect(loadTablesEditorPage("bistro")).resolves.toEqual({
      ok: false,
      error: "unavailable",
    });
  });

  it("an empty restaurant loads with no areas", async () => {
    m.tables.areas = { data: [], error: null };
    m.tables.dining_tables = { data: [], error: null };
    m.tables.map_elements = { data: [], error: null };
    const res = await loadTablesEditorPage("bistro");
    expect(res.ok && res.data.areas).toEqual([]);
  });
});
