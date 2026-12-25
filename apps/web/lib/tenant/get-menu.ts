import "server-only";
import { cache } from "react";
import { cacheLife, cacheTag } from "next/cache";
import { idSchema, menuCategorySchema, menuItemSchema } from "@repo/shared";
import type { MenuCategory, MenuItem } from "@repo/shared";
import { createPublicClient } from "@/lib/supabase/public";

export type MenuCategoryWithItems = MenuCategory & { items: MenuItem[] };

/**
 * Cross-request cache with the public client (menu is world-readable). Includes
 * unavailable items (`available: false`); callers decide how to show them.
 * Invalidate with `revalidateTag('tenant:<id>:menu')` after menu edits.
 */
async function fetchMenu(tenantId: string): Promise<MenuCategoryWithItems[]> {
  "use cache";
  cacheTag(`tenant:${tenantId}:menu`);
  cacheLife("minutes");

  const supabase = createPublicClient();
  const [categories, items] = await Promise.all([
    supabase
      .from("menu_categories")
      .select("*")
      .eq("tenant_id", tenantId)
      .order("sort_order")
      .order("name"),
    supabase
      .from("menu_items")
      .select("*")
      .eq("tenant_id", tenantId)
      .is("archived_at", null) // RLS hides archived items already; the filter keeps that visible here (spec 006 AC 11)
      .order("sort_order")
      .order("name"),
  ]);
  if (categories.error) throw new Error(`Failed to load menu: ${categories.error.message}`);
  if (items.error) throw new Error(`Failed to load menu: ${items.error.message}`);

  const parsedItems = menuItemSchema.array().parse(items.data);
  return menuCategorySchema
    .array()
    .parse(categories.data)
    .map((category) => ({
      ...category,
      items: parsedItems.filter((item) => item.category_id === category.id),
    }));
}

/** Categories by sort_order, each with its items by sort_order. */
export const getMenu = cache(async (tenantId: string): Promise<MenuCategoryWithItems[]> => {
  return fetchMenu(idSchema.parse(tenantId));
});
