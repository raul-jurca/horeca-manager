import { NO_SHOW_GRACE_MINUTES, type ReservationStatus } from "@repo/shared";
import { localDayString } from "./day";
import { parseLocalDate } from "./local-time";

/** What staff can do with a booking, by status. The database re-checks every transition. */
export type StaffAction =
  "confirm" | "decline" | "arrived" | "no_show" | "change_table" | "change_time" | "cancel";

const ACTIONS_BY_STATUS: Record<ReservationStatus, readonly StaffAction[]> = {
  requested: ["confirm", "decline", "change_time", "cancel"],
  booked: ["arrived", "no_show", "change_table", "change_time", "cancel"],
  seated: [],
  cancelled: [],
  declined: [],
  no_show: [],
};

export function staffActionsFor(status: ReservationStatus): readonly StaffAction[] {
  return ACTIONS_BY_STATUS[status];
}

/**
 * "Erase guest details" is offered for a booking that has ended or is cancelled, declined or no-show, and not yet
 * erased (spec 007 AC 6). The database decides again (RS012). A booking ends at `ends_at`.
 */
export function canEraseGuest(
  row: { status: ReservationStatus; ends_at: string; erased_at: string | null },
  nowMs: number,
): boolean {
  if (row.erased_at) return false;
  if (row.status === "cancelled" || row.status === "declined" || row.status === "no_show") {
    return true;
  }
  return new Date(row.ends_at).getTime() <= nowMs;
}

/** Statuses that still hold the guests' attention (the others are history, shown muted). */
export function isActiveStatus(status: ReservationStatus): boolean {
  return status === "requested" || status === "booked" || status === "seated";
}

/** The instant (ms) from which a no-show may be recorded. */
export function noShowOpensAt(startsAt: string): number {
  return new Date(startsAt).getTime() + NO_SHOW_GRACE_MINUTES * 60_000;
}

export function noShowAllowed(startsAt: string, nowMs: number): boolean {
  return nowMs >= noShowOpensAt(startsAt);
}

/** `YYYY-MM-DD` plus `n` calendar days. */
export function addDays(day: string, n: number): string {
  const d = parseLocalDate(day);
  const next = new Date(Date.UTC(d.year, d.month - 1, d.day + n));
  return next.toISOString().slice(0, 10);
}

/** The days staff may look at: today (in the tenant's zone) through the booking horizon. */
export function dayWindow(
  nowMs: number,
  timeZone: string,
  horizonDays: number,
): { min: string; max: string } {
  const min = localDayString(nowMs, timeZone);
  return { min, max: addDays(min, horizonDays) };
}

/** "Fri, 18 Dec" for a calendar day (no time zone involved: the day is already local). */
export function formatDayLabel(day: string): string {
  const d = parseLocalDate(day);
  return new Intl.DateTimeFormat("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(d.year, d.month - 1, d.day)));
}

/** "HH:MM" of an instant on the tenant's wall clock. */
export function formatClock(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone,
  }).format(new Date(iso));
}

/** Bookings and guests of a day, history (cancelled, declined, no-show) not counted. */
export function dayTotals(rows: readonly { status: ReservationStatus; party: number }[]): {
  bookings: number;
  guests: number;
} {
  const active = rows.filter((r) => isActiveStatus(r.status));
  return { bookings: active.length, guests: active.reduce((n, r) => n + r.party, 0) };
}

/** Table id -> "HH:MM" for the map's "Reserved 20:30" badge. The earliest start wins for a table. */
export function reservedTimes(
  badges: readonly { tableId: string; startsAt: string }[],
  timeZone: string,
): Record<string, string> {
  const earliest = new Map<string, string>();
  for (const b of badges) {
    const known = earliest.get(b.tableId);
    if (known === undefined || b.startsAt < known) earliest.set(b.tableId, b.startsAt);
  }
  return Object.fromEntries(
    [...earliest].map(([id, startsAt]) => [id, formatClock(startsAt, timeZone)]),
  );
}

/** "Fri 25 Dec, 20:30" for an instant on the tenant's wall clock. */
export function formatWhen(iso: string, timeZone: string): string {
  return `${formatDayLabel(localDayString(new Date(iso).getTime(), timeZone))}, ${formatClock(iso, timeZone)}`;
}
