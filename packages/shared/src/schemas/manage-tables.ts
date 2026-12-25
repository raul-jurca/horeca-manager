import { z } from "zod";
import {
  AREA_GRID_MAX,
  AREA_GRID_MIN,
  DELETE_TABLE_RESULTS,
  MAP_ELEMENT_LABEL_MAX,
  MAP_ELEMENT_SIZE_MAX,
  TABLES_EVENT_ACTIONS,
  TABLES_EVENT_KINDS,
  TABLES_POSITION_MAX,
  TABLE_LABEL_MAX,
  TABLE_SEATS_MAX,
  TABLE_SIZE_MAX,
} from "../constants";
import type { Database } from "../db.types";
import { idSchema } from "./common";
import {
  areaSchema,
  diningTableSchema,
  mapElementKindSchema,
  mapElementSchema,
  tableShapeSchema,
} from "./floor";

/**
 * Areas, tables and map elements (spec 006, part 006c): input and result schemas of the nine definer functions of
 * migration 20270110000100. The tenant id of every call comes from the route on the server, never from the client, so
 * the input schemas carry no tenant id. `version` is the row's `updated_at` exactly as the API returned it (a string,
 * never rounded through a Date): the database compares it for equality and answers MG005 when it differs.
 */

type Functions = Database["public"]["Functions"];

// A control or bidirectional-override character (private.manage_text_ok).
const NO_CONTROL = /^[^\p{Cc}\u061c\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]*$/u;

/**
 * The `updated_at` that was read, passed back verbatim. One shape only: what PostgREST (`T`, `+00:00`) or Postgres
 * (space, `+00`) writes for a timestamptz: seconds, at most 6 fractional digits (microseconds), an offset. A date
 * without a time, a missing offset or a 7th fractional digit is refused (the database would round it and answer MG005).
 */
export const versionSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(\.\d{1,6})?(Z|[+-]\d{2}(:?\d{2})?)$/);

const areaName = z
  .string()
  .trim()
  .min(1, "Name is required")
  .max(120)
  .regex(NO_CONTROL, "Invalid characters");
const gridSize = z.number().int().min(AREA_GRID_MIN).max(AREA_GRID_MAX);
const position = z.number().int().min(0).max(TABLES_POSITION_MAX);

/** `manage_upsert_area`; `area_id` null creates (then `version` is ignored and the plan's `max_areas` applies). */
export const upsertAreaInputSchema = z.object({
  area_id: idSchema.nullable(),
  version: versionSchema.nullable(),
  name: areaName,
  grid_width: gridSize,
  grid_height: gridSize,
});
export type UpsertAreaInput = z.infer<typeof upsertAreaInputSchema>;

/** `manage_move_area`: `to_index` is the 0-based place; the database clamps it. */
export const moveAreaInputSchema = z.object({
  area_id: idSchema,
  to_index: z.number().int().min(0).max(10_000),
});
export type MoveAreaInput = z.infer<typeof moveAreaInputSchema>;

/** `manage_delete_area`: MG003 while the area has active tables or map elements. */
export const deleteAreaInputSchema = z.object({ area_id: idSchema });

const tableFields = {
  area_id: idSchema,
  label: z
    .string()
    .trim()
    .min(1, "Label is required")
    .max(TABLE_LABEL_MAX)
    .regex(NO_CONTROL, "Invalid characters"),
  seats: z.number().int().min(1).max(TABLE_SEATS_MAX),
  shape: tableShapeSchema,
  width: z.number().int().min(1).max(TABLE_SIZE_MAX),
  height: z.number().int().min(1).max(TABLE_SIZE_MAX),
  pos_x: position,
  pos_y: position,
};
/** The shape rules of `dining_tables` (square: equal sides; stool: 1x1 with one seat), checked again by the database. */
const shapeRules = (
  v: { shape: string; width: number; height: number; seats: number },
  ctx: z.RefinementCtx,
) => {
  if (v.shape === "square" && v.width !== v.height) {
    ctx.addIssue({ code: "custom", path: ["height"], message: "A square table has equal sides" });
  }
  if (v.shape === "stool" && (v.width !== 1 || v.height !== 1)) {
    ctx.addIssue({ code: "custom", path: ["width"], message: "A stool is 1 by 1" });
  }
  if (v.shape === "stool" && v.seats !== 1) {
    ctx.addIssue({ code: "custom", path: ["seats"], message: "A stool has one seat" });
  }
};

/** `manage_upsert_table`; `table_id` null creates. An update replaces every field and passes the version it read. */
export const upsertTableInputSchema = z
  .object({ table_id: idSchema.nullable(), version: versionSchema.nullable(), ...tableFields })
  .superRefine(shapeRules);
export type UpsertTableInput = z.infer<typeof upsertTableInputSchema>;

/** `manage_move_table`: saving a drag writes only the position (and the area, when it changes). */
export const moveTableInputSchema = z.object({
  table_id: idSchema,
  version: versionSchema,
  pos_x: position,
  pos_y: position,
  area_id: idSchema.nullish(),
});
export type MoveTableInput = z.infer<typeof moveTableInputSchema>;

/** `manage_delete_table`: archives when the table has history, deletes otherwise; MG006 while it is in use. */
export const deleteTableInputSchema = z.object({ table_id: idSchema });
export const deleteTableResultSchema = z.enum(DELETE_TABLE_RESULTS);

/** `manage_upsert_map_element`; `element_id` null creates. A blank label is stored as none. */
export const upsertMapElementInputSchema = z.object({
  element_id: idSchema.nullable(),
  version: versionSchema.nullable(),
  area_id: idSchema,
  kind: mapElementKindSchema,
  label: z
    .string()
    .trim()
    .max(MAP_ELEMENT_LABEL_MAX)
    .regex(NO_CONTROL, "Invalid characters")
    .nullish()
    .transform((v) => (v ? v : null)),
  width: z.number().int().min(1).max(MAP_ELEMENT_SIZE_MAX),
  height: z.number().int().min(1).max(MAP_ELEMENT_SIZE_MAX),
  pos_x: position,
  pos_y: position,
});
export type UpsertMapElementInput = z.infer<typeof upsertMapElementInputSchema>;

export const moveMapElementInputSchema = z.object({
  element_id: idSchema,
  version: versionSchema,
  pos_x: position,
  pos_y: position,
  area_id: idSchema.nullish(),
});
export type MoveMapElementInput = z.infer<typeof moveMapElementInputSchema>;
export const deleteMapElementInputSchema = z.object({ element_id: idSchema });

/** The rows the writers return (the next `updated_at` is the next version). */
export const manageAreaSchema = areaSchema satisfies z.ZodType<
  NonNullable<Functions["manage_upsert_area"]["Returns"]>,
  unknown
>;
export const manageTableSchema = diningTableSchema satisfies z.ZodType<
  NonNullable<Functions["manage_upsert_table"]["Returns"]>,
  unknown
>;
export const manageMapElementSchema = mapElementSchema satisfies z.ZodType<
  NonNullable<Functions["manage_upsert_map_element"]["Returns"]>,
  unknown
>;

/** The Realtime payload of `tenant:<id>:tables`, event `tables`: ids only. */
export const tablesEventSchema = z.object({
  id: idSchema,
  kind: z.enum(TABLES_EVENT_KINDS),
  action: z.enum(TABLES_EVENT_ACTIONS),
});
export type TablesEvent = z.infer<typeof tablesEventSchema>;
