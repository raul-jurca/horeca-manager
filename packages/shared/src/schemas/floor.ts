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
  created_at: timestampSchema,
  updated_at: timestampSchema,
}) satisfies z.ZodType<Tables["areas"]["Row"]>;
export type Area = z.infer<typeof areaSchema>;

/** Client-writable fields only; tenant_id always comes from the route, never the client. */
export const areaInputSchema = z.object({
  name: nameSchema,
  sort_order: sortOrderSchema.default(0),
});
export type AreaInput = z.infer<typeof areaInputSchema>;

export const diningTableSchema = z.object({
  id: idSchema,
  tenant_id: idSchema,
  area_id: idSchema,
  label: labelSchema,
  seats: z.number().int().positive().max(INT4_MAX),
  pos_x: z.number().int().min(-INT4_MAX).max(INT4_MAX),
  pos_y: z.number().int().min(-INT4_MAX).max(INT4_MAX),
  created_at: timestampSchema,
  updated_at: timestampSchema,
}) satisfies z.ZodType<Tables["dining_tables"]["Row"]>;
export type DiningTable = z.infer<typeof diningTableSchema>;

export const diningTableInputSchema = z.object({
  area_id: idSchema,
  label: labelSchema,
  seats: z.number().int().positive().max(INT4_MAX),
  pos_x: z.number().int().min(-INT4_MAX).max(INT4_MAX).default(0),
  pos_y: z.number().int().min(-INT4_MAX).max(INT4_MAX).default(0),
});
export type DiningTableInput = z.infer<typeof diningTableInputSchema>;
