import { describe, expect, it } from "vitest";
import type { LineStatus } from "@repo/shared";
import {
  LATE_AFTER_MINUTES,
  activeTickets,
  groupTickets,
  isBumped,
  isLate,
  minutesSinceSent,
  recallTickets,
  summarizeStation,
  ticketColumn,
  ticketsByColumn,
  type Ticket,
  type TicketLine,
  type TicketOrder,
} from "./tickets";

const T0 = Date.parse("2026-12-24T12:00:00Z");
const min = (m: number) => new Date(T0 + m * 60_000).toISOString();
const O1 = "o1";
const O2 = "o2";
const orders = new Map<string, TicketOrder>([
  [O1, { number: 51, tableLabel: "T4", openerName: "Andrei P." }],
  [O2, { number: 52, tableLabel: "T7", openerName: "—" }],
]);
let n = 0;
const line = (o: Partial<TicketLine> = {}): TicketLine => ({
  id: `l${++n}`,
  order_id: O1,
  send_batch: 1,
  station: "kitchen",
  name: "Pizza",
  quantity: 1,
  note: null,
  status: "sent",
  sent_at: min(-10),
  ready_at: null,
  bumped_at: null,
  void_reason: null,
  ...o,
});
const ticketOf = (...lines: TicketLine[]): Ticket => {
  const [t] = groupTickets(lines, orders);
  if (!t) throw new Error("no ticket");
  return t;
};
const withStatuses = (...s: LineStatus[]) => ticketOf(...s.map((status) => line({ status })));

describe("groupTickets", () => {
  it("groups by order, send batch and station", () => {
    const tickets = groupTickets(
      [line(), line(), line({ send_batch: 2 }), line({ station: "bar" }), line({ order_id: O2 })],
      orders,
    );
    expect(tickets.map((t) => [t.order_id, t.send_batch, t.station, t.lines.length])).toEqual([
      [O1, 1, "bar", 1],
      [O1, 1, "kitchen", 2],
      [O1, 2, "kitchen", 1],
      [O2, 1, "kitchen", 1],
    ]);
  });

  it("carries the order context and a stable key", () => {
    const t = ticketOf(line());
    expect(t).toMatchObject({ number: 51, tableLabel: "T4", openerName: "Andrei P." });
    expect(t.key).toBe(`${O1}:1:kitchen`);
  });

  it("skips drafts, unsent lines and orders it does not know", () => {
    expect(
      groupTickets(
        [
          line({ status: "draft", send_batch: null, sent_at: null }),
          line({ sent_at: null }),
          line({ order_id: "unknown" }),
        ],
        orders,
      ),
    ).toEqual([]);
  });

  it("returns nothing for no lines", () => {
    expect(groupTickets([], orders)).toEqual([]);
  });

  it("sorts oldest sent first, then by order number", () => {
    const tickets = groupTickets(
      [
        line({ order_id: O2, sent_at: min(-5) }),
        line({ order_id: O1, sent_at: min(-5) }),
        line({ order_id: O2, send_batch: 2, sent_at: min(-20) }),
      ],
      orders,
    );
    expect(tickets.map((t) => [t.number, t.send_batch])).toEqual([
      [52, 2],
      [51, 1],
      [52, 1],
    ]);
  });

  it("uses the oldest sent time of the ticket", () => {
    expect(ticketOf(line({ sent_at: min(-3) }), line({ sent_at: min(-8) })).sentAt).toBe(min(-8));
  });

  it("is bumped only when every line is bumped, at the latest bump time", () => {
    expect(ticketOf(line({ bumped_at: min(-1) }), line()).bumpedAt).toBeNull();
    expect(ticketOf(line({ bumped_at: min(-2) }), line({ bumped_at: min(-1) })).bumpedAt).toBe(
      min(-1),
    );
  });
});

describe("ticketColumn", () => {
  it.each<[LineStatus[], string]>([
    [["sent"], "new"],
    [["preparing"], "preparing"],
    [["ready"], "ready"],
    [["served"], "ready"],
    [["sent", "ready"], "new"],
    [["sent", "preparing"], "new"],
    [["preparing", "ready", "served"], "preparing"],
    [["ready", "served"], "ready"],
    [["voided", "sent"], "new"],
    [["voided", "ready"], "ready"],
    [["voided", "preparing"], "preparing"],
    [["voided", "voided"], "ready"],
  ])("%j -> %s", (statuses, column) => {
    expect(ticketColumn(withStatuses(...statuses))).toBe(column);
  });

  it("puts an empty ticket in Ready", () => {
    expect(ticketColumn({ lines: [] })).toBe("ready");
  });
});

