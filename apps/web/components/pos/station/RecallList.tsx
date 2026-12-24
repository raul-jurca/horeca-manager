import type { Ticket } from "@/lib/domain/tickets";
import { Button } from "@/components/ui";
import { formatStaffDateTime, STATION_COPY, ticketByline } from "@/lib/copy/pos";

/** The station's last bumped tickets of the day, with "Put back" (un-bump) for write roles. */
export function RecallList({
  id,
  tickets,
  timeZone,
  readOnly,
  busyKey,
  onUnbump,
}: {
  id: string;
  tickets: Ticket[];
  timeZone: string;
  readOnly: boolean;
  busyKey: string | null;
  onUnbump: (ticket: Ticket) => void;
}) {
  return (
    <section
      id={id}
      aria-label={STATION_COPY.recallTitle}
      className="rounded-card border border-line bg-surface p-4"
    >
      <h2 className="text-heading font-semibold text-ink">{STATION_COPY.recallTitle}</h2>
      {tickets.length === 0 ? (
        <p className="mt-2 text-body text-ink-muted">{STATION_COPY.recallEmpty}</p>
      ) : (
        <ul className="mt-2 flex flex-col divide-y divide-line">
          {tickets.map((t) => (
            <li
              key={t.key}
              data-testid="recall-ticket"
              className="flex flex-wrap items-center gap-3 py-2"
            >
              <p className="min-w-0 flex-1 text-body text-ink">
                <span className="font-mono text-heading font-semibold tn">{t.tableLabel}</span>
                <span className="font-mono text-ink-muted tn">
                  {" · "}
                  {ticketByline(t.number, t.openerName)}
                </span>
                <span className="block text-body-sm text-ink-muted">
                  {STATION_COPY.handedOverAt(formatStaffDateTime(t.bumpedAt ?? t.sentAt, timeZone))}
                </span>
              </p>
              {readOnly ? null : (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busyKey === t.key}
                  aria-label={STATION_COPY.unbumpTicket(t.tableLabel)}
                  onClick={() => onUnbump(t)}
                >
                  {STATION_COPY.unbump}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
