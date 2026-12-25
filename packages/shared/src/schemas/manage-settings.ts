import { z } from "zod";
import {
  DECIMAL_SEPARATORS,
  HOURS_MAX_ROWS,
  MAX_CURRENCY_SYMBOL_LENGTH,
  MAX_PRICE_MINOR,
  SYMBOL_POSITIONS,
  THOUSANDS_SEPARATORS,
} from "../constants";
import type { Database } from "../db.types";
import { PHONE_COUNTRIES } from "../phone";
import { allergenSchema, dietarySchema, menuCategorySchema, menuItemSchema } from "./menu";
import { idSchema } from "./common";
import { stationSchema } from "./pos";
import { TENANT_PHONE_FORMAT, timezoneSchema } from "./tenant";

/**
 * Settings and menu management (spec 006, part 006b): input and result schemas of the definer functions of migrations
 * 20270107000000 to 20270107000200. The tenant id of every call comes from the route on the server, never from the
 * client, so the input schemas carry no tenant id.
 */

type Functions = Database["public"]["Functions"];

// A control or bidirectional-override character (private.manage_text_ok); descriptions may keep line breaks.
const NO_CONTROL = /^[^\p{Cc}\u061c\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]*$/u;
const NO_CONTROL_MULTILINE =
  /^[^\u0001-\u0009\u000b\u000c\u000e-\u001f\u007f\u061c\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]*$/u;

/** A blank optional field is stored as null. */
const optionalText = (max: number, multiline = false) =>
  z
    .string()
    .trim()
    .max(max)
    .regex(multiline ? NO_CONTROL_MULTILINE : NO_CONTROL, "Invalid characters")
    .nullish()
    .transform((v) => (v ? v : null));

export const COUNTRY_CODES = Object.keys(PHONE_COUNTRIES) as [
  keyof typeof PHONE_COUNTRIES,
  ...(keyof typeof PHONE_COUNTRIES)[],
];
export const countrySchema = z.enum(COUNTRY_CODES);

/**
 * `manage_update_profile`. `timezone` and `country` are owner-only: leave them out (or send the stored values) for a
 * manager. A timezone change can be refused with MG008 (detail: orders, reservations, queue).
 */
export const profileInputSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Name is required")
    .max(120)
    .regex(NO_CONTROL, "Invalid characters"),
  description: optionalText(500, true),
  address: optionalText(200),
  phone: z
    .string()
    .trim()
    .max(40)
    .regex(TENANT_PHONE_FORMAT, "Use a phone number like +40 21 555 0101")
    .nullish()
    .or(z.literal(""))
    .transform((v) => (v ? v : null)),
  timezone: timezoneSchema.optional(),
  country: countrySchema.optional(),
});
export type ProfileInput = z.infer<typeof profileInputSchema>;
export const manageProfileSchema = z.object({
  id: idSchema,
  slug: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  address: z.string().nullable(),
  phone: z.string().nullable(),
  timezone: z.string(),
  country: countrySchema,
}) satisfies z.ZodType<NonNullable<Functions["manage_update_profile"]["Returns"]>, unknown>;
export type ManageProfile = z.infer<typeof manageProfileSchema>;

/**
 * `manage_get_profile`: the stored profile for the settings form. `country` and `is_demo` are not client-readable
 * any other way; the money display columns, description, address and phone are (column grants).
 */
export const manageProfileViewSchema = manageProfileSchema.extend({
  is_demo: z.boolean(),
}) satisfies z.ZodType<NonNullable<Functions["manage_get_profile"]["Returns"]>, unknown>;
export type ManageProfileView = z.infer<typeof manageProfileViewSchema>;

