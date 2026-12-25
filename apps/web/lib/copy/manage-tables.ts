import type { TableHolder } from "@repo/shared";
import type { TablesActionError } from "@/lib/manage/tables-errors";
import type { LimitState } from "@/lib/domain/table-editor";

/** English UI strings of `/manage/tables` (spec 006 AC 14-20). One place. */

/** What holds a table that cannot be deleted or moved (`table_in_use`). The loader gives the kind and an id only. */
const HOLDERS: Record<TableHolder, string> = {
  order: "It has an open order.",
  booking: "It has a booking that has not ended.",
  seated: "A booking is seated at it.",
  called: "A called guest from the queue is waiting for it.",
  queue_seated: "A guest from the queue is seated at it.",
  seats: "A booking needs more seats than that.",
};

const ERRORS: Record<TablesActionError, string> = {
  invalid_input: "Check the values and try again.",
  signed_out: "Your session ended. Sign in again.",
  forbidden: "Only owners and managers can change the floor plan.",
  access_off: "Your access to this restaurant is turned off.",
  not_in_plan: "Tables are not part of this restaurant's plan.",
  reauth_required: "Admin locked. Reload the page and type your password.",
  label_taken: "Another table already has this label. Pick a different one.",
  too_many_areas: "A restaurant can have at most {areas} areas.",
  too_many_tables: "A restaurant can have at most {tables} tables.",
  too_many_map_elements: "An area can have at most {elements} bars, walls and entrances.",
  max_areas: "Your plan allows {max} areas.",
  not_found: "That item no longer exists. The area was reloaded.",
  stale_version: "Someone else changed this {what}; it was reloaded.",
  map_conflict: "It cannot go there.",
  area_not_empty: "Move or remove its tables first.",
  table_in_use: "This table is in use.",
  unavailable: "We could not save. Nothing was changed. Try again in a moment.",
};

