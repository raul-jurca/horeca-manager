import { z } from "zod";
import type { Database } from "../db.types";
import {
  INT4_MAX,
  idSchema,
  labelSchema,
  nameSchema,
  sortOrderSchema,
  timestampSchema,
} from "./common";

type Tables = Database["public"]["Tables"];

export const areaSchema = z.object({
  id: idSchema,
  tenant_id: idSchema,
  name: nameSchema,
  sort_order: sortOrderSchema,
  /** Canvas size in grid units; mirrors `check (grid_* between 4 and 200)`. */
  grid_width: z.number().int().min(4).max(200),
  grid_height: z.number().int().min(4).max(200),
  created_at: timestampSchema,
  updated_at: timestampSchema,
}) satisfies z.ZodType<Tables["areas"]["Row"]>;
export type Area = z.infer<typeof areaSchema>;

/** Mirrors `check (shape in ('square', 'rectangle', 'stool'))`. */
export const TABLE_SHAPES = ["square", "rectangle", "stool"] as const;
export const tableShapeSchema = z.enum(TABLE_SHAPES);
export type TableShape = z.infer<typeof tableShapeSchema>;

export const diningTableSchema = z.object({
  id: idSchema,
  tenant_id: idSchema,
  /** Null only for an archived table whose area was deleted (`dining_tables_active_has_area`). */
  area_id: idSchema.nullable(),
  label: labelSchema,
  seats: z.number().int().positive().max(INT4_MAX),
  pos_x: z.number().int().min(-INT4_MAX).max(INT4_MAX),
  pos_y: z.number().int().min(-INT4_MAX).max(INT4_MAX),
  shape: tableShapeSchema,
  /** Size in grid units, 1-20. Square: width = height. Stool: 1x1 with 1 seat. */
  width: z.number().int().min(1).max(20),
  height: z.number().int().min(1).max(20),
  /** Set when the table was archived (spec 006 Q-W): it has history, so it is hidden, never deleted. */
  archived_at: timestampSchema.nullable(),
  created_at: timestampSchema,
  updated_at: timestampSchema,
}) satisfies z.ZodType<Tables["dining_tables"]["Row"]>;
export type DiningTable = z.infer<typeof diningTableSchema>;

/** Mirrors `check (kind in ('bar', 'wall', 'entrance'))`. */
export const MAP_ELEMENT_KINDS = ["bar", "wall", "entrance"] as const;
export const mapElementKindSchema = z.enum(MAP_ELEMENT_KINDS);
export type MapElementKind = z.infer<typeof mapElementKindSchema>;

/** Read-only for clients: every write is a manage_* definer (`manage-tables.ts`). */
export const mapElementSchema = z.object({
  id: idSchema,
  tenant_id: idSchema,
  area_id: idSchema,
  kind: mapElementKindSchema,
  pos_x: z.number().int().min(0).max(INT4_MAX),
  pos_y: z.number().int().min(0).max(INT4_MAX),
  width: z.number().int().min(1).max(200),
  height: z.number().int().min(1).max(200),
  label: z.string().min(1).max(40).nullable(),
  created_at: timestampSchema,
  updated_at: timestampSchema,
}) satisfies z.ZodType<Tables["map_elements"]["Row"]>;
export type MapElement = z.infer<typeof mapElementSchema>;
