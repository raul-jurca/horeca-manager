import type { LineStatus, Station } from "@repo/shared";

/**
 * Station display tickets (spec 003 AC 16-19, amendment 1 S2). Pure: no framework imports, the
 * clock is always passed in (use `serverNow(offset)` on the client, the server time on the server).
 *
 * A ticket is the lines of one order, send batch and station. Bump (the "Handed over" button)
 * stores `bumped_at` on all of its lines; a ticket whose lines are all bumped has left the display.
 */

/** A ticket waiting longer than this since it was sent, and not ready, is Late (AC 19). */
export const LATE_AFTER_MINUTES = 15;
const MINUTE_MS = 60_000;
/** The Recall list shows the last 10 bumped tickets of the day (AC 18). */
export const RECALL_LIMIT = 10;

export type TicketColumn = "new" | "preparing" | "ready";
export const TICKET_COLUMNS = ["new", "preparing", "ready"] as const satisfies TicketColumn[];

/** The part of an order line a ticket needs. Draft lines (no `send_batch`) never belong to one. */
export type TicketLine = {
  id: string;
  order_id: string;
  send_batch: number | null;
  station: Station;
  name: string;
  quantity: number;
  note: string | null;
  status: LineStatus;
  sent_at: string | null;
  ready_at: string | null;
  bumped_at: string | null;
  void_reason: string | null;
};

/** Per-order context shown on every ticket of the order. */
export type TicketOrder = {
  number: number;
  tableLabel: string;
  /** Already shortened (`shortName`), "—" when the opener is not a member any more. */
  openerName: string;
};

export type Ticket = TicketOrder & {
  /** `<order id>:<send batch>:<station>`, stable across reloads. */
  key: string;
  order_id: string;
  send_batch: number;
  station: Station;
  /** Oldest `sent_at` of the ticket's lines. */
  sentAt: string;
  /** Latest `bumped_at` when every line is bumped, else null. */
  bumpedAt: string | null;
  lines: TicketLine[];
};

export function ticketKey(k: { order_id: string; send_batch: number; station: Station }): string {
  return `${k.order_id}:${k.send_batch}:${k.station}`;
}

function time(iso: string | null): number {
  return iso === null ? Number.NaN : new Date(iso).getTime();
}

/**
 * Group sent lines into tickets. Lines without a batch (drafts), without a sent time, or whose
 * order is not in `orders` are skipped. Each ticket's lines keep their input order. Result: oldest
 * sent first, ties by order number then key, so the order is stable.
 */
export function groupTickets(
  lines: readonly TicketLine[],
  orders: ReadonlyMap<string, TicketOrder>,
): Ticket[] {
  const groups = new Map<string, Ticket>();
  for (const line of lines) {
    if (line.send_batch === null || line.sent_at === null || line.status === "draft") continue;
    const order = orders.get(line.order_id);
    if (!order) continue;
    const key = ticketKey({ ...line, send_batch: line.send_batch });
    const ticket = groups.get(key);
    if (ticket) {
      ticket.lines.push(line);
      if (time(line.sent_at) < time(ticket.sentAt)) ticket.sentAt = line.sent_at;
    } else {
      groups.set(key, {
        ...order,
        key,
        order_id: line.order_id,
        send_batch: line.send_batch,
        station: line.station,
        sentAt: line.sent_at,
        bumpedAt: null,
        lines: [line],
      });
    }
  }
  for (const t of groups.values()) {
    if (t.lines.every((l) => l.bumped_at !== null)) {
      t.bumpedAt = t.lines.reduce(
        (latest, l) => (time(l.bumped_at) > time(latest) ? (l.bumped_at as string) : latest),
        t.lines[0]?.bumped_at as string,
      );
    }
  }
  return [...groups.values()].sort(
    (a, b) => time(a.sentAt) - time(b.sentAt) || a.number - b.number || a.key.localeCompare(b.key),
  );
}

/**
 * The column follows the least advanced line that is not voided; served counts as ready.
 * A ticket whose lines are all voided shows in Ready (AC 16).
 */
export function ticketColumn(ticket: Pick<Ticket, "lines">): TicketColumn {
  let column: TicketColumn = "ready";
  for (const { status } of ticket.lines) {
    if (status === "sent") return "new";
    if (status === "preparing") column = "preparing";
  }
  return column;
}

export function isBumped(ticket: Pick<Ticket, "bumpedAt">): boolean {
  return ticket.bumpedAt !== null;
}

/** Whole minutes since the ticket was sent, never negative. */
export function minutesSinceSent(ticket: Pick<Ticket, "sentAt">, now: number): number {
  const sent = time(ticket.sentAt);
  if (Number.isNaN(sent)) return 0;
  return Math.max(0, Math.floor((now - sent) / MINUTE_MS));
}

/** Late: more than 15 minutes since sent and not in Ready (AC 19). */
export function isLate(ticket: Pick<Ticket, "sentAt" | "lines">, now: number): boolean {
  if (ticketColumn(ticket) === "ready") return false;
  return now - time(ticket.sentAt) > LATE_AFTER_MINUTES * MINUTE_MS;
}

/** Tickets still on the display (not bumped), oldest first. */
export function activeTickets(tickets: readonly Ticket[]): Ticket[] {
  return tickets.filter((t) => !isBumped(t));
}

export function ticketsByColumn(tickets: readonly Ticket[]): Record<TicketColumn, Ticket[]> {
  const columns: Record<TicketColumn, Ticket[]> = { new: [], preparing: [], ready: [] };
  for (const t of tickets) columns[ticketColumn(t)].push(t);
  return columns;
}

export type StationSummary = {
  /** Tickets on the display (every column). */
  ticketCount: number;
  /** Minutes the oldest ticket that is not ready has been waiting; null when none is waiting. */
  oldestWaitingMinutes: number | null;
};

/** Data of the summary line, e.g. "6 tickets · oldest waiting 14 min" (amendment 1, AC 6). */
export function summarizeStation(tickets: readonly Ticket[], now: number): StationSummary {
  const active = activeTickets(tickets);
  let oldest: number | null = null;
  for (const t of active) {
    if (ticketColumn(t) === "ready") continue;
    const minutes = minutesSinceSent(t, now);
    if (oldest === null || minutes > oldest) oldest = minutes;
  }
  return { ticketCount: active.length, oldestWaitingMinutes: oldest };
}

/** Calendar date (YYYY-MM-DD) of an instant in a time zone. */
function dayKey(ms: number, timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(ms);
}

/**
 * The Recall list: bumped tickets of today (in the tenant's time zone), most recently bumped
 * first, at most `limit` (AC 18). Bump also works on closed orders, so orders are not checked.
 */
export function recallTickets(
  tickets: readonly Ticket[],
  now: number,
  timeZone: string,
  limit: number = RECALL_LIMIT,
): Ticket[] {
  const today = dayKey(now, timeZone);
  return tickets
    .filter((t) => t.bumpedAt !== null && dayKey(time(t.bumpedAt), timeZone) === today)
    .sort((a, b) => time(b.bumpedAt) - time(a.bumpedAt) || a.key.localeCompare(b.key))
    .slice(0, limit);
}
