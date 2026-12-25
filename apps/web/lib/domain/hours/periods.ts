import { instantsAtLocal, parseTime, wallClock, type LocalDate } from "../reservations/local-time";

/**
 * The end of the OPEN PERIOD that contains an instant (spec 006 AC 7, plan U7). Pure: no framework imports.
 * The TypeScript twin of `private.hours_period_end` in SQL; both answer `HOURS_PERIOD_CASES` of `@repo/shared`.
 *
 * - Rows are half-open `[opens_at, closes_at)` in the restaurant's wall clock, `weekday` 0 = Monday.
 *   `closes_at <= opens_at` ends after midnight; a row closing at 00:00 closes at 24:00 of its own day.
 * - Rows that touch (one closes exactly when the next opens, also across midnight and from Sunday to Monday)
 *   are ONE period.
 * - The search stops after 7 days: a period that long covers the whole week and has no end (`null`).
 * - Time arithmetic is done on wall-clock values and only the final end is turned into an instant, so a period is
 *   "until 02:00 local" on a DST night too. A closing time inside the spring gap closes one hour earlier; one in the
 *   repeated autumn hour is its first occurrence, unless `at` is already past that, then its second.
 */

export type PeriodRow = { weekday: number; opens_at: string; closes_at: string };

const MIN = 60_000;
const DAY = 86_400_000;

type Parsed = { weekday: number; opens: number; closes: number };

const weekdayOfDay = (dayMs: number) => (new Date(dayMs).getUTCDay() + 6) % 7;

/** The wall-clock end (ms, wall time read as UTC) of the period containing wall time `p`; `p` when closed; null = no end. */
function periodEndWall(rows: readonly Parsed[], p: number): number | null {
  const pDay = Math.floor(p / DAY) * DAY;
  const closeOf = (r: Parsed, day: number) =>
    r.closes <= r.opens ? day + DAY + r.closes * MIN : day + r.closes * MIN;

  let end = -Infinity;
  for (const day of [pDay, pDay - DAY]) {
    const wd = weekdayOfDay(day);
    for (const r of rows) {
      if (r.weekday !== wd) continue;
      const open = day + r.opens * MIN;
      const close = closeOf(r, day);
      if (open <= p && p < close) end = Math.max(end, close);
    }
  }
  if (end === -Infinity) return p;

  const limit = p + 7 * DAY;
  for (;;) {
    if (end >= limit) return null;
    const day = Math.floor(end / DAY) * DAY;
    const tod = (end - day) / MIN;
    const wd = weekdayOfDay(day);
    let next = -Infinity;
    for (const r of rows) {
      if (r.weekday === wd && r.opens === tod) next = Math.max(next, closeOf(r, day));
    }
    if (next === -Infinity) return end;
    end = next;
  }
}

/**
 * `null` when the rows cover the whole week, `at` itself when the restaurant is closed at `at`, else the instant the
 * period ends. `at` is a Date, an ISO string or epoch ms.
 */
export function periodEnd(
  rows: readonly PeriodRow[],
  timezone: string,
  at: Date | string | number,
): Date | null {
  const atMs = at instanceof Date ? at.getTime() : typeof at === "string" ? Date.parse(at) : at;
  if (Number.isNaN(atMs)) throw new RangeError("Invalid instant");
  const parsed = rows.map((r) => ({
    weekday: r.weekday,
    opens: parseTime(r.opens_at),
    closes: parseTime(r.closes_at),
  }));

  const w = wallClock(atMs, timezone);
  const wall = Date.UTC(w.year, w.month - 1, w.day, w.hour, w.minute, w.second);
  const endWall = periodEndWall(parsed, wall);
  if (endWall === null) return null;
  if (endWall === wall) return new Date(atMs);

  const day = Math.floor(endWall / DAY) * DAY;
  const d = new Date(day);
  const date: LocalDate = {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate(),
  };
  const minutes = (endWall - day) / MIN;
  const found = instantsAtLocal(date, minutes, timezone);
  // a time that does not exist (spring gap): the reading with the earlier offset, one hour earlier
  if (found.length === 0) return new Date(instantsAtLocal(date, minutes - 60, timezone)[0]!);
  let end = found[0]!;
  // `at` is in the repeated hour and its first occurrence is behind it: the later one is the end
  if (end <= atMs && found.length > 1) end = found[found.length - 1]!;
  return new Date(end);
}
