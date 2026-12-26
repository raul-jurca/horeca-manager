/**
 * Table-map geometry (spec 003 amendment 3, AC 1-3). Pure: converts an area's grid units to
 * screen pixels. No framework imports, no I/O.
 *
 * Rules:
 * - A grid unit is never drawn smaller than `MIN_UNIT_PX`. When the area does not fit the
 *   viewport at that size, the map pans instead of shrinking.
 * - Every table has a hit rect of at least `MIN_HIT_PX` on each side, even if it is drawn
 *   smaller (stools). Tables never overlap on the grid, so hit rects never overlap either;
 *   `findOverlaps` proves it for a concrete layout.
 */

export const MIN_UNIT_PX = 44;
export const MIN_HIT_PX = 44;
/** Upper bound so a 10-unit room on a big screen does not become cartoonish. */
export const MAX_UNIT_PX = 72;

/**
 * The map viewport at 1280x800 landscape, with the demo banner shown (the worst case; without it
 * the map is 34 px taller). This is the outer box; the canvas fits `mapFitViewport` of it.
 * Measured with Playwright against the real /pos layout (`AreaCanvas`
 * `clientWidth` and `clientHeight`) on 2026-12-25:
 * - width 896 = 1280 - 2 x 24 page padding - 320 side panel - 16 gap;
 * - height 595 = 800 - 34 demo banner - 91 top bar - 12 top padding - 44 area tabs - 12 gap
 *   - 12 `MAP_BOTTOM_GAP_PX`.
 * Re-measure when the top bar, the page padding or the area row changes.
 */
export const MAP_VIEWPORT_TABLET = { width: 896, height: 595 } as const;

/**
 * Padding inside the scrolling map box, per side, so the focus ring of a table at position 0 is
 * not clipped. The canvas must fit inside the box minus this padding on both sides.
 */
export const MAP_PADDING_PX = 4;

/** The area available to the canvas inside a map box of the given outer size. */
export function mapFitViewport(box: Size): Size {
  return {
    width: box.width - 2 * MAP_PADDING_PX,
    height: box.height - 2 * MAP_PADDING_PX,
  };
}

/** Space kept under the map, and the least height it is given on a very short screen. */
export const MAP_BOTTOM_GAP_PX = 12;
export const MIN_MAP_HEIGHT_PX = 288;

/** A phone in portrait (390x844 minus page padding). The map pans there. */
export const MAP_VIEWPORT_PHONE = { width: 358, height: 560 } as const;

/** Space left between neighbouring drawn shapes, per side. */
const DRAW_INSET_PX = 2;
/** A stool is drawn this much smaller than its cell, per side (its hit area stays the cell). */
const STOOL_INSET_PX = 4;

export type Size = { width: number; height: number };
export type Rect = { x: number; y: number; width: number; height: number };

export type GeometryTable = {
  id: string;
  label: string;
  shape: "square" | "rectangle" | "stool";
  width: number;
  height: number;
  pos_x: number;
  pos_y: number;
};

export type GeometryElement = {
  id: string;
  pos_x: number;
  pos_y: number;
  width: number;
  height: number;
};

export type GeometryArea = {
  grid_width: number;
  grid_height: number;
  tables: readonly GeometryTable[];
  elements: readonly GeometryElement[];
};

export type TableBox = {
  id: string;
  /** The shape as drawn, in canvas pixels. */
  drawn: Rect;
  /** The touch target, in canvas pixels; contains `drawn`. */
  hit: Rect;
};

export type MapLayout = {
  /** Pixels per grid unit. */
  unit: number;
  /** Size of the whole canvas in pixels. */
  canvas: Size;
  /** True when the canvas is larger than the viewport, so the map must pan. */
  pans: boolean;
  tables: TableBox[];
  elements: { id: string; rect: Rect }[];
};

/** The unit size for a canvas in a viewport: fit it, but never below `MIN_UNIT_PX`. */
export function unitSize(grid: Size, viewport: Size): number {
  const fit = Math.floor(Math.min(viewport.width / grid.width, viewport.height / grid.height));
  return Math.min(MAX_UNIT_PX, Math.max(MIN_UNIT_PX, fit));
}

