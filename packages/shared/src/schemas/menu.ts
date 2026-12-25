import { z } from "zod";
import type { Database } from "../db.types";
import { ALLERGENS, DIETARY } from "../constants";
import { INT4_MAX, idSchema, nameSchema, sortOrderSchema, timestampSchema } from "./common";
import { stationSchema } from "./pos";

type Tables = Database["public"]["Tables"];

export const menuCategorySchema = z.object({
  id: idSchema,
  tenant_id: idSchema,
  name: nameSchema,
  sort_order: sortOrderSchema,
  station: stationSchema,
  created_at: timestampSchema,
  updated_at: timestampSchema,
}) satisfies z.ZodType<Tables["menu_categories"]["Row"]>;
export type MenuCategory = z.infer<typeof menuCategorySchema>;

export const menuCategoryInputSchema = z.object({
  name: nameSchema,
  sort_order: sortOrderSchema.default(0),
  station: stationSchema.default("kitchen"),
});
export type MenuCategoryInput = z.infer<typeof menuCategoryInputSchema>;

const allergenCodes = ALLERGENS.map((a) => a.code) as [
  (typeof ALLERGENS)[number]["code"],
  ...(typeof ALLERGENS)[number]["code"][],
];
const dietaryCodes = DIETARY.map((d) => d.code) as [
  (typeof DIETARY)[number]["code"],
  ...(typeof DIETARY)[number]["code"][],
];
/** Mirrors `menu_items_allergens_valid`. */
export const allergenSchema = z.enum(allergenCodes);
/** Mirrors `menu_items_dietary_valid`. */
export const dietarySchema = z.enum(dietaryCodes);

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
  allergens: z.array(allergenSchema),
  dietary: z.array(dietarySchema),
  /** The "House recommendation" star (spec 006 AC 10). */
  featured: z.boolean(),
  /** Set when an item with history is retired; clients never read such a row (RLS), definers can. */
  archived_at: timestampSchema.nullable(),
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
  allergens: z.array(allergenSchema).default([]),
  dietary: z.array(dietarySchema).default([]),
});
export type MenuItemInput = z.infer<typeof menuItemInputSchema>;
