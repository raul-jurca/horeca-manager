import type { ManageTableCode } from "@repo/shared";

export type TableCodeGroup<T extends ManageTableCode = ManageTableCode> = {
  /** The area id, or null for tables without an area. */
  areaId: string | null;
  name: string | null;
  rows: T[];
};

/**
 * One group per area, in the area order (`manage_table_codes` already sorts by area then label), with the tables that
 * have no area last. Pure: it keeps the order it is given.
 */
export function groupTableCodes<T extends ManageTableCode>(
  rows: readonly T[],
): TableCodeGroup<T>[] {
  const groups: TableCodeGroup<T>[] = [];
  for (const row of rows) {
    const last = groups[groups.length - 1];
    if (last && last.areaId === row.area_id) last.rows.push(row);
    else groups.push({ areaId: row.area_id, name: row.area_name, rows: [row] });
  }
  // `nulls last` in the query keeps the area-less group at the end; make that true for any input order.
  return [...groups.filter((g) => g.areaId !== null), ...groups.filter((g) => g.areaId === null)];
}
