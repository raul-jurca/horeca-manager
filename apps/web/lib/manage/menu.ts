import "server-only";
import { z } from "zod";
import {
  deleteCategoryInputSchema,
  deleteItemInputSchema,
  deleteItemResultSchema,
  idSchema,
  manageCategorySchema,
  manageItemSchema,
  moveCategoryInputSchema,
  moveItemInputSchema,
  upsertCategoryInputSchema,
  setItemFeaturedSchema,
  upsertItemInputSchema,
  type DeleteItemResult,
  type MenuCategory,
  type MenuItem,
  type TenantMoneyFormat,
  type TenantRole,
} from "@repo/shared";
import { requireManagePage } from "@/lib/auth/require-manage";
import { createClient } from "@/lib/supabase/server";
import { first, menuTags, nullable, runManage } from "./run";

/**
 * The logic of `/manage/menu` (spec 006 AC 9-13), called by the Server Actions in
 * `app/r/[tenant]/manage/menu/actions.ts` and by the page. Every writer drops `tenant:<id>:menu`. The POS and the QR
 * menu read the menu per request or through that tag; there is no Realtime topic for the menu (U13 adds `:tables`
 * only), so nothing is broadcast.
 */

/** Create (`category_id` null) or rename / change the station of a category. Lines already added keep their station. */
export async function upsertCategory(slug: string, input: unknown) {
  return runManage({
    slug,
    schema: upsertCategoryInputSchema,
    input,
    call: ({ ctx, supabase }, a) =>
      supabase.rpc("manage_upsert_category", {
        p_tenant_id: ctx.tenant.id,
        p_category_id: nullable(a.category_id),
        p_name: a.name,
        p_station: a.station,
      }),
    shape: (d): MenuCategory | null => {
      const row = manageCategorySchema.safeParse(first(d));
      return row.success ? row.data : null;
    },
    tags: menuTags,
  });
}

/** Move a category to a 0-based place (the database clamps it). Answers every category in the new order. */
export async function moveCategory(slug: string, input: unknown) {
  return runManage({
    slug,
    schema: moveCategoryInputSchema,
    input,
    call: ({ ctx, supabase }, a) =>
      supabase.rpc("manage_move_category", {
        p_tenant_id: ctx.tenant.id,
        p_category_id: a.category_id,
        p_to_index: a.to_index,
      }),
    shape: (d): MenuCategory[] | null => {
      const rows = z.array(manageCategorySchema).safeParse(d);
      return rows.success ? rows.data : null;
    },
    tags: menuTags,
  });
}

/** Delete an empty category (`category_not_empty` while it has non-archived items). Answers its id. */
export async function deleteCategory(slug: string, input: unknown) {
  return runManage({
    slug,
    schema: deleteCategoryInputSchema,
    input,
    call: ({ ctx, supabase }, a) =>
      supabase.rpc("manage_delete_category", {
        p_tenant_id: ctx.tenant.id,
        p_category_id: a.category_id,
      }),
    shape: (d): string | null => {
      const id = idSchema.safeParse(d);
      return id.success ? id.data : null;
    },
    tags: menuTags,
  });
}

/**
 * Create (`item_id` null) or edit an item. The price is minor units of the restaurant's currency (the currency is not
 * an argument). `available` / `featured` null leave an existing item as it is (and default to true / false on create).
 */
export async function upsertItem(slug: string, input: unknown) {
  return runManage({
    slug,
    schema: upsertItemInputSchema,
    input,
    call: ({ ctx, supabase }, a) =>
      supabase.rpc("manage_upsert_item", {
        p_tenant_id: ctx.tenant.id,
        p_item_id: nullable(a.item_id),
        p_category_id: a.category_id,
        p_name: a.name,
        p_description: nullable(a.description),
        p_price_minor: a.price_minor,
        p_allergens: a.allergens,
        p_dietary: a.dietary,
        p_available: nullable(a.available),
        p_featured: nullable(a.featured),
      }),
    shape: (d): MenuItem | null => {
      const row = manageItemSchema.safeParse(first(d));
      return row.success ? row.data : null;
    },
    tags: menuTags,
  });
}

/**
 * Flip the Recommended star and nothing else (`manage_set_item_featured`), so a tap never resends, and so never
 * overwrites, a concurrent edit of the item. Answers the item.
 */
