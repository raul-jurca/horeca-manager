import { z } from "zod";
import type { Database } from "../db.types";
import { INT4_MAX, idSchema, nameSchema, sortOrderSchema, timestampSchema } from "./common";

type Tables = Database["public"]["Tables"];

export const menuCategorySchema = z.object({
  id: idSchema,
  tenant_id: idSchema,
  name: nameSchema,
  sort_order: sortOrderSchema,
  created_at: timestampSchema,
  updated_at: timestampSchema,
}) satisfies z.ZodType<Tables["menu_categories"]["Row"]>;
export type MenuCategory = z.infer<typeof menuCategorySchema>;

export const menuCategoryInputSchema = z.object({
  name: nameSchema,
  sort_order: sortOrderSchema.default(0),
});
export type MenuCategoryInput = z.infer<typeof menuCategoryInputSchema>;

/** Mirrors `check (length(description) <= 1000)`. */
const descriptionSchema = z.string().max(1000);
/** Mirrors `currency ~ '^[A-Z]{3}$'`. */
export const currencySchema = z
  .string()
  .regex(/^[A-Z]{3}$/, "Use a 3-letter uppercase currency code");
/** Price in minor units (bani for RON). */
export const priceMinorSchema = z.number().int().min(0).max(INT4_MAX);

export const menuItemSchema = z.object({
  id: idSchema,
  tenant_id: idSchema,
  category_id: idSchema,
  name: nameSchema,
  description: descriptionSchema.nullable(),
  price_minor: priceMinorSchema,
  currency: currencySchema,
  available: z.boolean(),
  sort_order: sortOrderSchema,
  created_at: timestampSchema,
  updated_at: timestampSchema,
}) satisfies z.ZodType<Tables["menu_items"]["Row"]>;
export type MenuItem = z.infer<typeof menuItemSchema>;

export const menuItemInputSchema = z.object({
  category_id: idSchema,
  name: nameSchema,
  description: descriptionSchema.nullable().default(null),
  price_minor: priceMinorSchema,
  currency: currencySchema.default("RON"),
  available: z.boolean().default(true),
  sort_order: sortOrderSchema.default(0),
});
export type MenuItemInput = z.infer<typeof menuItemInputSchema>;
