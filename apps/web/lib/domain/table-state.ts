import type { LineStatus, OrderStatus } from "@repo/shared";

/**
 * Table state shown on the POS table map (spec 003, AC 6). Pure: no framework imports.
 * Precedence: Attention > Bill > Seated > Free.
 */
export type TableState = "attention" | "bill" | "seated" | "free";

/** The part of an order (with its lines) the state depends on. */
export type TableStateOrder = {
  status: OrderStatus;
  bill_requested_at: string | null;
  lines: readonly { status: LineStatus }[];
};

export function deriveTableState(order: TableStateOrder | null | undefined): TableState {
  // Only an open order occupies a table; closed and cancelled orders free it.
  if (!order || order.status !== "open") return "free";
  if (order.lines.some((line) => line.status === "ready")) return "attention";
  if (order.bill_requested_at) return "bill";
  return "seated";
}

/** Text label, so state is never conveyed by colour alone. */
export const TABLE_STATE_LABELS: Record<TableState, string> = {
  free: "Free",
  seated: "Seated",
  bill: "Bill",
  attention: "Attention",
};

/**
 * Design-token names (`docs/design/tokens.json`). Do not build Tailwind classes by concatenation;
 * map to full class literals so Tailwind can see them.
 */
export const TABLE_STATE_TOKENS: Record<TableState, string> = {
  free: "table-free",
  seated: "table-seated",
  bill: "table-bill",
  attention: "table-attention",
};
