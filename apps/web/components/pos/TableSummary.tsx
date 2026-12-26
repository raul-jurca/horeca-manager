import Link from "next/link";
import {
  Badge,
  Button,
  ClockIcon,
  CloseIcon,
  DescriptionList,
  buttonClasses,
  type BadgeTone,
} from "@/components/ui";
import { reservationsCopy } from "@/lib/copy/reservations";
import { TABLE_STATE_LABELS, type TableState } from "@/lib/domain/table-state";
import { posCopy } from "@/lib/copy/pos";
import { pwaCopy } from "@/lib/copy/pwa";
import type { PosMapTable } from "@/lib/pos/types";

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
  reservedAt = null,
  connected = true,
  onOpenOffline,
  onClose,
}: {
  table: PosMapTable | null;
  state: TableState | null;
  elapsed: string | null;
  orderHref: string | null;
  /** A role that cannot open orders (host): the link only views the table. */
  readOnly?: boolean;
  /** "20:30" when a booking on this table starts soon. */
  reservedAt?: string | null;
  /** The device can reach the server. Offline, the order screen can't load: a free table is opened in the queue instead. */
  connected?: boolean;
  /** Queue an open item for this free table (spec 007 AC 31). */
  onOpenOffline?: () => void;
  onClose: () => void;
}) {
  const base =
    "rounded-t-card border-t border-line bg-surface-raised p-4 shadow-lg lg:sticky lg:top-4 lg:self-start lg:rounded-card lg:border lg:shadow-none";
  if (!table || !state) {
    return (
      <aside aria-label={posCopy.summary.label} className={`${base} hidden lg:block`}>
        <p className="text-body text-ink-muted">{posCopy.summary.selectPrompt}</p>
      </aside>
    );
  }
  const { order } = table;
  const counts = order?.lineCounts;
  const words = posCopy.summary.itemWords;
  const parts = counts
    ? (Object.keys(words) as (keyof typeof words)[])
        .filter((key) => counts[key] > 0)
        .map((key) => `${counts[key]} ${words[key]}`)
    : [];
  const name = posCopy.tableName(table.label, table.shape);
  return (
    <aside
      aria-label={posCopy.summary.forTable(name)}
      className={`${base} fixed inset-x-0 bottom-0 z-30 max-h-[60dvh] overflow-y-auto lg:max-h-none`}
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-title font-semibold text-ink">{name}</h2>
          <p className="text-body-sm text-ink-muted">{posCopy.seats(table.seats)}</p>
        </div>
        <div className="flex items-center gap-2">
          <Badge
            tone={table.opening ? "warning" : STATE_TONES[state]}
            icon={table.opening ? <ClockIcon size={14} /> : undefined}
          >
            {table.opening ? pwaCopy.offline.opening : TABLE_STATE_LABELS[state]}
          </Badge>
          <Button
            variant="ghost"
            size="icon"
            aria-label={posCopy.summary.close}
            className="lg:hidden"
            onClick={onClose}
          >
            <CloseIcon />
          </Button>
        </div>
      </div>
      {reservedAt ? (
        <p className="mt-3">
          <Badge tone="info" icon={<ClockIcon size={14} />}>
            {reservationsCopy.staff.reservedBadge(reservedAt)}
          </Badge>
        </p>
      ) : null}
      {order ? (
        <DescriptionList
          layout="inline"
          dense
          className="tn mt-3"
          items={[
            { key: "guests", term: posCopy.summary.guests, details: order.guest_count },
            { key: "seated", term: posCopy.summary.seatedFor, details: elapsed ?? "…" },
            {
              key: "items",
              term: posCopy.summary.items,
              details: parts.length ? parts.join(", ") : posCopy.summary.noItems,
            },
          ]}
        />
      ) : (
        <p className="mt-3 text-body text-ink-muted">{posCopy.summary.noOrder}</p>
      )}
      {!connected && orderHref ? (
        table.opening ? (
          <p className="mt-4 text-body-sm text-ink-muted">{pwaCopy.offline.openingHint}</p>
        ) : !order && !readOnly && onOpenOffline ? (
          <Button size="md" className="mt-4 w-full" onClick={onOpenOffline}>
            {pwaCopy.offline.openOffline}
          </Button>
        ) : (
          <p className="mt-4 text-body-sm text-ink-muted">{pwaCopy.offline.needsConnection}</p>
        )
      ) : orderHref ? (
        <Link href={orderHref} className={buttonClasses({ size: "md", className: "mt-4 w-full" })}>
          {readOnly
            ? posCopy.summary.view
            : order
              ? posCopy.summary.continue
              : posCopy.summary.open}
        </Link>
      ) : null}
    </aside>
  );
}
