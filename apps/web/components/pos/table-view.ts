import type { LineStatus } from "@repo/shared";
import { deriveTableState, TABLE_STATE_TOKENS, type TableState } from "@/lib/domain/table-state";
import type { PosMapTable } from "@/lib/pos/types";

/**
 * Tailwind classes per table state, as full literals so Tailwind can see them. Keyed like
 * `TABLE_STATE_TOKENS`; the token names are `table-free`, `table-seated`, `table-bill` and
 * `table-attention` (design README, "Table map states"). Colour is never the only signal:
 * every tile also has a text label and an icon.
 */
export const TABLE_STATE_CLASSES: Record<TableState, { tile: string; dot: string }> = {
  free: { tile: "bg-surface border-table-free", dot: "bg-table-free" },
  seated: { tile: "bg-brand-soft border-table-seated", dot: "bg-table-seated" },
  bill: { tile: "bg-accent-soft border-table-bill", dot: "bg-table-bill" },
  attention: { tile: "bg-danger-soft border-table-attention", dot: "bg-table-attention" },
};

export { TABLE_STATE_TOKENS };

/** The state of a map table, from the line counts the snapshot carries. */
export function stateOfMapTable(table: Pick<PosMapTable, "order">): TableState {
  const { order } = table;
  if (!order) return deriveTableState(null);
  const lines = (Object.entries(order.lineCounts) as [LineStatus, number][]).flatMap(
    ([status, count]) => Array.from({ length: count }, () => ({ status })),
  );
  return deriveTableState({
    status: order.status,
    bill_requested_at: order.bill_requested_at,
    lines,
  });
}

/** "<1 min", "12 min", "1 h 05 min". Display only; the time itself comes from the server. */
export function formatElapsed(ms: number): string {
  const minutes = Math.floor(Math.max(0, ms) / 60_000);
  if (minutes < 1) return "<1 min";
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, "0")} min`;
}

export function pluralize(count: number, one: string, many = `${one}s`): string {
  return `${count} ${count === 1 ? one : many}`;
}
