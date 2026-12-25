import { DataTable, EmptyState, type DataTableColumn } from "@/components/ui";
import { BILL_COPY, ORDERS_COPY, formatStaffDateTime } from "@/lib/copy/pos";
import { formatMoney } from "@/lib/format/money";
import type { ClosedTodaySnapshot } from "@/lib/pos/types";

type Row = ClosedTodaySnapshot["orders"][number];

/** Today's closed orders (spec 003 AC 26), with the tips beside the total. Owner and manager only. */
export function ClosedTodayList({ snapshot }: { snapshot: ClosedTodaySnapshot }) {
  const { orders, format, day } = snapshot;
  const columns: DataTableColumn<Row>[] = [
    {
      key: "order",
      header: ORDERS_COPY.closedColumns.order,
      cell: (o) => (
        <span className="tn font-mono text-body font-medium text-ink">
          {ORDERS_COPY.orderLabel(o.tableLabel, o.number)}
        </span>
      ),
    },
    {
      key: "closed",
      header: ORDERS_COPY.closedColumns.closed,
      cell: (o) => (
        <span className="text-body-sm text-ink-muted">
          {formatStaffDateTime(o.closedAt, day.timezone)}
        </span>
      ),
    },
    {
      key: "methods",
      header: ORDERS_COPY.closedColumns.methods,
      hideBelow: "sm",
      cell: (o) => (
        <span className="text-body-sm text-ink-muted">
          {o.methods.map((m) => BILL_COPY.methods[m]).join(", ")}
        </span>
      ),
    },
    {
      key: "total",
      header: ORDERS_COPY.closedColumns.total,
      align: "end",
      cell: (o) => {
        const total = formatMoney(o.totalMinor, format, o.currency);
        return (
          <span className="tn font-mono text-price text-ink">
            {o.tipsMinor > 0
              ? BILL_COPY.totalWithTips(total, formatMoney(o.tipsMinor, format, o.currency))
              : total}
          </span>
        );
      },
    },
  ];
  return (
    <DataTable
      caption={ORDERS_COPY.closedToday}
      captionHidden
      columns={columns}
      rows={orders}
      getRowKey={(o) => o.id}
      getRowTestId={() => "closed-order"}
      empty={
        <div role="status">
          <EmptyState title={ORDERS_COPY.closedEmpty} as="p" />
        </div>
      }
    />
  );
}
