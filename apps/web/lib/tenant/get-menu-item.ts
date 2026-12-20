import "server-only";
import { cache } from "react";
import { idSchema } from "@repo/shared";
import type { MenuItem } from "@repo/shared";
import { getMenu } from "./get-menu";

export type MenuItemDetail = MenuItem & { categoryName: string };

/**
 * One item with its category name, read from the cached menu (no extra query).
 * Null for a malformed id, an unknown item, or an item of another tenant: the
 * menu is already scoped to `tenantId`, so a foreign id simply is not in it.
 */
export const getMenuItem = cache(
  async (tenantId: string, itemId: string): Promise<MenuItemDetail | null> => {
    const parsedId = idSchema.safeParse(itemId);
    if (!parsedId.success) return null;
    for (const { items, ...category } of await getMenu(tenantId)) {
      const found = items.find((i) => i.id === parsedId.data);
      if (found) return { ...found, categoryName: category.name };
    }
    return null;
  },
);
