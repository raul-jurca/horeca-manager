import { z } from "zod";
import { PUBLIC_PAGE_MENU_MAX_ITEMS, PUBLIC_PAGE_MENU_TITLE_MAX } from "../constants";
import { allergenSchema, dietarySchema } from "./menu";
import { idSchema } from "./common";

/**
 * The menu on the public page (spec 006 AC 13a, 13b; migration 20270109000000). The tenant id comes from the route on
 * the server, never from the client, so the input carries none.
 *
 * Errors of the publish: 42501 and PL001 (role, plan), MG017 (no manage session), 22023 (details shown, title, item_ids:
 * null or duplicate ids), MG009 (more than 4 ids), MG010 (an id is not a non-archived dish of this tenant).
 */

// No control or bidirectional characters (private.manage_text_ok); the database trims and turns blank into null.
const NO_CONTROL = /^[^\p{Cc}\u061c\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]*$/u;

/** `manage_publish_public_page_menu(p_tenant_id, p_shown, p_title, p_item_ids)`. */
export const publishPublicPageMenuInputSchema = z.object({
  shown: z.boolean(),
  title: z
    .string()
    .trim()
    .max(PUBLIC_PAGE_MENU_TITLE_MAX, `At most ${PUBLIC_PAGE_MENU_TITLE_MAX} characters`)
    .regex(NO_CONTROL, "Invalid characters")
    .nullish()
    .transform((v) => (v ? v : null)),
  item_ids: z
    .array(idSchema)
    .max(PUBLIC_PAGE_MENU_MAX_ITEMS, `At most ${PUBLIC_PAGE_MENU_MAX_ITEMS} dishes`)
    .refine(
      (ids) => new Set(ids.map((i) => i.toLowerCase())).size === ids.length,
      "Duplicate dishes",
    ),
});
export type PublishPublicPageMenuInput = z.input<typeof publishPublicPageMenuInputSchema>;

/** One dish of the public section (`public_page_menu_section`), in the published order. */
export const publicPageMenuItemSchema = z.object({
  id: idSchema,
  name: z.string(),
  description: z.string().nullable(),
  price_minor: z.number().int(),
  currency: z.string(),
  allergens: z.array(allergenSchema),
  dietary: z.array(dietarySchema),
  featured: z.boolean(),
});

/**
 * `public_page_menu_section(p_tenant_id)`, readable by anyone. `shown` false, or no item: no section (keep the "See the
 * menu" button). A null title shows PUBLIC_PAGE_MENU_DEFAULT_TITLE.
 */
export const publicPageMenuSectionSchema = z.object({
  shown: z.boolean(),
  title: z.string().nullable(),
  items: z.array(publicPageMenuItemSchema),
});
export type PublicPageMenuSection = z.infer<typeof publicPageMenuSectionSchema>;

/** A picked dish in the admin view: the public fields plus `available` (false: not shown until it is back) and its category. */
export const publicPageMenuAdminItemSchema = publicPageMenuItemSchema.extend({
  available: z.boolean(),
  category_id: idSchema,
});

/**
 * `manage_get_public_page_menu` and the answer of the publish. Picked dishes that are archived or deleted are dropped;
 * unavailable ones stay, flagged. Nothing published yet: shown true (the column default), no title, `updated_at` null, no items.
 */
export const publicPageMenuAdminViewSchema = z.object({
  shown: z.boolean(),
  title: z.string().nullable(),
  updated_at: z.string().nullable(),
  items: z.array(publicPageMenuAdminItemSchema),
});
export type PublicPageMenuAdminView = z.infer<typeof publicPageMenuAdminViewSchema>;
