import type { TenantRole } from "@repo/shared";
import { AlertIcon, Badge, Button, CheckIcon, ClockIcon, PendingButton, cn } from "@/components/ui";
import { canTransition } from "@/lib/domain/line-status";
import {
  isLate,
  minutesSinceSent,
  ticketColumn,
  type Ticket,
  type TicketLine,
} from "@/lib/domain/tickets";
import { minutesLabel, STATION_COPY, ticketByline } from "@/lib/copy/pos";
import { LINE_STATUS_LABELS } from "../order-rules";

/** The write in flight on a ticket (for the pending label of its button). */
export type TicketAction = "start" | "ready" | "handOver" | "line" | "unbump";

export type TicketHandlers = {
  onStart: (ticket: Ticket) => void;
  onReady: (ticket: Ticket) => void;
  onHandOver: (ticket: Ticket) => void;
  onLineStart: (line: TicketLine) => void;
  onLineReady: (line: TicketLine) => void;
};

/**
 * One kitchen or bar ticket (spec 003 AC 16-19, amendment 1 S2). Presentational: the column,
 * lateness and minutes come from `lib/domain/tickets`, and which buttons a role gets from
 * `canTransition`. `readOnly` (the host) renders no write control at all.
 */
export function TicketCard({
  ticket,
  now,
  role,
  readOnly,
  busy,
  pending = null,
  handlers,
}: {
  ticket: Ticket;
  /** Server-corrected clock in ms. */
  now: number;
  role: TenantRole;
  readOnly: boolean;
  busy: boolean;
  /** Which button's write is in flight on this ticket; that button shows the pending label. */
  pending?: TicketAction | null;
  handlers: TicketHandlers;
}) {
  const column = ticketColumn(ticket);
  const late = isLate(ticket, now);
  const minutes = minutesSinceSent(ticket, now);
  const liveLines = ticket.lines.filter((l) => l.status !== "voided");
  const allVoided = liveLines.length === 0;
  const canStart =
    !readOnly && ticket.lines.some((l) => canTransition(l.status, "preparing", role));
  const canReady = !readOnly && ticket.lines.some((l) => canTransition(l.status, "ready", role));
  const canHandOver = !readOnly && column === "ready";
  // Single-line buttons only help when the ticket has more than one line to move.
  const lineButtons = !readOnly && column !== "ready" && liveLines.length > 1;

  return (
    <article
      data-testid="ticket"
      data-ticket-key={ticket.key}
      data-column={column}
      data-late={late ? "true" : "false"}
      aria-label={STATION_COPY.ticketLabel(
        ticket.tableLabel,
        ticketByline(ticket.number, ticket.openerName),
      )}
      className={cn(
        "flex flex-col gap-3 rounded-ticket border-2 bg-surface p-4 [--focus-gap:var(--hm-surface)]",
        late ? "border-danger" : "border-line",
      )}
    >
      <header className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="truncate font-mono text-ticket font-semibold text-ink tn">
            {ticket.tableLabel}
          </p>
          <p className="font-mono text-body-sm text-ink-muted tn">
            {ticketByline(ticket.number, ticket.openerName)}
          </p>
        </div>
        <div className="flex flex-col items-end gap-1">
          <p className="flex items-center gap-1.5 text-heading font-semibold text-ink-muted tn">
            <ClockIcon size={18} />
            <span>{minutesLabel(minutes)}</span>
          </p>
          {late ? (
            <Badge tone="danger" icon={<AlertIcon size={14} />}>
              {STATION_COPY.late}
            </Badge>
          ) : null}
        </div>
      </header>

      <ul className="flex flex-col divide-y divide-line border-t border-line">
        {ticket.lines.map((line) => (
          <LineRow
            key={line.id}
            line={line}
            role={role}
            showButtons={lineButtons}
            busy={busy}
            onStart={handlers.onLineStart}
            onReady={handlers.onLineReady}
          />
        ))}
      </ul>

      {allVoided ? (
        <p className="text-body font-medium text-ink-muted">{STATION_COPY.allVoided}</p>
      ) : null}

      {canStart || canReady || canHandOver ? (
        <div className="flex flex-wrap gap-2">
          {canStart ? (
            <PendingButton
              size="md"
              variant={column === "new" ? "primary" : "outline"}
              pending={pending === "start"}
              pendingLabel={STATION_COPY.pending}
              disabled={busy}
              aria-label={STATION_COPY.startTicket(ticket.tableLabel)}
              onClick={() => handlers.onStart(ticket)}
            >
              {STATION_COPY.start}
            </PendingButton>
          ) : null}
          {canReady ? (
            <PendingButton
              size="md"
              variant={column === "preparing" ? "primary" : "outline"}
              pending={pending === "ready"}
              pendingLabel={STATION_COPY.pending}
              disabled={busy}
              aria-label={STATION_COPY.readyTicket(ticket.tableLabel)}
              onClick={() => handlers.onReady(ticket)}
            >
              <CheckIcon size={18} />
              {STATION_COPY.ready}
            </PendingButton>
          ) : null}
          {canHandOver ? (
            <PendingButton
              size="md"
              variant="primary"
              pending={pending === "handOver"}
              pendingLabel={STATION_COPY.pending}
              disabled={busy}
              aria-label={STATION_COPY.handOverTicket(ticket.tableLabel)}
              onClick={() => handlers.onHandOver(ticket)}
            >
              {STATION_COPY.handedOver}
            </PendingButton>
          ) : null}
        </div>
      ) : null}
    </article>
  );
}

function LineRow({
  line,
  role,
  showButtons,
  busy,
  onStart,
  onReady,
}: {
  line: TicketLine;
  role: TenantRole;
  showButtons: boolean;
  busy: boolean;
  onStart: (line: TicketLine) => void;
  onReady: (line: TicketLine) => void;
}) {
  const voided = line.status === "voided";
  const statusText = line.status === "sent" || voided ? null : LINE_STATUS_LABELS[line.status];
  const startable = showButtons && canTransition(line.status, "preparing", role);
  const readyable = showButtons && canTransition(line.status, "ready", role);
  return (
    <li data-testid="ticket-line" data-status={line.status} className="flex items-start gap-3 py-2">
      <span
        className={cn(
          "w-8 shrink-0 text-heading font-semibold tn",
          voided ? "text-ink-subtle line-through" : "text-ink",
        )}
      >
        {line.quantity}
      </span>
      <div className="min-w-0 flex-1">
        <p
          className={cn(
            "text-heading",
            voided ? "text-ink-subtle line-through" : "font-medium text-ink",
          )}
        >
          {line.name}
        </p>
        {line.note ? (
          <p
            className={cn(
              "text-body",
              voided ? "text-ink-subtle line-through" : "font-medium text-accent-ink",
            )}
          >
            {line.note}
          </p>
        ) : null}
        {voided ? (
          <p className="text-body-sm font-semibold text-danger-ink">{STATION_COPY.voided}</p>
        ) : statusText ? (
          <p className="text-body-sm text-ink-muted">{statusText}</p>
        ) : null}
      </div>
      {startable || readyable ? (
        <div className="flex shrink-0 gap-2">
          {startable ? (
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              aria-label={STATION_COPY.startLine(line.name)}
              onClick={() => onStart(line)}
            >
              {STATION_COPY.lineStart}
            </Button>
          ) : null}
          {readyable ? (
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              aria-label={STATION_COPY.readyLine(line.name)}
              onClick={() => onReady(line)}
            >
              {STATION_COPY.lineReady}
            </Button>
          ) : null}
        </div>
      ) : null}
    </li>
  );
}
