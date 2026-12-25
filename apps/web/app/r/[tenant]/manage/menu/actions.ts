"use server";

import * as menu from "@/lib/manage/menu";
import * as publicMenu from "@/lib/manage/public-menu";

/**
 * Server Actions of `/manage/menu` (spec 006 AC 9-13). Thin on purpose: the logic is in `lib/manage/menu.ts`. Each
 * takes the route slug and one input object and returns `{ ok: true, data } | { ok: false, error, detail? }` (error
 * keys: `lib/manage/settings-errors.ts`). Every call starts with `requireManage`.
 *
 * - `upsertCategoryAction(slug, { category_id | null, name, station })` -> `MenuCategory`
 * - `moveCategoryAction(slug, { category_id, to_index })` -> `MenuCategory[]` (new order)
 * - `deleteCategoryAction(slug, { category_id })` -> category id (`category_not_empty`)
 * - `upsertItemAction(slug, { item_id | null, category_id, name, description?, price_minor, allergens, dietary,
 *   available | null, featured | null })` -> `MenuItem`
 * - `setItemFeaturedAction(slug, { item_id, featured })` -> `MenuItem` (the star only)
 * - `moveItemAction(slug, { item_id, to_index })` -> `MenuItem[]` (the category's items in the new order)
 * - `deleteItemAction(slug, { item_id })` -> `"deleted" | "archived"`
 * - `publishPublicPageMenuAction(slug, { shown, title, item_ids })` -> `PublicPageMenuAdminView` (spec 006 AC 13a;
 *   `too_many_public_items`, `not_found`)
 */
export async function upsertCategoryAction(slug: string, input: unknown) {
  return menu.upsertCategory(slug, input);
}
export async function moveCategoryAction(slug: string, input: unknown) {
  return menu.moveCategory(slug, input);
}
export async function deleteCategoryAction(slug: string, input: unknown) {
  return menu.deleteCategory(slug, input);
}
export async function upsertItemAction(slug: string, input: unknown) {
  return menu.upsertItem(slug, input);
}
export async function setItemFeaturedAction(slug: string, input: unknown) {
  return menu.setItemFeatured(slug, input);
}
export async function moveItemAction(slug: string, input: unknown) {
  return menu.moveItem(slug, input);
}
export async function deleteItemAction(slug: string, input: unknown) {
  return menu.deleteItem(slug, input);
}
export async function publishPublicPageMenuAction(slug: string, input: unknown) {
  return publicMenu.publishPublicPageMenu(slug, input);
}
