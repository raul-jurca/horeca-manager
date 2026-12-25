import "server-only";
import { z } from "zod";
import {
  MAX_AREAS_PER_TENANT,
  MAX_MAP_ELEMENTS_PER_AREA,
  MAX_TABLES_PER_TENANT,
  PLAN_LIMITS,
  areaSchema,
  deleteAreaInputSchema,
  deleteMapElementInputSchema,
  deleteTableInputSchema,
  deleteTableResultSchema,
  diningTableSchema,
  idSchema,
  manageAreaSchema,
  manageMapElementSchema,
  manageTableSchema,
  mapElementSchema,
  moveAreaInputSchema,
  moveMapElementInputSchema,
  moveTableInputSchema,
  upsertAreaInputSchema,
  upsertMapElementInputSchema,
  upsertTableInputSchema,
  type Area,
  type DeleteTableResult,
  type DiningTable,
  type MapElement,
  type TenantRole,
} from "@repo/shared";
import { requireManagePage } from "@/lib/auth/require-manage";
import { createClient } from "@/lib/supabase/server";
import { first, nullable, runManage } from "./run";
import {
  TABLES_ACTION_ERRORS,
  fieldOfTablesIssue,
  mapTablesRpcError,
  type TableHolderRef,
  type TablesActionError,
  type TablesActionResult,
} from "./tables-errors";

/**
 * The logic of `/manage/tables` (spec 006 AC 14-20), called by the Server Actions in
 * `app/r/[tenant]/manage/tables/actions.ts` and by the page. Every writer goes through `requireManage(slug,
 * "tables_admin")`, one definer call (the tenant is the route's) and answers the written row, whose `updated_at` is the
 * next optimistic version. The definers broadcast on `tenant:<id>:tables` themselves (the POS maps refresh from it).
 *
 * Cache tags: none. No `"use cache"` loader reads areas, tables or map elements (the public booking page asks the
 * availability function per request), so there is nothing for `updateTag` to drop. Add the tag here when one appears.
 */

const feature = "tables_admin" as const;
const errors = { map: mapTablesRpcError, field: fieldOfTablesIssue };
const noTags = () => [];

/**
 * `runManage` types its failures loosely (the settings keys); a failure here is narrowed by value: a key this area
 * does not know becomes `unavailable`, and only a string `detail` and a checked `holder` are kept.
 */
function toTablesResult<T>(
  r: { ok: true; data: T } | { ok: false; error: string; detail?: unknown; holder?: unknown },
): TablesActionResult<T> {
  if (r.ok) return r;
  if (!(TABLES_ACTION_ERRORS as readonly string[]).includes(r.error)) {
    return { ok: false, error: "unavailable" };
  }
  const holder = r.holder as TableHolderRef | undefined;
  return {
    ok: false,
    error: r.error as TablesActionError,
    ...(typeof r.detail === "string" ? { detail: r.detail } : {}),
    ...(holder ? { holder } : {}),
  };
}

const run = async <S extends z.ZodType, T>(
  slug: string,
  schema: S,
  input: unknown,
  call: Parameters<typeof runManage<S, T>>[0]["call"],
  shape: (d: unknown) => T | null,
): Promise<TablesActionResult<T>> =>
  toTablesResult(
    await runManage({ slug, feature, errors, schema, input, call, shape, tags: noTags }),
  );

const one =
  <T>(schema: z.ZodType<T>) =>
  (d: unknown): T | null => {
    const r = schema.safeParse(first(d));
    return r.success ? r.data : null;
  };

/** Create (`area_id` null; the plan's `max_areas` and the abuse cap apply) or rename / resize an area. */
export async function upsertArea(slug: string, input: unknown) {
  return run<typeof upsertAreaInputSchema, Area>(
    slug,
    upsertAreaInputSchema,
    input,
    ({ ctx, supabase }, a) =>
      supabase.rpc("manage_upsert_area", {
        p_tenant_id: ctx.tenant.id,
        p_area_id: nullable(a.area_id),
        p_version: nullable(a.version),
        p_name: a.name,
        p_grid_width: a.grid_width,
        p_grid_height: a.grid_height,
      }),
    one(manageAreaSchema),
  );
}

