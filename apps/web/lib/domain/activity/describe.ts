import type { ActivityRow, TenantMoneyFormat } from "@repo/shared";
import { formatMoney } from "../../format/money";

/**
 * The words of a log row (spec 006 amendment 1 AC 8): what happened, from the action and its summary. Pure.
 *
 * `summary` is whatever the database wrote: only changed fields as `{ field: { from, to } }` for edits, plain values
 * for events, money in minor units next to its `currency`. Everything is read defensively (a missing or odd field
 * leaves that part out, never throws), and only keys the log is known to write are used, so a name, phone, email or
 * note can never reach the screen from here. The one free text shown is a staff-typed reason (void, decline).
 */
export type DescribeContext = { format: TenantMoneyFormat; timezone: string };
export type Described = {
  /** One line: "Added 2 × Soup". */
  text: string;
  /** A second, quieter line, or null. */
  detail: string | null;
  /** The row undoes or refuses something (a void, a cancel, a decline, a removal): the row carries an icon. */
  attention: boolean;
};

type Summary = Record<string, unknown>;
const isObj = (v: unknown): v is Summary =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): string | null =>
  typeof v === "string" && v.trim() !== "" ? v.trim() : null;
const int = (v: unknown): number | null =>
  typeof v === "number" && Number.isFinite(v) ? Math.trunc(v) : null;
const ft = (v: unknown): { from: unknown; to: unknown } | null =>
  isObj(v) && ("from" in v || "to" in v) ? { from: v.from, to: v.to } : null;
const plain = (v: unknown): string | null =>
  typeof v === "string"
    ? str(v)
    : typeof v === "number" || typeof v === "boolean"
      ? String(v)
      : null;

/** "bar_counter" -> "bar counter". */
const words = (v: string) => v.replaceAll("_", " ");
const count = (n: number | null, one: string, many: string) =>
  `${n ?? 1} ${(n ?? 1) === 1 ? one : many}`;
const reasonOf = (s: Summary) => str(s.reason);
const withReason = (text: string, s: Summary) => {
  const r = reasonOf(s);
  return r ? `${text} (${r})` : text;
};

/** "from 2 to 4", or null when there is nothing to say. */
function change(v: unknown, show: (x: unknown) => string | null = plain): string | null {
  const c = ft(v);
  if (!c) return null;
  const from = show(c.from);
  const to = show(c.to);
  if (from !== null && to !== null) return `${from} → ${to}`;
  return to;
}

/** Items as "2 × Soup, 1 × Cake". */
function items(v: unknown): string | null {
  if (!Array.isArray(v)) return null;
  const parts = v.filter(isObj).flatMap((i) => {
    const name = str(i.name);
    if (!name) return [];
    const q = int(i.quantity);
    return [q === null ? name : `${q} × ${name}`];
  });
  return parts.length > 0 ? parts.join(", ") : null;
}

function time(v: unknown, timezone: string): string | null {
  const s = str(v);
  if (!s) return null;
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return null;
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: timezone,
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(d);
}

const STATION: Record<string, string> = { kitchen: "the kitchen", bar: "the bar" };
const station = (v: unknown) => STATION[str(v) ?? ""] ?? (str(v) ? `the ${str(v)}` : null);
const METHOD: Record<string, string> = { cash: "cash", card: "card" };

function money(ctx: DescribeContext, minor: unknown, currency: unknown): string | null {
  const m = int(minor);
  if (m === null) return null;
  return formatMoney(m, ctx.format, str(currency) ?? undefined);
}

const done = (text: string, detail: string | null = null, attention = false): Described => ({
  text,
  detail,
  attention,
});

