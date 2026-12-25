/**
 * Table choice, overlap and abuse limits for reservations. Pure, no framework imports.
 */

/** Statuses that hold a table (spec 004 AC 2 and the exclusion constraint of AC 3a). */
export const BLOCKING_STATUSES = ["booked", "seated"] as const;

/** Statuses that count towards the per-phone / per-email limit (spec 004 AC 8). */
export const ACTIVE_STATUSES = ["requested", "booked", "seated"] as const;

export const MAX_FUTURE_BOOKINGS_PER_CONTACT = 2;

export type ReservationStatus =
  "requested" | "booked" | "seated" | "cancelled" | "declined" | "no_show";

export type TableInfo = { id: string; capacity: number; active: boolean };

export type BookingInfo = {
  /** Optional; lets a caller exclude the booking being moved (see `excludeId`). */
  id?: string;
  table_id: string | null;
  starts_at: string;
  ends_at: string;
  status: ReservationStatus;
};

export type TimeRange = { starts_at: string; ends_at: string };

/** Half-open ranges [start, end) overlap, as `tstzrange(starts_at, ends_at) &&` does. */
export function rangesOverlap(aStart: number, aEnd: number, bStart: number, bEnd: number): boolean {
  return aStart < bEnd && bStart < aEnd;
}

export function isBlocking(status: ReservationStatus): boolean {
  return (BLOCKING_STATUSES as readonly string[]).includes(status);
}

/** True when a `booked` or `seated` booking on `tableId` overlaps the range. */
export function tableHasOverlap(
  tableId: string,
  bookings: readonly BookingInfo[],
  range: TimeRange,
  excludeId?: string,
): boolean {
  const start = Date.parse(range.starts_at);
  const end = Date.parse(range.ends_at);
  return bookings.some(
    (b) =>
      b.table_id === tableId &&
      isBlocking(b.status) &&
      (excludeId === undefined || b.id !== excludeId) &&
      rangesOverlap(start, end, Date.parse(b.starts_at), Date.parse(b.ends_at)),
  );
}

/** Capacity of the largest active table; 0 when there is none. */
export function biggestActiveTable(tables: readonly TableInfo[]): number {
  return tables.reduce((max, t) => (t.active && t.capacity > max ? t.capacity : max), 0);
}

/**
 * The table a new booking gets: the active table with the smallest capacity that is >= `party` and
 * has no overlapping `booked`/`seated` booking in `range`. Ties on capacity go to the lowest `id`
 * (plain string comparison; equals Postgres uuid order only for lowercase canonical uuids, so SQL should order by the uuid column), so the choice is deterministic and the SQL side can `order by
 * capacity, id`. Returns null when none fits (the time is "Full"). Tables are never combined.
 * `excludeId` ignores one booking, for changing the time, party or table of an existing booking.
 */
export function pickTable(
  party: number,
  tables: readonly TableInfo[],
  bookings: readonly BookingInfo[],
  range: TimeRange,
  excludeId?: string,
): TableInfo | null {
  const fitting = tables
    .filter((t) => t.active && t.capacity >= party)
    .sort((a, b) => a.capacity - b.capacity || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return fitting.find((t) => !tableHasOverlap(t.id, bookings, range, excludeId)) ?? null;
}

export type ContactBooking = {
  phone: string;
  email: string | null;
  starts_at: string;
  status: ReservationStatus;
};

export type AbuseLimitResult = { ok: true } | { ok: false; by: "phone" | "email" };

/**
 * One phone or one email may hold at most `limit` future active bookings per restaurant (spec 004
 * AC 8). "Future" is `starts_at > now`; active is requested, booked or seated. Emails compare
 * case-insensitively and trimmed; phones are compared as given, so pass E.164. `existing` must be
 * this tenant's bookings only.
 */
export function checkAbuseLimit(
  contact: { phone: string; email?: string | null },
  existing: readonly ContactBooking[],
  now: Date | string,
  limit: number = MAX_FUTURE_BOOKINGS_PER_CONTACT,
): AbuseLimitResult {
  const nowMs = typeof now === "string" ? Date.parse(now) : now.getTime();
  const future = existing.filter(
    (b) =>
      (ACTIVE_STATUSES as readonly string[]).includes(b.status) && Date.parse(b.starts_at) > nowMs,
  );
  if (future.filter((b) => b.phone === contact.phone).length >= limit) {
    return { ok: false, by: "phone" };
  }
  const email = contact.email?.trim().toLowerCase();
  if (email && future.filter((b) => b.email?.trim().toLowerCase() === email).length >= limit) {
    return { ok: false, by: "email" };
  }
  return { ok: true };
}
