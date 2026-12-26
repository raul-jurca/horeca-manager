import type {
  DiningTable,
  LineStatus,
  MapElement,
  MenuCategory,
  MenuItem,
  Order,
  OrderLine,
  Payment,
  PaymentLine,
  PaymentMethod,
  PosErrorCode,
  PlanErrorCode,
  TenantMoneyFormat,
} from "@repo/shared";
import type { BillSummary, SplitPart } from "@/lib/domain/bill";
import type { ItemSummary, OrderFilter, OrderState } from "@/lib/domain/order-state";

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
  /**
   * The amount in minor units that the detail carries: `remaining_minor=` (overpayment, invalid_amount,
   * invalid_split) or `amount_minor=` (part_amount_changed, the part's new amount). The screen formats it
   * with the tenant's format.
   */
  amountMinor?: number;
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
  /** The order is only a queued open item on this device (spec 007 AC 33): the map says "Opening…". Never from the server. */
  opening?: boolean;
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
  /** The tenant's money format (spec 009a): every amount on the screen is shown with it. */
  format: TenantMoneyFormat;
  serverTime: string;
  table: Pick<DiningTable, "id" | "label" | "seats" | "area_id">;
  order: Order | null;
  /** Short display name of whoever opened the order (`shortName`), "—" when no longer a member. */
  openerName: string | null;
  /** Every line of the open order, voided ones included, oldest first. */
  lines: OrderLine[];
  menu: PosMenuCategory[];
};

// ----------------------------------------------------------------- open orders
/** One row of the open-orders list (spec 003 amendment 2). Plain data: no totals are patched client side. */
export type OpenOrderRow = {
  id: string;
  /** Per-tenant order number (#58). */
  number: number;
  tableId: string;
  tableLabel: string;
  openedAt: string;
  /** Short display name of whoever opened the order, "—" when no longer a member. */
  openerName: string;
  state: OrderState;
  summary: ItemSummary;
  /** When the oldest unserved sent line was sent, null when nothing is waiting. */
  waitingSince: string | null;
  /** Total of the lines that are sent or later and not voided. */
  totalMinor: number;
};

export type OpenOrdersSnapshot = {
  tenantId: string;
  format: TenantMoneyFormat;
  /** The tenant's IANA timezone, for the opened times. */
  timezone: string;
  /** ISO time on the server when the snapshot was read; feed it to `clockOffset`. */
  serverTime: string;
  /** In the default order (AC 6). */
  orders: OpenOrderRow[];
  /** Header (AC 4): how many orders are open and the sum of their totals. */
  openCount: number;
  openTotalMinor: number;
  counts: Record<OrderFilter, number>;
};

/** One closed order of today (spec 003 AC 26), for owners and managers. */
export type ClosedOrderRow = {
  id: string;
  number: number;
  tableLabel: string;
  closedAt: string;
  /** Currency the order was taken in: format it with `formatMoney(minor, format, currency)`. */
  currency: string;
  totalMinor: number;
  tipsMinor: number;
  /** Distinct methods of the payments that are not voided, in the order of first use. */
  methods: PaymentMethod[];
};

export type ClosedTodaySnapshot = {
  tenantId: string;
  format: TenantMoneyFormat;
  serverTime: string;
  /** The day shown, [from, to) in the tenant's timezone. */
  day: { from: string; to: string; timezone: string };
  /** Newest closed first. */
  orders: ClosedOrderRow[];
};

// ----------------------------------------------------------------------- bill
export type BillView = {
  tenantId: string;
  format: TenantMoneyFormat;
  serverTime: string;
  table: Pick<DiningTable, "id" | "label">;
  order: Order;
  /** The lines on the bill: sent, preparing, ready or served (no drafts, no voided). Oldest first. */
  lines: OrderLine[];
  /** Every payment, voided ones included (they stay visible), oldest first. */
  payments: Payment[];
  paymentLines: PaymentLine[];
  summary: BillSummary;
  /** The parts of the active equal split with their current amounts, null when there is no split. */
  splitParts: SplitPart[] | null;
};
