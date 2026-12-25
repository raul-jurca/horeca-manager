import { BILL_COPY, ORDERS_COPY, formatStaffDateTime } from "@/lib/copy/pos";
import { formatMoney } from "@/lib/format/money";
import type { ClosedTodaySnapshot } from "@/lib/pos/types";

/** Today's closed orders (spec 003 AC 26), with the tips beside the total. Owner and manager only. */
export function ClosedTodayList({ snapshot }: { snapshot: ClosedTodaySnapshot }) {
  const { orders, format, day } = snapshot;
  if (orders.length === 0) {
    return (
      <p
        role="status"
        className="rounded-card border border-line bg-surface p-6 text-body text-ink-muted"
      >
        {ORDERS_COPY.closedEmpty}
      </p>
    );
  }
  return (
    <ul className="flex flex-col gap-2" aria-label={ORDERS_COPY.closedToday}>
      {orders.map((o) => {
        const total = formatMoney(o.totalMinor, format, o.currency);
        return (
          <li
            key={o.id}
            data-testid="closed-order"
            className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-card border border-line bg-surface p-4"
          >
            <span className="tn font-mono text-body font-medium text-ink">
              {ORDERS_COPY.orderLabel(o.tableLabel, o.number)}
            </span>
            <span className="text-body-sm text-ink-muted">
              {formatStaffDateTime(o.closedAt, day.timezone)}
            </span>
            <span className="text-body-sm text-ink-muted">
              {o.methods.map((m) => BILL_COPY.methods[m]).join(", ")}
            </span>
            <span className="tn ml-auto font-mono text-price text-ink">
              {o.tipsMinor > 0
                ? BILL_COPY.totalWithTips(total, formatMoney(o.tipsMinor, format, o.currency))
                : total}
            </span>
          </li>
        );
      })}
    </ul>
  );
}