function describeActivityRow(row: ActivityRow, s: Summary, ctx: DescribeContext): Described {
  const label = row.table_label;
  const t = label ? ` ${label}` : "";
  switch (row.action) {
    case "order_opened": {
      const g = int(s.guests);
      return done("Opened the order", g !== null ? count(g, "guest", "guests") : null);
    }
    case "guests_changed": {
      const c = change(s.guests);
      return done("Changed the number of guests", c);
    }
    case "bill_requested":
      return done("Requested the bill");
    case "bill_request_cleared":
      return done("Cleared the bill request");
    case "split_set": {
      const parts = int(s.parts);
      const base = money(ctx, s.base_minor, s.currency);
      return done(
        parts !== null ? `Split the bill into ${parts} equal parts` : "Split the bill",
        base ? `Base ${base}` : null,
      );
    }
    case "split_cleared": {
      const parts = int(s.parts);
      return done("Cleared the bill split", parts !== null ? `Was ${parts} parts` : null);
    }
    case "order_closed": {
      const total = money(ctx, s.total_minor, s.currency);
      const paid = money(ctx, s.paid_minor, s.currency);
      const tips = int(s.tips_minor) ? money(ctx, s.tips_minor, s.currency) : null;
      const bits = [
        total ? `Total ${total}` : null,
        paid ? `paid ${paid}` : null,
        tips ? `tips ${tips}` : null,
      ].filter((x): x is string => x !== null);
      return done("Closed the order", bits.length > 0 ? bits.join(", ") : null);
    }
    case "order_cancelled":
      return done("Cancelled the order", null, true);
    case "order_moved":
      return done("Moved the order to another table");
    case "lines_added": {
      const list = items(s.items);
      return done(list ? `Added ${list}` : `Added ${count(int(s.count), "line", "lines")}`);
    }
    case "line_changed": {
      const name = str(s.name);
      const q = change(s.quantity, (x) => (int(x) === null ? null : String(int(x))));
      const note = s.note_changed === true ? "note edited" : null;
      const bits = [q ? `quantity ${q}` : null, note].filter((x): x is string => x !== null);
      return done(
        name ? `Changed ${name}` : "Changed a line",
        bits.length > 0 ? bits.join(", ") : null,
      );
    }
    case "line_removed": {
      const list = items(s.items);
      return done(list ? `Removed ${list}` : `Removed ${count(int(s.count), "line", "lines")}`);
    }
    case "lines_sent": {
      const n = int(s.count);
      const st = station(s.station);
      return done(`Sent ${count(n, "line", "lines")}${st ? ` to ${st}` : ""}`);
    }
    case "lines_status": {
      const n = count(int(s.count), "line", "lines");
      const st = station(s.station);
      const to = str(s.to);
      const verb =
        to === "preparing"
          ? `Started preparing ${n}`
          : to === "ready"
            ? `Marked ${n} ready`
            : to === "served"
              ? `Marked ${n} served`
              : `Changed the status of ${n}`;
      return done(verb, st ? `From ${st}` : null);
    }
    case "ticket_bumped":
    case "ticket_recalled": {
      const st = station(s.station);
      const n = count(int(s.count), "line", "lines");
      const verb = row.action === "ticket_bumped" ? "Bumped" : "Recalled";
      return done(`${verb} a ticket${st ? ` of ${st}` : ""}`, n);
    }
    case "line_voided": {
      const name = str(s.name) ?? "a line";
      const q = int(s.quantity);
      const text = withReason(`Voided line ${q !== null && q > 1 ? `${q} × ` : ""}${name}`, s);
      return done(text, money(ctx, s.amount_minor, s.currency), true);
    }
    case "payment_recorded": {
      const amount = money(ctx, s.amount_minor, s.currency);
      const tip = int(s.tip_minor) ? money(ctx, s.tip_minor, s.currency) : null;
      const text = `Payment ${amount ?? ""}${tip ? ` + tip ${tip}` : ""}`.trim();
      const method = METHOD[str(s.method) ?? ""] ?? str(s.method);
      const part = int(s.split_part);
      const itemsPaid = int(s.items);
      const bits = [
        method ? `By ${method}` : null,
        part !== null ? `part ${part}` : null,
        itemsPaid !== null ? count(itemsPaid, "item", "items") : null,
      ].filter((x): x is string => x !== null);
      return done(text, bits.length > 0 ? bits.join(", ") : null);
    }
    case "payment_voided": {
      const amount = money(ctx, s.amount_minor, s.currency);
      return done(withReason(`Voided payment ${amount ?? ""}`.trim(), s), null, true);
    }
    case "table_created": {
      const seats = int(s.seats);
      const area = str(s.area);
      const bits = [
        seats !== null ? count(seats, "seat", "seats") : null,
        area ? `in ${area}` : null,
      ].filter((x): x is string => x !== null);
      return done(
        `Created table${t || (str(s.label) ? ` ${str(s.label)}` : "")}`,
        bits.join(" ") || null,
      );
    }
    case "table_renamed": {
      const c = ft(s.label);
      const from = c ? str(c.from) : null;
      const to = c ? str(c.to) : null;
      return done(from && to ? `Renamed table ${from} to ${to}` : `Renamed table${t}`);
    }
    case "table_moved": {
      const area = change(s.area);
      return done(`Moved table${t}`, area ? `Area ${area}` : null);
    }
    case "table_resized": {
      const shape = change(s.shape);
      return done(`Resized table${t}`, shape ? `Shape ${shape}` : null);
    }
    case "seats_changed": {
      const c = change(s.seats);
      return done(`Changed the seats of table${t}`, c);
    }
    case "table_archived":
      return done(`Archived table${t}`);
    case "table_deleted":
      return done(`Deleted table${t}`, null, true);
    case "table_code_replaced":
      return done(`Replaced the QR code of table${t}`);
    case "area_created": {
      const n = str(s.name);
      return done(n ? `Created area ${n}` : "Created an area");
    }
    case "area_renamed": {
      const c = ft(s.name);
      const from = c ? str(c.from) : null;
      const to = c ? str(c.to) : null;
      return done(from && to ? `Renamed area ${from} to ${to}` : "Renamed an area");
    }
    case "area_resized": {
      const n = str(s.name);
      return done(n ? `Resized area ${n}` : "Resized an area");
    }
    case "area_deleted": {
      const n = str(s.name);
      return done(n ? `Deleted area ${n}` : "Deleted an area", null, true);
    }
    case "element_added": {
      const kind = str(s.kind);
      const area = str(s.area);
      return done(`Added ${kind ? words(kind) : "a map element"}`, area ? `In ${area}` : null);
    }
    case "element_moved": {
      const kind = str(s.kind);
      return done(`Changed ${kind ? words(kind) : "a map element"}`);
    }
    case "element_removed": {
      const kind = str(s.kind);
      return done(`Removed ${kind ? words(kind) : "a map element"}`, null, true);
    }
    default:
      return done(sentence(row.action));
  }
}

