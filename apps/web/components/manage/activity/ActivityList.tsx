import Link from "next/link";
import type { ActivityRow, TenantMoneyFormat } from "@repo/shared";
import { AlertIcon, TableIcon, cn } from "@/components/ui";
import { ACTIVITY_COPY } from "@/lib/copy/manage-activity";
import {
  actorLabel,
  clockText,
  describeActivity,
  groupByDay,
  roleText,
} from "@/lib/domain/activity";

const C = ACTIVITY_COPY.list;

function Entry({
  row,
  timezone,
  format,
  orderBase,
}: {
  row: ActivityRow;
  timezone: string;
  format: TenantMoneyFormat;
  /** Where an order's timeline lives (`…/manage/activity/orders`); null hides the link (already on that page). */
  orderBase: string | null;
}) {
  const what = describeActivity(row, { format, timezone });
  const who = actorLabel(row);
  const role = roleText(who.role);
  return (
    <li className="grid gap-x-4 gap-y-1 px-4 py-3 md:grid-cols-[4rem_12rem_1fr_auto] md:items-start">
      <time dateTime={row.occurred_at} className="font-mono text-body-sm text-ink-muted tn">
        <span className="sr-only">{C.time} </span>
        {clockText(row.occurred_at, timezone)}
      </time>
      <p className="min-w-0 text-body text-ink">
        <span className="font-medium">{who.name}</span>
        {who.suffix ? <span className="text-ink-muted"> {who.suffix}</span> : null}
        {role ? <span className="block text-body-sm text-ink-muted">{role}</span> : null}
      </p>
      <div className="min-w-0">
        <p className="flex items-start gap-2 text-body text-ink">
          {what.attention ? (
            <AlertIcon size={16} aria-hidden="true" className="mt-1 shrink-0 text-danger-ink" />
          ) : null}
          <span>
            {what.attention ? <span className="sr-only">{C.attention}: </span> : null}
            {what.text}
          </span>
        </p>
        {what.detail ? <p className="text-body-sm text-ink-muted">{what.detail}</p> : null}
      </div>
      <p className={cn("flex flex-wrap items-center gap-x-3 gap-y-1 md:justify-end")}>
        {row.table_label ? (
          <span className="inline-flex items-center gap-1.5 text-body-sm text-ink-muted">
            <TableIcon size={14} aria-hidden="true" />
            {C.table(row.table_label)}
          </span>
        ) : null}
        {row.order_id && orderBase ? (
          <Link
            href={`${orderBase}/${row.order_id}`}
            prefetch={false}
            aria-label={C.orderLink(row.order_number)}
            className="focus-ring inline-flex min-h-11 items-center rounded-md px-1 font-mono text-body-sm font-medium text-brand-ink underline underline-offset-2 tn"
          >
            {C.order(row.order_number)}
          </Link>
        ) : row.order_number !== null ? (
          <span className="font-mono text-body-sm text-ink-muted tn">
            {C.order(row.order_number)}
          </span>
        ) : null}
      </p>
    </li>
  );
}

/**
 * The entries, grouped under a heading per local day, in the order given. A heading and a list per day: a screen reader
 * jumps from day to day, and each entry is a list item with its time, person, action, table and order.
 */
export function ActivityList({
  rows,
  timezone,
  format,
  orderBase,
}: {
  rows: readonly ActivityRow[];
  timezone: string;
  format: TenantMoneyFormat;
  orderBase: string | null;
}) {
  const groups = groupByDay(rows, timezone);
  return (
    <div className="space-y-5" aria-label={C.label} role="region">
      {groups.map((g) => (
        <section key={g.key} aria-labelledby={`day-${g.key}`}>
          <h2 id={`day-${g.key}`} className="mb-2 text-heading font-semibold text-ink">
            {g.label}
          </h2>
          <ol className="divide-y divide-line overflow-hidden rounded-card border border-line bg-surface">
            {g.rows.map((row) => (
              <Entry
                key={`${row.source}-${row.id}`}
                row={row}
                timezone={timezone}
                format={format}
                orderBase={orderBase}
              />
            ))}
          </ol>
        </section>
      ))}
    </div>
  );
}
