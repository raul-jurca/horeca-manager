import type { LineStatus } from "@repo/shared";

/*
 * The open-orders list (spec 003 amendment 2). Pure: no framework imports.
 */

export type OrderState =
  "ready" | "bill_requested" | "preparing" | "sent" | "served" | "no_items" | "not_sent";

/** Text label, so the state is never conveyed by colour alone. */
export const ORDER_STATE_LABELS: Record<OrderState, string> = {
  ready: "Ready",
  bill_requested: "Bill requested",
  preparing: "Preparing",
  sent: "Sent",
  served: "Served",
  no_items: "No items",
  not_sent: "Not sent",
};

export type OrderStateInput = {
  bill_requested_at: string | null;
  lines: readonly { status: LineStatus }[];
};

/**
 * AC 2, first match wins: a ready line; bill requested; a preparing line; a sent line; at least one
 * line that is not voided and all of those served; lines that are all voided; otherwise not sent.
 */
export function deriveOrderState(order: OrderStateInput): OrderState {
  const has = (status: LineStatus) => order.lines.some((l) => l.status === status);
  if (has("ready")) return "ready";
  if (order.bill_requested_at) return "bill_requested";
  if (has("preparing")) return "preparing";
  if (has("sent")) return "sent";
  const live = order.lines.filter((l) => l.status !== "voided");
  if (live.length > 0 && live.every((l) => l.status === "served")) return "served";
  if (order.lines.length > 0 && live.length === 0) return "no_items";
  return "not_sent";
}

// -------------------------------------------------------------- item summary

export type SummaryLine = {
  id: string;
  name: string;
  quantity: number;
  status: LineStatus;
  created_at: string;
};

export type ItemSummary = {
  /** The first two lines that are not voided (drafts included), in the order they were added. */
  first: { quantity: number; name: string }[];
  /** How many more non-voided lines there are ("and N more"). */
  more: number;
};

export const SUMMARY_LINES = 2;

export function itemSummary(lines: readonly SummaryLine[]): ItemSummary {
  const live = lines
    .filter((l) => l.status !== "voided")
    .toSorted((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id));
  return {
    first: live.slice(0, SUMMARY_LINES).map((l) => ({ quantity: l.quantity, name: l.name })),
    more: Math.max(0, live.length - SUMMARY_LINES),
  };
}

// ------------------------------------------------------------------- waiting

/**
 * AC 3: the moment the oldest unserved sent line was sent (a line that is sent, preparing or ready),
 * or null when nothing is waiting. The caller measures the time with the server clock offset.
 */
export function waitingSince(
  lines: readonly { status: LineStatus; sent_at: string | null }[],
): string | null {
  let oldest: string | null = null;
  for (const l of lines) {
    if (l.status !== "sent" && l.status !== "preparing" && l.status !== "ready") continue;
    if (l.sent_at === null) continue;
    if (oldest === null || new Date(l.sent_at).getTime() < new Date(oldest).getTime()) {
      oldest = l.sent_at;
    }
  }
  return oldest;
}

// -------------------------------------------------------------------- search

const LABEL_PREFIX = /^(masa|table)\b\s*/i;

/** A table label (or query) without a "Masa" / "Table" prefix, lower case, trimmed. */
function bareLabel(text: string): string {
  return text.trim().replace(LABEL_PREFIX, "").trim().toLowerCase();
}

export type SearchTarget = { number: number; tableLabel: string };

/**
 * AC 5. A query of digits, optionally starting with "#", matches an order number exactly or a table
 * label exactly: "52" finds order #52 and table 52; "7" finds table 7 but not order #57 and not table
 * 17. Any other text matches the start of a table label, ignoring case and a "Masa" or "Table" prefix.
 * An empty query matches everything.
 */
export function matchesOrderSearch(query: string, target: SearchTarget): boolean {
  const q = query.trim();
  if (q === "") return true;
  const digits = /^#?(\d+)$/.exec(q)?.[1];
  if (digits !== undefined) {
    return (
      String(Number(digits)) === String(target.number) || bareLabel(target.tableLabel) === digits
    );
  }
  return bareLabel(target.tableLabel).startsWith(bareLabel(q));
}

// ------------------------------------------------------------- default order

export type SortableOrder = {
  id: string;
  /** `waitingSince(lines)` */
  waitingSince: string | null;
  openedAt: string;
};

const ms = (iso: string) => new Date(iso).getTime();

/**
 * AC 6. First the orders with something waiting, the longest wait first (the earliest
 * `waitingSince`); then the others, oldest opened first. A tie falls back to the id, so the order is
 * stable. Returns a new array.
 */
export function sortOrdersDefault<T extends SortableOrder>(orders: readonly T[]): T[] {
  return orders.toSorted((a, b) => {
    const aw = a.waitingSince;
    const bw = b.waitingSince;
    if (aw !== null && bw === null) return -1;
    if (aw === null && bw !== null) return 1;
    if (aw !== null && bw !== null && ms(aw) !== ms(bw)) return ms(aw) - ms(bw);
    return ms(a.openedAt) - ms(b.openedAt) || a.id.localeCompare(b.id);
  });
}

// ------------------------------------------------------------------- chips

export const ORDER_FILTERS = ["all", "preparing", "ready", "bill_requested", "served"] as const;
export type OrderFilter = (typeof ORDER_FILTERS)[number];

export function matchesFilter(filter: OrderFilter, state: OrderState): boolean {
  return filter === "all" || filter === state;
}

/**
 * AC 4: a count per chip. A chip is the order's state, so an order counts under one chip only; the
 * counts need not add up to All (Sent, Not sent and No items have no chip).
 */
export function filterCounts(
  orders: readonly { state: OrderState }[],
): Record<OrderFilter, number> {
  const counts = Object.fromEntries(ORDER_FILTERS.map((f) => [f, 0])) as Record<
    OrderFilter,
    number
  >;
  for (const o of orders) {
    counts.all += 1;
    if (o.state !== "sent" && o.state !== "not_sent" && o.state !== "no_items")
      counts[o.state] += 1;
  }
  return counts;
}