/** The party size of a booking or queue row. */
const partyBit = (s: Summary) => {
  const p = int(s.party);
  return p !== null ? ` — party ${p}` : "";
};

function describeBooking(row: ActivityRow, s: Summary, ctx: DescribeContext): Described {
  switch (row.action) {
    case "created":
      return done(`Booking created${partyBit(s)}`);
    case "confirmed":
      return done(`Booking confirmed${partyBit(s)}`);
    case "declined":
      return done(withReason("Booking declined", s), null, true);
    case "table_assigned":
      return done(`Table assigned to a booking${row.table_label ? `: ${row.table_label}` : ""}`);
    case "changed": {
      const party = change({ from: s.from_party, to: s.to_party }, (x) =>
        int(x) === null ? null : String(int(x)),
      );
      const at = change({ from: s.from_starts_at, to: s.to_starts_at }, (x) =>
        time(x, ctx.timezone),
      );
      const bits = [party ? `party ${party}` : null, at ? `time ${at}` : null].filter(
        (x): x is string => x !== null,
      );
      return done("Booking changed", bits.length > 0 ? bits.join(", ") : null);
    }
    case "arrived":
      return done(`Booking arrived${partyBit(s)}`);
    case "no_show":
      return done(`Booking marked no-show${partyBit(s)}`, null, true);
    case "cancelled":
      return done(withReason("Booking cancelled", s), null, true);
    case "erased":
      // spec 007 AC 6: staff erased the guest's details; the event has no details
      return done("Guest details erased");
    default:
      return done(`Booking: ${words(row.action)}`);
  }
}

function describeQueue(row: ActivityRow, s: Summary): Described {
  switch (row.action) {
    case "joined":
      return done(`Joined the queue${partyBit(s)}`);
    case "called":
      return done(`Called to the door${partyBit(s)}`);
    case "seated":
      return done(`Seated from the queue${partyBit(s)}`);
    case "no_show":
      return done(`Queue guest marked no-show${partyBit(s)}`, null, true);
    case "left":
      return done("Left the queue", null, true);
    case "removed":
      return done(withReason("Removed from the queue", s), null, true);
    case "expired":
      return done("Queue entry expired", null, true);
    case "moved": {
      const d = str(s.direction);
      return done(d ? `Moved ${d} in the queue` : "Moved in the queue");
    }
    default:
      return done(`Queue: ${words(row.action)}`);
  }
}

/** "order_opened" -> "Order opened": the fallback for an action this version does not know. */
function sentence(action: string): string {
  const w = words(action);
  return w.charAt(0).toUpperCase() + w.slice(1);
}

export function describeActivity(row: ActivityRow, ctx: DescribeContext): Described {
  const s: Summary = isObj(row.summary) ? row.summary : {};
  if (row.source === "reservation") return describeBooking(row, s, ctx);
  if (row.source === "queue") return describeQueue(row, s);
  return describeActivityRow(row, s, ctx);
}
