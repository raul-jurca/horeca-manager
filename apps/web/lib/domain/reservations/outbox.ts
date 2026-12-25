/**
 * Pure rules around the outbox (spec 004 AC 9, AC 10, AC 11). No framework imports.
 */

/** A row still queued or sending after this long is shown as failed (a `deliver` that died after its claim). */
export const STALE_OUTBOX_MS = 5 * 60 * 1000;

export type OutboxStatus = "queued" | "sending" | "held" | "sent" | "failed";

/** The status the Messages list shows: queued/sending older than 5 minutes count as failed. */
export function displayOutboxStatus(
  row: { status: OutboxStatus; created_at: string; updated_at?: string },
  now: number,
): OutboxStatus {
  if (row.status !== "queued" && row.status !== "sending") return row.status;
  const since = Date.parse(
    row.status === "sending" && row.updated_at ? row.updated_at : row.created_at,
  );
  return Number.isFinite(since) && now - since > STALE_OUTBOX_MS ? "failed" : row.status;
}

/** "Messages" lists every unsent row, oldest first. */
export function isUnsent(status: OutboxStatus): boolean {
  return status !== "sent";
}

export type BadgeBooking = { table_id: string | null; starts_at: string; ends_at: string };

/**
 * Tables with a "Reserved hh:mm" badge: a booked booking on the table that starts within the next
 * `durationMinutes` (or started and still holds the table, a late guest). The earliest start wins.
 * Returns table id -> start instant (ISO).
 */
export function reservedBadges(
  bookings: readonly BadgeBooking[],
  now: number,
  durationMinutes: number,
): Map<string, string> {
  const horizon = now + durationMinutes * 60_000;
  const out = new Map<string, number>();
  for (const b of bookings) {
    if (!b.table_id) continue;
    const start = Date.parse(b.starts_at);
    const end = Date.parse(b.ends_at);
    if (!(start <= horizon && end > now)) continue;
    const prev = out.get(b.table_id);
    if (prev === undefined || start < prev) out.set(b.table_id, start);
  }
  return new Map([...out].map(([id, t]) => [id, new Date(t).toISOString()]));
}
