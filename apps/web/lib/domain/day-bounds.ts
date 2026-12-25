/**
 * The instants that bound a calendar day in a time zone, for "closed today" (spec 003 AC 26: the
 * tenant's timezone, not the server's or the browser's). Pure: no framework imports.
 */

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

/** Wall-clock parts of an instant in `timeZone`. */
function wallClock(instant: number, timeZone: string) {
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

/** Offset of the zone from UTC at an instant, in ms (Bucharest: +2 h in winter, +3 h in summer). */
function offsetAt(instant: number, timeZone: string): number {
  const w = wallClock(instant, timeZone);
  const asUtc = Date.UTC(w.year, w.month - 1, w.day, w.hour, w.minute, w.second);
  return asUtc - Math.floor(instant / 1000) * 1000;
}

/**
 * The instant at which the wall clock of `timeZone` first reads 00:00 on that calendar day. Known
 * limitation: a zone whose DST change happens exactly at local midnight (Havana, Beirut) may be an
 * hour off; Europe/Bucharest and the zones a tenant can pick in practice change at 02:00-04:00.
 */
function startOfDay(year: number, month: number, day: number, timeZone: string): number {
  const guess = Date.UTC(year, month - 1, day);
  const first = guess - offsetAt(guess, timeZone);
  // The offset can differ at the start of the day itself (a DST change that day): use that one.
  return guess - offsetAt(first, timeZone);
}

/**
 * [from, to) of the calendar day that contains `now` in `timeZone`, as ISO strings. The day is 23, 24
 * or 25 hours long on a daylight-saving change.
 */
export function dayBounds(now: Date | number, timeZone: string): { from: string; to: string } {
  const instant = typeof now === "number" ? now : now.getTime();
  const w = wallClock(instant, timeZone);
  const next = new Date(Date.UTC(w.year, w.month - 1, w.day + 1));
  return {
    from: new Date(startOfDay(w.year, w.month, w.day, timeZone)).toISOString(),
    to: new Date(
      startOfDay(next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate(), timeZone),
    ).toISOString(),
  };
}

/** `YYYY-MM-DD` of a real calendar date, as numbers, or null. */
function parseYmd(ymd: string): { year: number; month: number; day: number } | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd);
  if (!m) return null;
  const [year, month, day] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const d = new Date(Date.UTC(year, month - 1, day));
  return d.getUTCFullYear() === year && d.getUTCMonth() === month - 1 && d.getUTCDate() === day
    ? { year, month, day }
    : null;
}

/**
 * The instant (ISO string) at which the calendar day `ymd` (`YYYY-MM-DD`) starts in `timeZone`, or null when `ymd` is
 * not a real date. `offsetDays` moves the day first (1 gives the start of the next day: the exclusive end of `ymd`).
 */
export function localDayStart(ymd: string, timeZone: string, offsetDays = 0): string | null {
  const p = parseYmd(ymd);
  if (!p) return null;
  const d = new Date(Date.UTC(p.year, p.month - 1, p.day + offsetDays));
  return new Date(
    startOfDay(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), timeZone),
  ).toISOString();
}

/** `YYYY-MM-DD` of the calendar day that contains `now` in `timeZone`, moved by `offsetDays`. */
export function localDayOf(now: Date | number, timeZone: string, offsetDays = 0): string {
  const w = wallClock(typeof now === "number" ? now : now.getTime(), timeZone);
  const d = new Date(Date.UTC(w.year, w.month - 1, w.day + offsetDays));
  return d.toISOString().slice(0, 10);
}
