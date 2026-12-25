import { timeToMinutes } from "@repo/shared";
import type { OpeningHours } from "@repo/shared";
import { periodEnd } from "./hours/periods";

/**
 * Open/closed status from weekly opening hours. Pure: no Next.js imports.
 *
 * Hours are wall-clock times in the tenant's time zone, weekday 0 = Monday. A
 * period with `closes_at <= opens_at` ends after midnight. The week is laid out
 * as minutes of wall-clock time, so a period means "from 22:00 to 02:00 local"
 * even on a DST night. Only the final boundary is converted to a real instant.
 * Known limitation: during the repeated hour of a fall-back night wall-clock
 * minutes are ambiguous, so a period that closes inside that hour may report
 * a stale status until the hour ends.
 */

export type HoursPeriod = Pick<OpeningHours, "weekday" | "opens_at" | "closes_at">;

export type OpeningStatus = {
  open: boolean;
  /** Closing time if open, next opening if closed. Null: no hours, or never closes. */
  changesAt: Date | null;
  /** Weekday (0 = Monday) of `now` in the tenant time zone. */
  today: number;
};

const DAY = 1440;
const WEEK = 7 * DAY;

const formatters = new Map<string, Intl.DateTimeFormat>();
function formatterFor(timezone: string): Intl.DateTimeFormat {
  let f = formatters.get(timezone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone: timezone,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
    });
    formatters.set(timezone, f);
  }
  return f;
}

type LocalParts = { year: number; month: number; day: number; minutes: number; wallMs: number };

/** Wall-clock parts of an instant in `timezone`. `wallMs` is the wall time read as if it were UTC. */
function localParts(instant: number, timezone: string): LocalParts {
  const p: Record<string, number> = {};
  for (const part of formatterFor(timezone).formatToParts(new Date(instant))) {
    if (part.type !== "literal") p[part.type] = Number(part.value);
  }
  const year = p.year!;
  const month = p.month!;
  const day = p.day!;
  const hour = p.hour!;
  const minute = p.minute!;
  const second = p.second!;
  return {
    year,
    month,
    day,
    minutes: hour * 60 + minute,
    wallMs: Date.UTC(year, month - 1, day, hour, minute, second),
  };
}

/** UTC offset (ms) of `timezone` at `instant`. */
function offsetAt(instant: number, timezone: string): number {
  return localParts(instant, timezone).wallMs - Math.floor(instant / 1000) * 1000;
}

/**
 * Real instant for a wall-clock time. `minutes` may exceed a day (it rolls into
 * following days). A time skipped by spring-forward lands one hour later; an
 * ambiguous time on fall-back resolves to the second occurrence.
 */
function zonedToInstant(
  year: number,
  month: number,
  day: number,
  minutes: number,
  timezone: string,
): number {
  const wall = Date.UTC(year, month - 1, day, 0, minutes);
  const first = wall - offsetAt(wall, timezone);
  return wall - offsetAt(first, timezone);
}

type Interval = [start: number, end: number];

/** Opening periods as minute-of-week intervals, repeated for the previous, this and next week, merged. */
function buildIntervals(hours: readonly HoursPeriod[]): Interval[] {
  const raw: Interval[] = [];
  for (const h of hours) {
    const opens = timeToMinutes(h.opens_at);
    const closes = timeToMinutes(h.closes_at);
    const length = closes > opens ? closes - opens : closes + DAY - opens;
    const start = h.weekday * DAY + opens;
    for (const shift of [-WEEK, 0, WEEK]) raw.push([start + shift, start + length + shift]);
  }
  raw.sort((a, b) => a[0] - b[0]);
  const merged: Interval[] = [];
  for (const [start, end] of raw) {
    const last = merged[merged.length - 1];
    if (last && start <= last[1]) last[1] = Math.max(last[1], end);
    else merged.push([start, end]);
  }
  return merged;
}

/**
 * Whether the venue is open at `now`, and when that next changes (searching up
 * to 7 days ahead). Touching periods (Mon 12:00-00:00 then Tue 00:00-02:00) count
 * as one stretch. `changesAt` is null with no hours, or when open around the clock.
 */
export function getOpeningStatus(
  hours: readonly HoursPeriod[],
  timezone: string,
  now: Date,
): OpeningStatus {
  const local = localParts(now.getTime(), timezone);
  const today = (new Date(Date.UTC(local.year, local.month - 1, local.day)).getUTCDay() + 6) % 7;
  const nowWeek = today * DAY + local.minutes;

  const intervals = buildIntervals(hours);
  const toInstant = (weekMinute: number) =>
    new Date(
      zonedToInstant(
        local.year,
        local.month,
        local.day,
        local.minutes + (weekMinute - nowWeek),
        timezone,
      ),
    );

  const current = intervals.find(([start, end]) => start <= nowWeek && nowWeek < end);
  if (current) {
    // the closing instant is the one the database computes (private.hours_period_end), so the two always agree
    return { open: true, changesAt: periodEnd(hours, timezone, now), today };
  }
  const next = intervals.find(([start]) => start > nowWeek && start - nowWeek <= WEEK);
  return { open: false, changesAt: next ? toInstant(next[0]) : null, today };
}

export type DayHours = { weekday: number; periods: { opensAt: string; closesAt: string }[] };

const hhmm = (t: string) => t.slice(0, 5);

/** Seven entries (Monday first), each with its periods by opening time. Closed days have none. */
export function groupHoursByWeekday(hours: readonly HoursPeriod[]): DayHours[] {
  return Array.from({ length: 7 }, (_, weekday) => ({
    weekday,
    periods: hours
      .filter((h) => h.weekday === weekday)
      .map((h) => ({ opensAt: hhmm(h.opens_at), closesAt: hhmm(h.closes_at) }))
      .sort((a, b) => a.opensAt.localeCompare(b.opensAt)),
  }));
}