/** Move an area to a 0-based place (clamped). Answers every area in the new order. */
export async function moveArea(slug: string, input: unknown) {
  return run<typeof moveAreaInputSchema, Area[]>(
    slug,
    moveAreaInputSchema,
    input,
    ({ ctx, supabase }, a) =>
      supabase.rpc("manage_move_area", {
        p_tenant_id: ctx.tenant.id,
        p_area_id: a.area_id,
        p_to_index: a.to_index,
      }),
    (d) => {
      const r = z.array(manageAreaSchema).safeParse(d);
      return r.success ? r.data : null;
    },
  );
}

/** Delete an empty area (`area_not_empty` while it has tables or map elements). Answers its id. */
export async function deleteArea(slug: string, input: unknown) {
  return run<typeof deleteAreaInputSchema, string>(
    slug,
    deleteAreaInputSchema,
    input,
    ({ ctx, supabase }, a) =>
      supabase.rpc("manage_delete_area", { p_tenant_id: ctx.tenant.id, p_area_id: a.area_id }),
    (d) => {
      const r = idSchema.safeParse(d);
      return r.success ? r.data : null;
    },
  );
}

/** Create (`table_id` null) or edit a table (every field; an update passes the `version` it read). */
export async function upsertTable(slug: string, input: unknown) {
  return run<typeof upsertTableInputSchema, DiningTable>(
    slug,
    upsertTableInputSchema,
    input,
    ({ ctx, supabase }, a) =>
      supabase.rpc("manage_upsert_table", {
        p_tenant_id: ctx.tenant.id,
        p_table_id: nullable(a.table_id),
        p_version: nullable(a.version),
        p_area_id: a.area_id,
        p_label: a.label,
        p_seats: a.seats,
        p_shape: a.shape,
        p_width: a.width,
        p_height: a.height,
        p_pos_x: a.pos_x,
        p_pos_y: a.pos_y,
      }),
    one(manageTableSchema),
  );
}

/** Save a drag: only the position (and the area, when it changes). */
export async function moveTable(slug: string, input: unknown) {
  return run<typeof moveTableInputSchema, DiningTable>(
    slug,
    moveTableInputSchema,
    input,
    ({ ctx, supabase }, a) =>
      supabase.rpc("manage_move_table", {
        p_tenant_id: ctx.tenant.id,
        p_table_id: a.table_id,
        p_version: a.version,
        p_pos_x: a.pos_x,
        p_pos_y: a.pos_y,
        p_area_id: nullable(a.area_id ?? null),
      }),
    one(manageTableSchema),
  );
}

/** Delete a table, or archive it when it has history. `table_in_use` carries the holder. */
export async function deleteTable(slug: string, input: unknown) {
  return run<typeof deleteTableInputSchema, DeleteTableResult>(
    slug,
    deleteTableInputSchema,
    input,
    ({ ctx, supabase }, a) =>
      supabase.rpc("manage_delete_table", { p_tenant_id: ctx.tenant.id, p_table_id: a.table_id }),
    (d) => {
      const r = deleteTableResultSchema.safeParse(d);
      return r.success ? r.data : null;
    },
  );
}

/** Create (`element_id` null) or edit a bar, wall or entrance. */
export async function upsertMapElement(slug: string, input: unknown) {
  return run<typeof upsertMapElementInputSchema, MapElement>(
    slug,
    upsertMapElementInputSchema,
    input,
    ({ ctx, supabase }, a) =>
      supabase.rpc("manage_upsert_map_element", {
        p_tenant_id: ctx.tenant.id,
        p_element_id: nullable(a.element_id),
        p_version: nullable(a.version),
        p_area_id: a.area_id,
        p_kind: a.kind,
        p_label: nullable(a.label),
        p_width: a.width,
        p_height: a.height,
        p_pos_x: a.pos_x,
        p_pos_y: a.pos_y,
      }),
    one(manageMapElementSchema),
  );
}