export const TABLES_COPY = {
  title: "Tables",
  intro: "Draw each room or terrace: drag tables, bars and walls into place.",
  loadError: {
    title: "We could not load the floor plan",
    body: "Check your connection and try again.",
    retry: "Try again",
  },
  doneNote: "Done.",
  errorPrefix: "Not saved.",
  areas: {
    title: "Areas",
    label: "Areas",
    tabs: "Area",
    new: "Add area",
    rename: "Edit area",
    delete: "Delete area",
    name: "Name",
    gridWidth: "Width (cells)",
    gridHeight: "Height (cells)",
    gridNote: "4 to 200 cells each way. A table is at least one cell.",
    save: "Save",
    saving: "Saving…",
    create: "Add area",
    creating: "Adding…",
    deleting: "Deleting…",
    cancel: "Cancel",
    saved: (n: string) => `Saved area ${n}.`,
    created: (n: string) => `Added area ${n}.`,
    deleted: (n: string) => `Deleted area ${n}.`,
    moveUp: (n: string) => `Move area ${n} earlier`,
    moveDown: (n: string) => `Move area ${n} later`,
    drag: (n: string) => `Drag to reorder ${n}`,
    dragging: (n: string, at: number, of: number) =>
      `Moving ${n}: drop to place it at position ${at} of ${of}.`,
    moved: (n: string, at: number, of: number) => `Area ${n} is now ${at} of ${of}.`,
    empty: "No areas yet. Add a room or a terrace to start placing tables.",
    nameRequired: "Type a name.",
    sizeRange: "Use a whole number from 4 to 200.",
    confirmDelete: (n: string) => `Delete area ${n}?`,
    deleteBody: "The area is removed for good.",
    notEmptyKind: (n: string, detail: string | undefined) =>
      `${n} still has ${detail === "map_elements" ? "map elements" : "tables"}. Move or remove them first.`,
    notEmpty: (n: string, tables: number, elements: number) => {
      const parts = [
        tables > 0 ? `${tables} ${tables === 1 ? "table" : "tables"}` : null,
        elements > 0 ? `${elements} map ${elements === 1 ? "element" : "elements"}` : null,
      ].filter(Boolean);
      return `${n} still has ${parts.join(" and ")}. Move or remove them first.`;
    },
  },
  counts: {
    areas: (l: LimitState) => `Areas ${l.count} of ${l.limit}`,
    tables: (l: LimitState) => `Tables ${l.count} of ${l.limit}`,
    elements: (l: LimitState) => `Map elements here ${l.count} of ${l.limit}`,
  },
  limits: {
    areasPlan: (max: number) => `Your plan allows ${max} ${max === 1 ? "area" : "areas"}.`,
    areasCap: (max: number) => `A restaurant can have at most ${max} areas.`,
    tables: (max: number) => `A restaurant can have at most ${max} tables.`,
    elements: (max: number) => `An area can have at most ${max} bars, walls and entrances.`,
  },
  add: {
    table: "Add table",
    bar: "Add bar",
    wall: "Add wall",
    entrance: "Add entrance",
    noRoom: "There is no free space for it in this area. Make the area bigger or remove something.",
    needArea: "Add an area first.",
    tableAdded: (label: string) => `Added table ${label}.`,
    elementAdded: (kind: string) => `Added ${kind}.`,
  },
  canvas: {
    label: (area: string) => `Floor plan of ${area}`,
    help: "Select a table, bar, wall or entrance, then drag it, or press the arrow keys to move it one cell. Hold Shift for five cells.",
    listTitle: "Everything in this area",
    listNote: "The same items as a list. Pick one to edit it.",
    emptyArea: "This area is empty. Add a table, a bar, a wall or an entrance.",
    table: (label: string, seats: number, shape: string) =>
      `Table ${label}, ${seats} ${seats === 1 ? "seat" : "seats"}, ${shape}`,
    element: (kind: string, label: string | null, w: number, h: number) =>
      `${KIND_WORD[kind as keyof typeof KIND_WORD] ?? kind}${label ? ` ${label}` : ""}, ${w} by ${h} cells`,
    at: (column: number, row: number) => `column ${column}, row ${row}`,
    selected: "Selected",
    blockedShort: "Blocked",
    draggingTo: (name: string, column: number, row: number) =>
      `${name}: drop to place it at column ${column}, row ${row}.`,
    blocked: (name: string) => `${name}: it cannot go here, it would overlap something.`,
    keyMoved: (name: string, column: number, row: number) =>
      `${name} moved to column ${column}, row ${row}. Saving soon.`,
    edge: (name: string) => `${name} is at the edge of the area.`,
    moved: (name: string, column: number, row: number) =>
      `${name} saved at column ${column}, row ${row}.`,
    snapBack: (name: string) => `${name} went back to where it was.`,
    selectedNow: (name: string) => `${name} selected.`,
    saving: "Saving…",
  },
  panel: {
    title: "Selected",
    none: "Select a table or a map element to edit it.",
    table: "Table",
    label: "Label",
    seats: "Seats",
    shape: "Shape",
    width: "Width (cells)",
    height: "Height (cells)",
    area: "Area",
    moveToArea: "Move to area",
    moveHere: "Move",
    shapes: { square: "Square", rectangle: "Rectangle", stool: "Stool" },
    kinds: { bar: "Bar", wall: "Wall", entrance: "Entrance" },
    elementLabel: "Label (optional)",
    kind: "Kind",
    position: (column: number, row: number) => `At column ${column}, row ${row}`,
    save: "Save changes",
    saving: "Saving…",
    delete: "Delete",
    labelRequired: "Type a label.",
    seatsRange: "Use a whole number from 1 to 99.",
    sizeRange: "Use a whole number from 1 to {max}.",
    stoolNote: "A stool is one cell with one seat.",
    squareNote: "A square table has equal sides.",
    saved: (n: string) => `Saved ${n}.`,
    movedArea: (n: string, area: string) => `Moved ${n} to ${area}.`,
    oneArea: "Add another area to move it there.",
    noSpotIn: (area: string) => `There is no free space for it in ${area}.`,
    close: "Done",
  },
  del: {
    confirmTable: (n: string) => `Delete table ${n}?`,
    confirmElement: (n: string) => `Delete ${n}?`,
    tableBody:
      "A table without any history is deleted. One that was ever used for an order, a booking or the queue is archived: it disappears from the map and its label is free again.",
    elementBody: "It is removed from the area.",
    cancel: "Cancel",
    confirm: "Delete",
    deleting: "Deleting…",
    deleted: (n: string) => `Deleted ${n}.`,
    archived: (n: string) => `Archived ${n} (it has history).`,
    seeOrder: "Open the order in the POS",
    seeOrderNote: "Leaves Admin and locks it",
  },
  live: {
    reloaded: "The floor plan was updated by someone else.",
  },
  errors: ERRORS,
  holders: HOLDERS,
} as const;

const KIND_WORD = { bar: "Bar", wall: "Wall", entrance: "Entrance" } as const;
export const kindWord = (kind: keyof typeof KIND_WORD) => KIND_WORD[kind];
export const shapeWord = (shape: "square" | "rectangle" | "stool") =>
  TABLES_COPY.panel.shapes[shape].toLowerCase();

export type TablesErrorContext = {
  detail?: string;
  holder?: { kind: TableHolder };
  maxAreas?: number | null;
  caps?: { areas: number; tables: number; elements: number };
  /** What a stale save was about, for "Someone else changed this {what}". */
  what?: "table" | "area" | "item";
};

/** The sentence for a failed action. Never shows a database string. */
export function tablesErrorText(error: TablesActionError, ctx: TablesErrorContext = {}): string {
  const text = ERRORS[error];
  switch (error) {
    case "stale_version":
      return text.replace("{what}", ctx.what ?? "item");
    case "max_areas":
      return text.replace("{max}", String(ctx.maxAreas ?? ""));
    case "too_many_areas":
      return text.replace("{areas}", String(ctx.caps?.areas ?? ""));
    case "too_many_tables":
      return text.replace("{tables}", String(ctx.caps?.tables ?? ""));
    case "too_many_map_elements":
      return text.replace("{elements}", String(ctx.caps?.elements ?? ""));
    case "map_conflict":
      return ctx.detail === "bounds"
        ? "It does not fit inside the area."
        : ctx.detail === "overlap"
          ? "Another item is already there."
          : "It cannot go there.";
    case "area_not_empty":
      return text;
    case "table_in_use":
      return ctx.holder ? `${text} ${HOLDERS[ctx.holder.kind]}` : text;
    default:
      return text;
  }
}
