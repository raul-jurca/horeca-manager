/**
 * Time-zone helpers for reservations. Pure, built on Intl only (no dependency).
 *
 * Local wall-clock times are expressed as (calendar date, minutes since local midnight). Minutes
 * may exceed 1439: the overflow rolls into the next calendar day (overnight opening hours).
 */

export type LocalDate = { year: number; month: number; day: number };

const formatters = new Map<string, Intl.DateTimeFormat>();
function formatterFor(timeZone: string): Intl.DateTimeFormat {
  let f = formatters.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
    });
    formatters.set(timeZone, f);
  }
  return f;
}

/** Wall-clock parts of an instant (ms since epoch) in `timeZone`. */
export function wallClock(instant: number, timeZone: string) {
  const parts: Record<string, number> = {};
  for (const p of formatterFor(timeZone).formatToParts(new Date(instant))) {
    if (p.type !== "literal") parts[p.type] = Number(p.value);
  }
  return {
    year: parts.year ?? 1970,
    month: parts.month ?? 1,
    day: parts.day ?? 1,
    hour: parts.hour ?? 0,
    minute: parts.minute ?? 0,
    second: parts.second ?? 0,
  };
}

/** Offset of the zone from UTC at an instant, in ms. */
export function offsetAt(instant: number, timeZone: string): number {
  const w = wallClock(instant, timeZone);
  const asUtc = Date.UTC(w.year, w.month - 1, w.day, w.hour, w.minute, w.second);
  return asUtc - Math.floor(instant / 1000) * 1000;
}

/** Parses "YYYY-MM-DD" (a real calendar date); throws RangeError otherwise. */
export function parseLocalDate(value: string): LocalDate {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (m) {
    const [year, month, day] = [Number(m[1]), Number(m[2]), Number(m[3])];
    const d = new Date(Date.UTC(year, month - 1, day));
    if (d.getUTCFullYear() === year && d.getUTCMonth() === month - 1 && d.getUTCDate() === day) {
      return { year, month, day };
    }
  }
  throw new RangeError(`Invalid local date: ${value}`);
}

/** Whole days since 1970-01-01 of a calendar date (time zone free). */
export function dayNumber(d: LocalDate): number {
  return Math.round(Date.UTC(d.year, d.month - 1, d.day) / 86_400_000);
}

/** 0 = Monday .. 6 = Sunday, as in `opening_hours.weekday`. */
export function weekdayOf(d: LocalDate): number {
  return (new Date(Date.UTC(d.year, d.month - 1, d.day)).getUTCDay() + 6) % 7;
}

/** The local calendar date of an instant. */
export function localDateOf(instant: number, timeZone: string): LocalDate {
  const w = wallClock(instant, timeZone);
  return { year: w.year, month: w.month, day: w.day };
}

/**
 * Every instant whose wall clock in `timeZone` reads (date, minutes), earliest first. Empty when
 * the local time does not exist (spring change), two entries when it happens twice (autumn).
 */
export function instantsAtLocal(date: LocalDate, minutes: number, timeZone: string): number[] {
  const guess = Date.UTC(date.year, date.month - 1, date.day, 0, minutes);
  const target = new Date(guess);
  const day = 86_400_000;
  const offsets = new Set([
    offsetAt(guess - day, timeZone),
    offsetAt(guess, timeZone),
    offsetAt(guess + day, timeZone),
  ]);
  const found: number[] = [];
  for (const offset of offsets) {
    const t = guess - offset;
    const w = wallClock(t, timeZone);
    if (
      w.year === target.getUTCFullYear() &&
      w.month === target.getUTCMonth() + 1 &&
      w.day === target.getUTCDate() &&
      w.hour === target.getUTCHours() &&
      w.minute === target.getUTCMinutes()
    ) {
      found.push(t);
    }
  }
  return found.sort((a, b) => a - b);
}

/** "HH:MM" of minutes since midnight (wraps past 24 h). */
export function timeLabel(minutes: number): string {
  const m = ((minutes % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

/** Minutes since midnight of "HH:MM" or "HH:MM:SS". */
export function parseTime(value: string): number {
  const m = /^([01]\d|2[0-3]):([0-5]\d)(?::[0-5]\d(?:\.\d+)?)?$/.exec(value);
  if (!m) throw new RangeError(`Invalid time: ${value}`);
  return Number(m[1]) * 60 + Number(m[2]);
}