/** `set_tenant_money_display`: the currency itself is not an argument (platform admin only). */
export const moneyDisplayInputSchema = z
  .object({
    symbol: z.string().trim().min(1).max(MAX_CURRENCY_SYMBOL_LENGTH).regex(NO_CONTROL),
    position: z.enum(SYMBOL_POSITIONS),
    space: z.boolean(),
    decimal_separator: z.enum(DECIMAL_SEPARATORS),
    thousands_separator: z.enum(THOUSANDS_SEPARATORS),
  })
  .refine((v) => v.decimal_separator !== v.thousands_separator, {
    message: "The two separators must differ",
    path: ["thousands_separator"],
  });
export type MoneyDisplayInput = z.infer<typeof moneyDisplayInputSchema>;

/** A time on the 15-minute grid, "HH:MM" (the definer also takes "HH:MM:SS" with zero seconds). */
export const HOURS_TIME = /^([01][0-9]|2[0-3]):(00|15|30|45)(:00)?$/;
export const hoursRowInputSchema = z
  .object({
    weekday: z.number().int().min(0).max(6),
    opens_at: z.string().regex(HOURS_TIME, "Use a time like 18:30, in 15-minute steps"),
    closes_at: z.string().regex(HOURS_TIME, "Use a time like 18:30, in 15-minute steps"),
  })
  .refine((r) => r.opens_at.slice(0, 5) !== r.closes_at.slice(0, 5), {
    message: "Opening and closing time must differ",
    path: ["closes_at"],
  });
export type HoursRowInput = z.infer<typeof hoursRowInputSchema>;
/** `manage_replace_hours`: the whole week. `[]` is a week of "Closed". Overlaps are MG001, checked by the database. */
export const replaceHoursInputSchema = z.object({
  rows: z.array(hoursRowInputSchema).max(HOURS_MAX_ROWS),
});
export type ReplaceHoursInput = z.infer<typeof replaceHoursInputSchema>;

/** `manage_upsert_category`; `category_id` null creates. */
export const upsertCategoryInputSchema = z.object({
  category_id: idSchema.nullable(),
  name: z.string().trim().min(1, "Name is required").max(120).regex(NO_CONTROL),
  station: stationSchema,
});
export type UpsertCategoryInput = z.infer<typeof upsertCategoryInputSchema>;

/** `manage_move_category` and `manage_move_item`: `to_index` is the 0-based place; the database clamps it. */
export const moveCategoryInputSchema = z.object({
  category_id: idSchema,
  to_index: z.number().int().min(0).max(10_000),
});
export const moveItemInputSchema = z.object({
  item_id: idSchema,
  to_index: z.number().int().min(0).max(10_000),
});
export const deleteCategoryInputSchema = z.object({ category_id: idSchema });
export const deleteItemInputSchema = z.object({ item_id: idSchema });
/** `manage_set_item_featured`: the star only, so a tap never overwrites a concurrent edit of the item. */
export const setItemFeaturedSchema = z.object({ item_id: idSchema, featured: z.boolean() });
export type SetItemFeaturedInput = z.infer<typeof setItemFeaturedSchema>;

/**
 * `manage_upsert_item`; `item_id` null creates. The price is in minor units of the tenant's currency; there is no
 * currency field. `available` and `featured` null leave an existing item as it is.
 */
export const upsertItemInputSchema = z.object({
  item_id: idSchema.nullable(),
  category_id: idSchema,
  name: z.string().trim().min(1, "Name is required").max(120).regex(NO_CONTROL),
  description: optionalText(1000, true),
  price_minor: z.number().int().min(0).max(MAX_PRICE_MINOR),
  allergens: z.array(allergenSchema).default([]),
  dietary: z.array(dietarySchema).default([]),
  available: z.boolean().nullable().default(null),
  featured: z.boolean().nullable().default(null),
});
export type UpsertItemInput = z.infer<typeof upsertItemInputSchema>;

/** What `manage_delete_item` answers: the item was deleted, or archived because an order line references it. */
export const deleteItemResultSchema = z.enum(["deleted", "archived"]);
export type DeleteItemResult = z.infer<typeof deleteItemResultSchema>;

export { menuCategorySchema as manageCategorySchema, menuItemSchema as manageItemSchema };
