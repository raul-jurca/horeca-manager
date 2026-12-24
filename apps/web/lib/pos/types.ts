import type {
  DiningTable,
  LineStatus,
  MapElement,
  MenuCategory,
  MenuItem,
  Order,
  OrderLine,
  PosErrorCode,
  PlanErrorCode,
} from "@repo/shared";

/** Codes the client may see: the database codes (POS and plan, PL001-PL004) plus `internal` (unexpected failure). */
export type PosActionErrorCode = PosErrorCode | PlanErrorCode | "internal";

export type PosActionError = {
  code: PosActionErrorCode;
  /** Human text, safe to show. */
  message: string;
  /**
   * Machine-readable reason from the database where it defines one (cannot_close: comma list of
   * drafts, unserved_lines, balance; overpayment: `remaining_minor=<n>`; order_not_open: status).
   */
  detail?: string;
};

/** Server Action result: expected failures are values, not exceptions. */
export type PosActionResult<T> = { ok: true; data: T } | { ok: false; error: PosActionError };

// ------------------------------------------------------------------ snapshot
export type LineCounts = Record<LineStatus, number>;

/** The open order of a table, as the map needs it. */
export type PosOrderSummary = Pick<
  Order,
  "id" | "status" | "guest_count" | "bill_requested_at" | "opened_at" | "version"
> & { lineCounts: LineCounts };

/** Positions and sizes are in grid units; `pos_x` / `pos_y` is the top-left corner. */
export type PosMapTable = Pick<
  DiningTable,
  "id" | "label" | "seats" | "shape" | "width" | "height" | "pos_x" | "pos_y"
> & {
  order: PosOrderSummary | null;
};

/** Scenery drawn under the tables (bar counter, wall, entrance). Never holds an order. */
export type PosMapElement = Pick<
  MapElement,
  "id" | "kind" | "pos_x" | "pos_y" | "width" | "height" | "label"
>;

export type PosMapArea = {
  id: string;
  name: string;
  /** Canvas size in grid units. */
  grid_width: number;
  grid_height: number;
  tables: PosMapTable[];
  elements: PosMapElement[];
};

export type PosSnapshot = {
  tenantId: string;
  /** ISO time on the server when the snapshot was read; feed it to `clockOffset`. */
  serverTime: string;
  areas: PosMapArea[];
};

// -------------------------------------------------------------- order detail
export type PosMenuItem = Pick<
  MenuItem,
  "id" | "name" | "description" | "price_minor" | "currency" | "available"
>;
export type PosMenuCategory = Pick<MenuCategory, "id" | "name" | "station"> & {
  items: PosMenuItem[];
};

export type PosOrderDetail = {
  tenantId: string;
  serverTime: string;
  table: Pick<DiningTable, "id" | "label" | "seats" | "area_id">;
  order: Order | null;
  /** Short display name of whoever opened the order (`shortName`), "—" when no longer a member. */
  openerName: string | null;
  /** Every line of the open order, voided ones included, oldest first. */
  lines: OrderLine[];
  menu: PosMenuCategory[];
};