function inset(r: Rect, by: number): Rect {
  return {
    x: r.x + by,
    y: r.y + by,
    width: Math.max(0, r.width - 2 * by),
    height: Math.max(0, r.height - 2 * by),
  };
}

/**
 * Grows a rect around its centre so that no side is shorter than `min`. With a unit of at least
 * 44 px a 1x1 cell already qualifies, so today the hit rect equals the cell; this keeps the
 * 44 px promise if the minimum unit ever drops.
 */
function atLeast(r: Rect, min: number): Rect {
  const width = Math.max(r.width, min);
  const height = Math.max(r.height, min);
  return {
    x: r.x - (width - r.width) / 2,
    y: r.y - (height - r.height) / 2,
    width,
    height,
  };
}

export function computeMapLayout(area: GeometryArea, viewport: Size): MapLayout {
  const unit = unitSize({ width: area.grid_width, height: area.grid_height }, viewport);
  const cell = (e: { pos_x: number; pos_y: number; width: number; height: number }): Rect => ({
    x: e.pos_x * unit,
    y: e.pos_y * unit,
    width: e.width * unit,
    height: e.height * unit,
  });
  const canvas = { width: area.grid_width * unit, height: area.grid_height * unit };
  return {
    unit,
    canvas,
    pans: canvas.width > viewport.width || canvas.height > viewport.height,
    tables: area.tables.map((t) => {
      const c = cell(t);
      return {
        id: t.id,
        drawn: inset(c, t.shape === "stool" ? STOOL_INSET_PX : DRAW_INSET_PX),
        hit: atLeast(c, MIN_HIT_PX),
      };
    }),
    elements: area.elements.map((e) => ({ id: e.id, rect: cell(e) })),
  };
}

/** True when two rects share area; rects that only touch along an edge do not overlap. */
export function rectsOverlap(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

/** Pairs of ids whose rects overlap. Empty means the layout has no overlapping hit areas. */
export function findOverlaps(boxes: readonly { id: string; rect: Rect }[]): [string, string][] {
  const found: [string, string][] = [];
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      if (rectsOverlap(boxes[i]!.rect, boxes[j]!.rect)) found.push([boxes[i]!.id, boxes[j]!.id]);
    }
  }
  return found;
}

/**
 * How much a table can show for its drawn width. Wide shapes spell out the state word and
 * "3 guests"; narrow ones (a 2x2 square at 44 px per unit is 84 px wide, too little for
 * "Attention" next to its icon) show the icon and just the number.
 */
export const WIDE_TABLE_PX = 112;
export function tableDensity(drawn: Pick<Rect, "width">): "wide" | "compact" {
  return drawn.width >= WIDE_TABLE_PX ? "wide" : "compact";
}

/** The "Calling" marker's footprint: bell, the word "Calling" and padding (a touch target 44 px high). */
export const CALLING_MARKER = { width: 92, height: 44 } as const;

/**
 * Where a table's "Calling" marker goes (spec 008 AC 26): hung just below the tile, so it covers neither the seat
 * count nor the state row. When another table's hit area sits in that space (rows with no free row between them) it
 * goes inside the tile's own footprint instead, along its bottom edge, which still leaves the label and seat count
 * visible. `others` are the other tables' hit areas.
 */
export function callingMarkerPlacement(
  hit: Rect,
  others: readonly Rect[],
): { x: number; y: number; placement: "below" | "inside" } {
  const below = {
    x: hit.x,
    y: hit.y + hit.height,
    width: Math.max(CALLING_MARKER.width, hit.width),
    height: CALLING_MARKER.height,
  };
  if (!others.some((o) => rectsOverlap(below, o))) {
    return { x: below.x, y: below.y, placement: "below" };
  }
  return { x: hit.x, y: hit.y + hit.height - CALLING_MARKER.height, placement: "inside" };
}