export async function moveMapElement(slug: string, input: unknown) {
  return run<typeof moveMapElementInputSchema, MapElement>(
    slug,
    moveMapElementInputSchema,
    input,
    ({ ctx, supabase }, a) =>
      supabase.rpc("manage_move_map_element", {
        p_tenant_id: ctx.tenant.id,
        p_element_id: a.element_id,
        p_version: a.version,
        p_pos_x: a.pos_x,
        p_pos_y: a.pos_y,
        p_area_id: nullable(a.area_id ?? null),
      }),
    one(manageMapElementSchema),
  );
}

export async function deleteMapElement(slug: string, input: unknown) {
  return run<typeof deleteMapElementInputSchema, string>(
    slug,
    deleteMapElementInputSchema,
    input,
    ({ ctx, supabase }, a) =>
      supabase.rpc("manage_delete_map_element", {
        p_tenant_id: ctx.tenant.id,
        p_element_id: a.element_id,
      }),
    (d) => {
      const r = idSchema.safeParse(d);
      return r.success ? r.data : null;
    },
  );
}

export type TablesEditorArea = Area & { tables: DiningTable[]; map_elements: MapElement[] };
export type TablesEditorData = {
  tenant: { id: string; slug: string };
  viewerRole: TenantRole;
  /** In display order (`sort_order`, then name). `updated_at` of every row is its optimistic version. */
  areas: TablesEditorArea[];
  /** Counts against the limits; `null` = unlimited. `plan.maxAreas` is the plan's; the others are fixed abuse caps. */
  counts: {
    areas: number;
    tables: number;
    plan: { maxAreas: number | null };
    caps: { areas: number; tables: number; mapElementsPerArea: number };
  };
};

/**
 * Everything the editor page shows. Page guard `requireManagePage(slug, "tables_admin")`. Archived tables never appear
 * (the query filters them); a row with an unknown area is dropped. Any failed or malformed read fails the load.
 */
export async function loadTablesEditorPage(
  slug: string,
  next = "/manage/tables",
): Promise<{ ok: true; data: TablesEditorData } | { ok: false; error: "unavailable" }> {
  const gate = await requireManagePage(slug, feature, { next });
  const supabase = await createClient();
  const [areas, tables, elements] = await Promise.all([
    supabase
      .from("areas")
      .select("*")
      .eq("tenant_id", gate.tenant.id)
      .order("sort_order")
      .order("name"),
    supabase
      .from("dining_tables")
      .select("*")
      .eq("tenant_id", gate.tenant.id)
      .is("archived_at", null),
    supabase
      .from("map_elements")
      .select("*")
      .eq("tenant_id", gate.tenant.id)
      .order("created_at")
      .order("id"),
  ]);
  if (areas.error || tables.error || elements.error) return { ok: false, error: "unavailable" };
  const as = z.array(areaSchema).safeParse(areas.data);
  const ts = z.array(diningTableSchema).safeParse(tables.data);
  const es = z.array(mapElementSchema).safeParse(elements.data);
  if (!as.success || !ts.success || !es.success) return { ok: false, error: "unavailable" };

  const byArea = new Map<string, TablesEditorArea>(
    as.data.map((a) => [a.id, { ...a, tables: [], map_elements: [] }]),
  );
  let tableCount = 0;
  for (const t of ts.data) {
    // defence in depth: the query already leaves archived tables out
    if (t.archived_at !== null || t.area_id === null) continue;
    const a = byArea.get(t.area_id);
    if (!a) continue;
    a.tables.push(t);
    tableCount++;
  }
  // "T2" before "T10": the database sorts as text
  for (const a of byArea.values()) {
    a.tables.sort((x, y) => x.label.localeCompare(y.label, undefined, { numeric: true }));
  }
  for (const e of es.data) byArea.get(e.area_id)?.map_elements.push(e);

  return {
    ok: true,
    data: {
      tenant: { id: gate.tenant.id, slug: gate.tenant.slug },
      viewerRole: gate.role,
      areas: [...byArea.values()],
      counts: {
        areas: as.data.length,
        tables: tableCount,
        plan: { maxAreas: PLAN_LIMITS[gate.planCode].max_areas },
        caps: {
          areas: MAX_AREAS_PER_TENANT,
          tables: MAX_TABLES_PER_TENANT,
          mapElementsPerArea: MAX_MAP_ELEMENTS_PER_AREA,
        },
      },
    },
  };
}
