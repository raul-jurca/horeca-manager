import Link from "next/link";
import { Badge, Button, CloseIcon, buttonClasses, type BadgeTone } from "@/components/ui";
import { TABLE_STATE_LABELS, type TableState } from "@/lib/domain/table-state";
import type { PosMapTable } from "@/lib/pos/types";
import { pluralize } from "./table-view";

const STATE_TONES: Record<TableState, BadgeTone> = {
  free: "success",
  seated: "brand",
  bill: "accent",
  attention: "danger",
};

/**
 * Summary of the selected table: a side panel on tablets (lg and up), a bottom sheet on phones
 * and portrait tablets. One element, restyled with breakpoints, so there is no duplicate markup.
 */
export function TableSummary({
  table,
  state,
  elapsed,
  orderHref,
  readOnly = false,
  onClose,
}: {
  table: PosMapTable | null;
  state: TableState | null;
  elapsed: string | null;
  orderHref: string | null;
  /** A role that cannot open orders (host): the link only views the table. */
  readOnly?: boolean;
  onClose: () => void;
}) {
  const base =
    "rounded-t-card border-t border-line bg-surface-raised p-4 shadow-lg lg:sticky lg:top-4 lg:self-start lg:rounded-card lg:border lg:shadow-none";
  if (!table || !state) {
    return (
      <aside aria-label="Table summary" className={`${base} hidden lg:block`}>
        <p className="text-body text-ink-muted">Select a table to see its order.</p>
      </aside>
    );
  }
  const { order } = table;
  const counts = order?.lineCounts;
  const parts = counts
    ? (
        [
          ["draft", "draft"],
          ["sent", "sent"],
          ["preparing", "preparing"],
          ["ready", "ready"],
          ["served", "served"],
        ] as const
      )
        .filter(([key]) => counts[key] > 0)
        .map(([key, word]) => `${counts[key]} ${word}`)
    : [];
  return (
    <aside
      aria-label={`Table ${table.label} summary`}
      className={`${base} fixed inset-x-0 bottom-0 z-30 max-h-[60dvh] overflow-y-auto lg:max-h-none`}
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-title font-semibold text-ink">Table {table.label}</h2>
          <p className="text-body-sm text-ink-muted">{pluralize(table.seats, "seat")}</p>
        </div>
        <div className="flex items-center gap-2">
          <Badge tone={STATE_TONES[state]}>{TABLE_STATE_LABELS[state]}</Badge>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Close summary"
            className="lg:hidden"
            onClick={onClose}
          >
            <CloseIcon />
          </Button>
        </div>
      </div>
      {order ? (
        <dl className="tn mt-3 grid grid-cols-2 gap-x-4 gap-y-1 text-body">
          <dt className="text-ink-muted">Guests</dt>
          <dd>{order.guest_count}</dd>
          <dt className="text-ink-muted">Seated for</dt>
          <dd>{elapsed ?? "…"}</dd>
          <dt className="text-ink-muted">Items</dt>
          <dd>{parts.length ? parts.join(", ") : "None yet"}</dd>
        </dl>
      ) : (
        <p className="mt-3 text-body text-ink-muted">No open order.</p>
      )}
      {orderHref ? (
        <Link href={orderHref} className={buttonClasses({ size: "md", className: "mt-4 w-full" })}>
          {readOnly ? "View table" : order ? "Continue order" : "Open order"}
        </Link>
      ) : null}
    </aside>
  );
}
