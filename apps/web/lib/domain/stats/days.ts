import {
  dayNumber,
  localDateOf,
  parseLocalDate,
  parseTime,
  wallClock,
  weekdayOf,
  type LocalDate,
} from "../reservations/local-time";

/**
 * Calendar-day helpers of the /manage stats (spec 006 AC 30-31, plan U15). Pure: no framework imports. A day is
 * "YYYY-MM-DD" in the restaurant's time zone; arithmetic is on the calendar, never on instants, so DST never
 * shifts a day.
 */

export type HoursRow = { weekday: number; opens_at: string; closes_at: string };

/** The "YYYY-MM-DD" of a calendar date. */
export function dayString(d: LocalDate): string {
  const p = (n: number, w: number) => String(n).padStart(w, "0");
  return `${p(d.year, 4)}-${p(d.month, 2)}-${p(d.day, 2)}`;
}

/** `day` moved by `n` days (negative = earlier). */
export function addDays(day: string, n: number): string {
  const d = new Date((dayNumber(parseLocalDate(day)) + n) * 86_400_000);
  return dayString({ year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() });
}

/** Days from `from` to `to`, inclusive (1 when equal). */
export function daysInclusive(from: string, to: string): number {
  return dayNumber(parseLocalDate(to)) - dayNumber(parseLocalDate(from)) + 1;
}

/**
 * The service day of a wall-clock time: the TypeScript twin of `private.service_day_local`. The time falls in a single
 * opening-hours ROW (the row's own day, also after midnight, `closes_at <= opens_at` ends the next day) and counts on
 * that row's day; the latest such day wins. Outside every row it is the calendar day. Rows are the CURRENT hours.
 */
export function serviceDayLocal(
  rows: readonly HoursRow[],
  local: { day: string; minutes: number },
): string {
  const MIN_PER_DAY = 1440;
  const candidates = [local.day, addDays(local.day, -1)];
  let best: string | null = null;
  for (const [i, c] of candidates.entries()) {
    const wd = weekdayOf(parseLocalDate(c));
    // minutes of `local` counted from the start of day `c`
    const p = local.minutes + (i === 1 ? MIN_PER_DAY : 0);
    for (const r of rows) {
      if (r.weekday !== wd) continue;
      const opens = parseTime(r.opens_at);
      const closes = parseTime(r.closes_at);
      const end = closes <= opens ? MIN_PER_DAY + closes : closes;
      if (opens <= p && p < end && (best === null || c > best)) best = c;
    }
  }
  return best ?? local.day;
}

/** The service day of an instant in `timeZone` ("today" of the dashboard). */
export function serviceDayOf(
  rows: readonly HoursRow[],
  instant: number | Date,
  timeZone: string,
): string {
  const ms = typeof instant === "number" ? instant : instant.getTime();
  const w = wallClock(ms, timeZone);
  return serviceDayLocal(rows, {
    day: dayString(localDateOf(ms, timeZone)),
    minutes: w.hour * 60 + w.minute,
  });
}

/** The local wall-clock hour (0..23) of an instant, for the "in progress" hour. */
export function localHourOf(instant: number | Date, timeZone: string): number {
  return wallClock(typeof instant === "number" ? instant : instant.getTime(), timeZone).hour;
}
