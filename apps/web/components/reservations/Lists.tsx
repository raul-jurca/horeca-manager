import { Button, ClockIcon, EmptyState, cn } from "@/components/ui";
import { reservationsCopy } from "@/lib/copy/reservations";
import { formatClock, formatWhen, isActiveStatus } from "@/lib/domain/reservations/staff-view";
import type { MessageRow, StaffReservationRow } from "@/lib/reservations/types";
import { BookingStatus, MessageStatus } from "./StatusBadges";

const copy = reservationsCopy.staff;

/** One request waiting for staff: when, who, the note, and the two answers. */
export function RequestList({
  rows,
  timeZone,
  selectedId,
  busy,
  onSelect,
  onConfirm,
  onDecline,
}: {
  rows: readonly StaffReservationRow[];
  timeZone: string;
  selectedId: string | null;
  busy: boolean;
  onSelect: (id: string) => void;
  onConfirm: (row: StaffReservationRow) => void;
  onDecline: (row: StaffReservationRow) => void;
}) {
  if (rows.length === 0) return <EmptyState title={copy.noRequests} as="p" compact />;
  return (
    <ul className="grid gap-3 md:grid-cols-2" data-testid="to-confirm-list">
      {rows.map((r) => (
        <li
          key={r.id}
          data-testid="request-card"
          className={cn(
            "flex flex-col gap-2 rounded-card border bg-surface p-4",
            r.id === selectedId ? "border-ink" : "border-line",
          )}
        >
          <button
            type="button"
            aria-pressed={r.id === selectedId}
            aria-label={copy.openDetails(r.name, formatWhen(r.starts_at, timeZone))}
            onClick={() => onSelect(r.id)}
            className="flex min-h-11 flex-col items-start gap-0.5 rounded-md text-left focus-ring"
          >
            <span className="tn text-heading font-semibold text-ink">
              {formatWhen(r.starts_at, timeZone)}
            </span>
            <span className="text-body text-ink">
              {r.name} · {copy.party(r.party)}
            </span>
            {r.note ? <span className="text-body-sm text-ink-muted">{r.note}</span> : null}
          </button>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" disabled={busy} onClick={() => onConfirm(r)}>
              {copy.confirm}
            </Button>
            <Button size="sm" variant="outline" disabled={busy} onClick={() => onDecline(r)}>
              {copy.decline}
            </Button>
          </div>
        </li>
      ))}
    </ul>
  );
}

/** The bookings of the chosen day, in time order. A row is one touch target that opens the details. */
export function DayList({
  rows,
  timeZone,
  tableLabels,
  selectedId,
  onSelect,
}: {
  rows: readonly StaffReservationRow[];
  timeZone: string;
  tableLabels: ReadonlyMap<string, string>;
  selectedId: string | null;
  onSelect: (id: string) => void;
}) {
  if (rows.length === 0) return <EmptyState title={copy.noBookings} as="p" compact />;
  return (
    <ul aria-label={copy.listLabel} className="flex flex-col gap-2" data-testid="day-list">
      {rows.map((r) => {
        const time = formatClock(r.starts_at, timeZone);
        const table = r.table_id ? tableLabels.get(r.table_id) : undefined;
        return (
          <li key={r.id}>
            <button
              type="button"
              data-testid="booking-row"
              data-status={r.status}
              aria-pressed={r.id === selectedId}
              aria-label={copy.openDetails(r.name, time)}
              onClick={() => onSelect(r.id)}
              className={cn(
                "grid min-h-16 w-full grid-cols-[4rem_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 rounded-card border bg-surface p-3 text-left focus-ring",
                r.id === selectedId ? "border-ink" : "border-line hover:bg-surface-sunken",
                !isActiveStatus(r.status) && "opacity-80",
              )}
            >
              <span className="tn text-heading font-semibold text-ink">{time}</span>
              <span className="min-w-0">
                <span className="block truncate text-body text-ink">
                  <span className="font-medium">{r.name}</span> · {copy.party(r.party)}
                </span>
                {r.note ? (
                  <span className="block truncate text-body-sm text-ink-muted">{r.note}</span>
                ) : null}
              </span>
              <span className="flex flex-col items-end gap-1">
                <BookingStatus status={r.status} />
                <span className="tn text-body-sm text-ink-muted">
                  {table ? copy.tableName(table) : copy.noTable}
                </span>
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/** Messages that did not go out (queued, sending, held, failed), oldest first, with the way to call. */
export function MessageList({ rows, timeZone }: { rows: readonly MessageRow[]; timeZone: string }) {
  if (rows.length === 0) return <EmptyState title={copy.noMessages} as="p" compact />;
  return (
    <ul className="flex flex-col gap-2" data-testid="message-list">
      {rows.map((m) => (
        <li
          key={m.id}
          data-testid="message-row"
          data-status={m.status}
          className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-card border border-line bg-surface p-3"
        >
          <ClockIcon size={16} className="shrink-0 text-ink-muted" />
          <span className="min-w-0 flex-1">
            <span className="block text-body text-ink">
              <span className="font-medium">{copy.template[m.template]}</span>
              {m.reservation
                ? ` · ${copy.messageList.for(m.reservation.name, formatWhen(m.reservation.starts_at, timeZone))}`
                : ""}
            </span>
            {m.attempts > 1 ? (
              <span className="block text-body-sm text-ink-muted">
                {copy.messageList.attempts(m.attempts)}
              </span>
            ) : null}
          </span>
          <MessageStatus status={m.status} />
          {m.redacted_at ? (
            <span className="text-body-sm text-ink-muted" data-testid="address-erased">
              {copy.addressErased}
            </span>
          ) : m.reservation?.phone ? (
            <a
              href={`tel:${m.reservation.phone}`}
              className="tn inline-flex min-h-11 items-center rounded-pill px-3 text-body-sm font-medium text-brand-ink underline focus-ring"
            >
              {copy.messageList.callGuest(m.reservation.name, m.reservation.phone)}
            </a>
          ) : null}
        </li>
      ))}
    </ul>
  );
}
