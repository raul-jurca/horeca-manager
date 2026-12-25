/**
 * Pure rules of the 2D table editor (spec 006 AC 14-16): snapping, keyboard steps, placement checks, free spots,
 * default labels and the limits shown next to the add buttons. No framework imports. The database stays the judge
 * (MG004 bounds | overlap); these functions only let the editor preview a drop and refuse one it knows will fail.
 */

export type Cell = { x: number; y: number };
export type CellSize = { width: number; height: number };
export type CellRect = Cell & CellSize;
export type Grid = { width: number; height: number };

/** A pointer that moved less than this many pixels is a tap (select), not a drag. */
export const DRAG_THRESHOLD_PX = 6;
/** Arrow keys move one cell; with Shift this many. */
export const KEY_STEP = 1;
export const KEY_STEP_LARGE = 5;
/** A keyboard move is saved this long after the last key press, so a run of presses is one save. */
export const KEY_SAVE_DELAY_MS = 600;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** The cell a rect of `size` may occupy at most: keeps it inside the grid. */
export function clampToGrid(cell: Cell, size: CellSize, grid: Grid): Cell {
  return {
    x: clamp(cell.x, 0, Math.max(0, grid.width - size.width)),
    y: clamp(cell.y, 0, Math.max(0, grid.height - size.height)),
  };
}

/** Where a drag ends: the start cell plus the pointer's travel snapped to whole cells, kept inside the grid. */
export function dragTarget(args: {
  start: Cell;
  deltaPx: { x: number; y: number };
  unit: number;
  size: CellSize;
  grid: Grid;
}): Cell {
  const { start, deltaPx, unit, size, grid } = args;
  return clampToGrid(
    { x: start.x + Math.round(deltaPx.x / unit), y: start.y + Math.round(deltaPx.y / unit) },
    size,
    grid,
  );
}

export const ARROW_KEYS = ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"] as const;
export type ArrowKey = (typeof ARROW_KEYS)[number];
export const isArrowKey = (k: string): k is ArrowKey =>
  (ARROW_KEYS as readonly string[]).includes(k);

/** One keyboard step; `atEdge` is true when the grid stopped the item from moving at all. */
export function keyTarget(
  from: Cell,
  key: ArrowKey,
  large: boolean,
  size: CellSize,
  grid: Grid,
): { cell: Cell; atEdge: boolean } {
  const step = large ? KEY_STEP_LARGE : KEY_STEP;
  const dx = key === "ArrowLeft" ? -step : key === "ArrowRight" ? step : 0;
  const dy = key === "ArrowUp" ? -step : key === "ArrowDown" ? step : 0;
  const cell = clampToGrid({ x: from.x + dx, y: from.y + dy }, size, grid);
  return { cell, atEdge: cell.x === from.x && cell.y === from.y };
}

export function rectsTouchArea(a: CellRect, b: CellRect): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

/** `bounds` when the rect leaves the grid, `overlap` when it shares a cell with another item, else null. */
export function placementProblem(
  rect: CellRect,
  others: readonly CellRect[],
  grid: Grid,
): "bounds" | "overlap" | null {
  if (
    rect.x < 0 ||
    rect.y < 0 ||
    rect.x + rect.width > grid.width ||
    rect.y + rect.height > grid.height
  ) {
    return "bounds";
  }
  return others.some((o) => rectsTouchArea(rect, o)) ? "overlap" : null;
}

/** The first free place (row by row) for a rect of `size`, or null when the area has no room. */
export function firstFreeSpot(
  size: CellSize,
  grid: Grid,
  others: readonly CellRect[],
): Cell | null {
  for (let y = 0; y + size.height <= grid.height; y++) {
    for (let x = 0; x + size.width <= grid.width; x++) {
      if (!others.some((o) => rectsTouchArea({ x, y, ...size }, o))) return { x, y };
    }
  }
  return null;
}

/** "T1", "T2"...: the first number that no label uses, so a new table never collides with `label_taken`. */
export function nextTableLabel(labels: readonly string[], prefix = "T"): string {
  const used = new Set(labels.map((l) => l.trim().toLowerCase()));
  for (let n = 1; n <= labels.length + 1; n++) {
    const label = `${prefix}${n}`;
    if (!used.has(label.toLowerCase())) return label;
  }
  return `${prefix}${labels.length + 1}`;
}

export type TableShapeName = "square" | "rectangle" | "stool";
export type TableFormShape = {
  shape: TableShapeName;
  width: number;
  height: number;
  seats: number;
};

/** Applies the shape rules of the database to form values: a stool is 1x1 with one seat, a square has equal sides. */
export function applyShapeRules(
  v: TableFormShape,
  changed: "shape" | "width" | "height",
): TableFormShape {
  if (v.shape === "stool") return { shape: "stool", width: 1, height: 1, seats: 1 };
  if (v.shape === "square") {
    const side = changed === "height" ? v.height : v.width;
    return { ...v, width: side, height: side };
  }
  return v;
}

export const DEFAULT_TABLE = { seats: 2, shape: "square", width: 2, height: 2 } as const;
export const DEFAULT_ELEMENT_SIZE = {
  bar: { width: 4, height: 1 },
  wall: { width: 4, height: 1 },
  entrance: { width: 2, height: 1 },
} as const;

export type LimitState = {
  count: number;
  /** The number the count is compared with (the plan's limit or the fixed cap, whichever is lower). */
  limit: number;
  reached: boolean;
  /** `plan` when the plan's limit is the one in force, `cap` for the fixed abuse cap. */
  source: "plan" | "cap";
};

/** A count against the plan's limit (null = unlimited) and a fixed cap. */
export function limitState(count: number, planLimit: number | null, cap: number): LimitState {
  const planBinds = planLimit !== null && planLimit <= cap;
  const limit = planBinds ? planLimit : cap;
  return { count, limit, reached: count >= limit, source: planBinds ? "plan" : "cap" };
}

/** Column and row for people: 1-based. */
export const humanCell = (c: Cell) => ({ column: c.x + 1, row: c.y + 1 });
