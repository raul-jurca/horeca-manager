"use server";

import * as tables from "@/lib/manage/tables";

/**
 * Server Actions of `/manage/tables` (spec 006 AC 14-20). Thin on purpose: the logic is in `lib/manage/tables.ts`.
 * Each takes the route slug and one input object and returns `{ ok: true, data } | { ok: false, error, detail?,
 * holder? }` (error keys: `lib/manage/tables-errors.ts`). Every call starts with `requireManage(slug,
 * "tables_admin")`. `version` is the row's `updated_at` exactly as it was read; every writer answers the row with
 * its next version.
 *
 * - `upsertAreaAction(slug, { area_id | null, version | null, name, grid_width, grid_height })` -> `Area`
 * - `moveAreaAction(slug, { area_id, to_index })` -> `Area[]` (new order)
 * - `deleteAreaAction(slug, { area_id })` -> area id (`area_not_empty`)
 * - `upsertTableAction(slug, { table_id | null, version | null, area_id, label, seats, shape, width, height, pos_x,
 *   pos_y })` -> `DiningTable`
 * - `moveTableAction(slug, { table_id, version, pos_x, pos_y, area_id? })` -> `DiningTable`
 * - `deleteTableAction(slug, { table_id })` -> `"deleted" | "archived"` (`table_in_use` with `holder`)
 * - `upsertMapElementAction(slug, { element_id | null, version | null, area_id, kind, label?, width, height, pos_x,
 *   pos_y })` -> `MapElement`
 * - `moveMapElementAction(slug, { element_id, version, pos_x, pos_y, area_id? })` -> `MapElement`
 * - `deleteMapElementAction(slug, { element_id })` -> element id
 */
export async function upsertAreaAction(slug: string, input: unknown) {
  return tables.upsertArea(slug, input);
}
export async function moveAreaAction(slug: string, input: unknown) {
  return tables.moveArea(slug, input);
}
export async function deleteAreaAction(slug: string, input: unknown) {
  return tables.deleteArea(slug, input);
}
export async function upsertTableAction(slug: string, input: unknown) {
  return tables.upsertTable(slug, input);
}
export async function moveTableAction(slug: string, input: unknown) {
  return tables.moveTable(slug, input);
}
export async function deleteTableAction(slug: string, input: unknown) {
  return tables.deleteTable(slug, input);
}
export async function upsertMapElementAction(slug: string, input: unknown) {
  return tables.upsertMapElement(slug, input);
}
export async function moveMapElementAction(slug: string, input: unknown) {
  return tables.moveMapElement(slug, input);
}
export async function deleteMapElementAction(slug: string, input: unknown) {
  return tables.deleteMapElement(slug, input);
}