export async function setItemFeatured(slug: string, input: unknown) {
  return runManage({
    slug,
    schema: setItemFeaturedSchema,
    input,
    call: ({ ctx, supabase }, a) =>
      supabase.rpc("manage_set_item_featured", {
        p_tenant_id: ctx.tenant.id,
        p_item_id: a.item_id,
        p_featured: a.featured,
      }),
    shape: (d): MenuItem | null => {
      const row = manageItemSchema.safeParse(first(d));
      return row.success ? row.data : null;
    },
    tags: menuTags,
  });
}

/** Move an item inside its category. Answers the category's items in the new order. */
export async function moveItem(slug: string, input: unknown) {
  return runManage({
    slug,
    schema: moveItemInputSchema,
    input,
    call: ({ ctx, supabase }, a) =>
      supabase.rpc("manage_move_item", {
        p_tenant_id: ctx.tenant.id,
        p_item_id: a.item_id,
        p_to_index: a.to_index,
      }),
    shape: (d): MenuItem[] | null => {
      const rows = z.array(manageItemSchema).safeParse(d);
      return rows.success ? rows.data : null;
    },
    tags: menuTags,
  });
}

/** Delete an item, or archive it when an order line references it (Q-W). Answers `deleted` or `archived`. */
export async function deleteItem(slug: string, input: unknown) {
  return runManage({
    slug,
    schema: deleteItemInputSchema,
    input,
    call: ({ ctx, supabase }, a) =>
      supabase.rpc("manage_delete_item", { p_tenant_id: ctx.tenant.id, p_item_id: a.item_id }),
    shape: (d): DeleteItemResult | null => {
      const r = deleteItemResultSchema.safeParse(d);
      return r.success ? r.data : null;
    },
    tags: menuTags,
  });
}

export type MenuAdminCategory = MenuCategory & { item_count: number };
export type MenuAdminPageData = {
  tenant: { id: string; slug: string };
  viewerRole: TenantRole;
  /** Prices are typed and shown in this format; `format.currency` fixes the decimals. */
  format: TenantMoneyFormat;
  /** In `sort_order`; `item_count` counts the non-archived items (the "All 42" and per-tab counts use these). */
  categories: MenuAdminCategory[];
  /** Non-archived items, by category order then `sort_order`; carries `available` and `featured`. */
  items: MenuItem[];
  total: number;
};

/**
 * Everything the menu admin page shows (AC 12). Page guard as the staff page. Archived items are never listed: the
 * select policy hides them from every client, and the query filters them as well. Any failed or malformed read fails
 * the load (`unavailable`).
 */
export async function loadMenuAdminPage(
  slug: string,
  next = "/manage/menu",
): Promise<{ ok: true; data: MenuAdminPageData } | { ok: false; error: "unavailable" }> {
  const gate = await requireManagePage(slug, "menu_admin", { next });
  const supabase = await createClient();
  const [categories, items] = await Promise.all([
    supabase
      .from("menu_categories")
      .select("*")
      .eq("tenant_id", gate.tenant.id)
      .order("sort_order")
      .order("name"),
    supabase
      .from("menu_items")
      .select("*")
      .eq("tenant_id", gate.tenant.id)
      .is("archived_at", null)
      .order("sort_order")
      .order("name"),
  ]);
  if (categories.error || items.error) return { ok: false, error: "unavailable" };
  const cats = z.array(manageCategorySchema).safeParse(categories.data);
  const its = z.array(manageItemSchema).safeParse(items.data);
  if (!cats.success || !its.success) return { ok: false, error: "unavailable" };

  const rank = new Map(cats.data.map((c, i) => [c.id, i]));
  // defence in depth: the query and the select policy already leave archived items out
  const live = its.data.filter((i) => i.archived_at === null && rank.has(i.category_id));
  const ordered = [...live].sort(
    (a, b) => rank.get(a.category_id)! - rank.get(b.category_id)! || a.sort_order - b.sort_order,
  );
  const counts = new Map<string, number>();
  for (const i of ordered) counts.set(i.category_id, (counts.get(i.category_id) ?? 0) + 1);
  return {
    ok: true,
    data: {
      tenant: { id: gate.tenant.id, slug: gate.tenant.slug },
      viewerRole: gate.role,
      format: gate.tenant.format,
      categories: cats.data.map((c) => ({ ...c, item_count: counts.get(c.id) ?? 0 })),
      items: ordered,
      total: ordered.length,
    },
  };
}
