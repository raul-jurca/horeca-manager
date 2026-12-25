import type { DiningTable, MapElement } from "@repo/shared";
import { TABLES_COPY as C, kindWord, shapeWord } from "@/lib/copy/manage-tables";
import type { CellRect } from "@/lib/domain/table-editor";
import type { TablesEditorArea } from "@/lib/manage/tables";

export type ItemRef = { type: "table" | "element"; id: string };

/** A table or a map element, flattened for the canvas, the panel and the list. */
export type EditorItem = CellRect & {
  ref: ItemRef;
  /** The accessible name: "Table T4, 4 seats, square" / "Bar Main bar, 4 by 1 cells". */
  name: string;
  /** What shows on the tile. */
  title: string;
  version: string;
  table: DiningTable | null;
  element: MapElement | null;
};

export const sameRef = (a: ItemRef | null, b: ItemRef | null) =>
  a !== null && b !== null && a.type === b.type && a.id === b.id;

export function tableItem(t: DiningTable): EditorItem {
  return {
    ref: { type: "table", id: t.id },
    x: t.pos_x,
    y: t.pos_y,
    width: t.width,
    height: t.height,
    name: C.canvas.table(t.label, t.seats, shapeWord(t.shape)),
    title: t.label,
    version: t.updated_at,
    table: t,
    element: null,
  };
}

export function elementItem(e: MapElement): EditorItem {
  return {
    ref: { type: "element", id: e.id },
    x: e.pos_x,
    y: e.pos_y,
    width: e.width,
    height: e.height,
    name: C.canvas.element(e.kind, e.label, e.width, e.height),
    title: e.label ?? kindWord(e.kind),
    version: e.updated_at,
    table: null,
    element: e,
  };
}

export function itemsOf(area: TablesEditorArea): EditorItem[] {
  return [...area.tables.map(tableItem), ...area.map_elements.map(elementItem)];
}

export const rectOf = (i: EditorItem): CellRect => ({
  x: i.x,
  y: i.y,
  width: i.width,
  height: i.height,
});

// Local merges of the row a writer answered, so the plan is right before the refresh arrives.
const byName = (a: DiningTable, b: DiningTable) =>
  a.label.localeCompare(b.label, undefined, { numeric: true });

export function mergeTable(areas: TablesEditorArea[], row: DiningTable): TablesEditorArea[] {
  return areas.map((a) => {
    const rest = a.tables.filter((t) => t.id !== row.id);
    return a.id === row.area_id
      ? { ...a, tables: [...rest, row].sort(byName) }
      : { ...a, tables: rest };
  });
}

export function mergeElement(areas: TablesEditorArea[], row: MapElement): TablesEditorArea[] {
  return areas.map((a) => {
    const rest = a.map_elements.filter((e) => e.id !== row.id);
    return a.id === row.area_id
      ? { ...a, map_elements: [...rest, row] }
      : { ...a, map_elements: rest };
  });
}

export function removeItem(areas: TablesEditorArea[], ref: ItemRef): TablesEditorArea[] {
  return areas.map((a) => ({
    ...a,
    tables: ref.type === "table" ? a.tables.filter((t) => t.id !== ref.id) : a.tables,
    map_elements:
      ref.type === "element" ? a.map_elements.filter((e) => e.id !== ref.id) : a.map_elements,
  }));
}

/** Merge whichever row a move answered. */
export function mergeRow(
  areas: TablesEditorArea[],
  row: DiningTable | MapElement,
): TablesEditorArea[] {
  return "seats" in row ? mergeTable(areas, row) : mergeElement(areas, row);
}
