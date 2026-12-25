import Link from "next/link";
import { AlertIcon, Badge, CheckIcon, ClockIcon, TableIcon, buttonClasses } from "@/components/ui";
import { ACTIVITY_COPY } from "@/lib/copy/manage-activity";
import { momentText } from "@/lib/domain/activity";
import type { OrderTimelineData } from "@/lib/manage/activity";
import { ActivityList } from "./ActivityList";

const C = ACTIVITY_COPY.timeline;

const STATUS = {
  open: { tone: "info", icon: <ClockIcon size={14} /> },
  closed: { tone: "success", icon: <CheckIcon size={14} /> },
  cancelled: { tone: "danger", icon: <AlertIcon size={14} /> },
} as const;

/** `/manage/activity/orders/[orderId]`: one order's entries, oldest first. */
export function OrderTimelineView({
  data,
  backHref,
}: {
  data: OrderTimelineData;
  backHref: string;
}) {
  const { order } = data;
  const status = STATUS[order.status];
  return (
    <div className="space-y-4">
      <Link
        href={backHref}
        prefetch={false}
        className={buttonClasses({ variant: "outline", size: "sm" })}
      >
        <span aria-hidden="true">←</span> {C.back}
      </Link>
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="font-serif text-4xl leading-tight tracking-tight text-ink">
            {C.title(order.number)}
          </h1>
          <Badge tone={status.tone} icon={status.icon}>
            {C.status[order.status]}
          </Badge>
        </div>
        <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-body text-ink-muted">
          <span className="inline-flex items-center gap-1.5">
            <TableIcon size={16} aria-hidden="true" />
            {C.table(order.table_label)}
          </span>
          <span>{C.opened(momentText(order.opened_at, data.timezone))}</span>
          {order.closed_at ? (
            <span>{C.closed(momentText(order.closed_at, data.timezone))}</span>
          ) : null}
        </p>
        <p className="text-body-sm text-ink-subtle">{C.subtitle}</p>
      </div>

      {data.truncated ? (
        <p
          role="status"
          className="rounded-lg bg-warning-soft px-4 py-3 text-body font-medium text-warning-ink"
        >
          <span aria-hidden="true">! </span>
          {C.truncated}
        </p>
      ) : null}

      {data.rows.length === 0 ? (
        <p className="rounded-card border border-line bg-surface p-4 text-body text-ink-muted">
          {C.empty}
        </p>
      ) : (
        <ActivityList
          rows={data.rows}
          timezone={data.timezone}
          format={data.format}
          orderBase={null}
        />
      )}
      <p className="text-body-sm text-ink-subtle">{C.notLinked}</p>
    </div>
  );
}