describe("lateness", () => {
  const sentAgo = (m: number, status: LineStatus = "sent") =>
    ticketOf(line({ sent_at: min(-m), status }));

  it("is not late at exactly 15 minutes, late after", () => {
    expect(LATE_AFTER_MINUTES).toBe(15);
    expect(isLate(sentAgo(15), T0)).toBe(false);
    expect(isLate(sentAgo(15), T0 + 1)).toBe(true);
    expect(isLate(sentAgo(16), T0)).toBe(true);
  });

  it("never marks a ready (or all-voided) ticket late", () => {
    expect(isLate(sentAgo(60, "ready"), T0)).toBe(false);
    expect(isLate(sentAgo(60, "served"), T0)).toBe(false);
    expect(isLate(sentAgo(60, "voided"), T0)).toBe(false);
  });

  it("marks a preparing ticket late", () => {
    expect(isLate(sentAgo(20, "preparing"), T0)).toBe(true);
  });

  it("follows the injected clock", () => {
    expect(isLate(sentAgo(10), T0)).toBe(false);
    expect(isLate(sentAgo(10), T0 + 6 * 60_000)).toBe(true);
  });

  it("counts whole minutes since sent, never negative", () => {
    expect(minutesSinceSent(sentAgo(14), T0 + 59_000)).toBe(14);
    expect(minutesSinceSent(sentAgo(14), T0 + 60_000)).toBe(15);
    expect(minutesSinceSent(sentAgo(-5), T0)).toBe(0); // client clock behind the server
  });
});

describe("columns and summary", () => {
  const tickets = groupTickets(
    [
      line({ order_id: O1, sent_at: min(-14), status: "sent" }),
      line({ order_id: O2, sent_at: min(-9), status: "preparing" }),
      line({ order_id: O1, send_batch: 2, sent_at: min(-30), status: "ready" }),
      line({ order_id: O2, send_batch: 2, sent_at: min(-40), status: "ready", bumped_at: min(-1) }),
    ],
    orders,
  );

  it("splits active tickets into columns, oldest first", () => {
    const cols = ticketsByColumn(activeTickets(tickets));
    expect(cols.new.map((t) => t.number)).toEqual([51]);
    expect(cols.preparing.map((t) => t.number)).toEqual([52]);
    expect(cols.ready.map((t) => t.send_batch)).toEqual([2]);
  });

  it("drops bumped tickets from the display", () => {
    expect(activeTickets(tickets)).toHaveLength(3);
    expect(tickets.filter(isBumped)).toHaveLength(1);
  });

  it("counts tickets and finds the oldest waiting one, ignoring ready tickets", () => {
    expect(summarizeStation(tickets, T0)).toEqual({ ticketCount: 3, oldestWaitingMinutes: 14 });
  });

  it("says nothing is waiting when everything is ready or the display is empty", () => {
    const ready = groupTickets([line({ status: "ready", sent_at: min(-50) })], orders);
    expect(summarizeStation(ready, T0)).toEqual({ ticketCount: 1, oldestWaitingMinutes: null });
    expect(summarizeStation([], T0)).toEqual({ ticketCount: 0, oldestWaitingMinutes: null });
  });
});

describe("recallTickets", () => {
  const TZ = "Europe/Bucharest";
  const bumpedAt = (iso: string, order = O1, batch = 1) =>
    line({ order_id: order, send_batch: batch, status: "ready", bumped_at: iso });
  const now = Date.parse("2026-12-24T12:00:00Z"); // 14:00 in Bucharest (EET, UTC+2)

  it("lists bumped tickets, most recent first, ignoring active ones", () => {
    const tickets = groupTickets(
      [
        bumpedAt("2026-12-24T09:00:00Z", O1, 1),
        bumpedAt("2026-12-24T11:00:00Z", O2, 1),
        line({ status: "ready", send_batch: 3 }),
      ],
      orders,
    );
    expect(recallTickets(tickets, now, TZ).map((t) => [t.number, t.send_batch])).toEqual([
      [52, 1],
      [51, 1],
    ]);
  });

  it("keeps only the last 10", () => {
    const lines = Array.from({ length: 12 }, (_, i) =>
      bumpedAt(`2026-12-24T10:${String(i).padStart(2, "0")}:00Z`, O1, i + 1),
    );
    const recalled = recallTickets(groupTickets(lines, orders), now, TZ);
    expect(recalled).toHaveLength(10);
    expect(recalled[0]?.send_batch).toBe(12);
    expect(recalled[9]?.send_batch).toBe(3);
  });

  it("uses the tenant's day: 23:30 UTC on the 23rd is already the 24th in Bucharest", () => {
    const tickets = groupTickets([bumpedAt("2026-12-23T23:30:00Z")], orders);
    expect(recallTickets(tickets, now, TZ)).toHaveLength(1);
    expect(recallTickets(tickets, now, "UTC")).toHaveLength(0);
  });

  it("drops a ticket bumped before local midnight", () => {
    // 21:59 UTC = 23:59 Bucharest on the 23rd
    const tickets = groupTickets([bumpedAt("2026-12-23T21:59:00Z")], orders);
    expect(recallTickets(tickets, now, TZ)).toEqual([]);
  });

  it("handles the summer offset (UTC+3)", () => {
    const summer = Date.parse("2026-07-10T10:00:00Z"); // 13:00 local
    const tickets = groupTickets(
      [bumpedAt("2026-07-09T21:30:00Z", O1, 1), bumpedAt("2026-07-09T20:59:00Z", O1, 2)],
      orders,
    );
    // 21:30Z = 00:30 on the 10th (in); 20:59Z = 23:59 on the 9th (out)
    expect(recallTickets(tickets, summer, TZ).map((t) => t.send_batch)).toEqual([1]);
  });

  it("is empty with no tickets", () => {
    expect(recallTickets([], now, TZ)).toEqual([]);
  });
});
