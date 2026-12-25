import { STATS_RANGE_MAX_DAYS } from "@repo/shared";
import { addDays, daysInclusive } from "./days";

/**
 * Periods of the Week and Month tabs (spec 006 AC 31): "the last 7 and the last 30 service days", ending on an anchor
 * day (default today). Both fit the 31-day limit of `stats_range`. Pure: no framework imports.
 */

export const STATS_PERIODS = ["week", "month"] as const;
export type StatsPeriod = (typeof STATS_PERIODS)[number];

export const PERIOD_DAYS: Record<StatsPeriod, number> = { week: 7, month: 30 };

export function isStatsPeriod(value: unknown): value is StatsPeriod {
  return typeof value === "string" && (STATS_PERIODS as readonly string[]).includes(value);
}

/** `{ from, to }` of the period that ends on `anchor`, both inclusive. */
export function periodRange(period: StatsPeriod, anchor: string): { from: string; to: string } {
  return { from: addDays(anchor, -(PERIOD_DAYS[period] - 1)), to: anchor };
}

/** The same period shifted by `steps` whole periods (-1 = the one before), for previous / next links. */
export function shiftAnchor(period: StatsPeriod, anchor: string, steps: number): string {
  return addDays(anchor, steps * PERIOD_DAYS[period]);
}

export type DayFigures = {
  revenue_minor: number;
  tips_minor: number;
  bills: number;
  covers: number;
  avg_bill_minor: number;
  avg_per_cover_minor: number;
};

export const EMPTY_FIGURES: DayFigures = {
  revenue_minor: 0,
  tips_minor: 0,
  bills: 0,
  covers: 0,
  avg_bill_minor: 0,
  avg_per_cover_minor: 0,
};

/**
 * Every day of `[from, to]`, ascending, with the figures the database returned for it or zeros. The database only
 * lists days with a closed bill. `days` of ONE currency: blocks are filled one by one and never added together.
 * A day outside the range is dropped. An inverted or over-long range answers `[]` (the loaders validate first).
 */
export function fillDays<T extends DayFigures & { day: string }>(
  from: string,
  to: string,
  days: readonly T[],
): ({ day: string } & DayFigures)[] {
  const n = daysInclusive(from, to);
  if (n < 1 || n > STATS_RANGE_MAX_DAYS) return [];
  const byDay = new Map(days.map((d) => [d.day, d]));
  return Array.from({ length: n }, (_, i) => {
    const day = addDays(from, i);
    const found = byDay.get(day);
    return found ?? { day, ...EMPTY_FIGURES };
  });
}

export type HourBucket = {
  hour: number;
  revenue_minor: number;
  tips_minor: number;
  bills: number;
  /** The hour of the wall clock right now, on today's block: shown by text ("in progress"), never by colour alone. */
  inProgress: boolean;
};

/** Hours before this belong to the end of the service day (after midnight), so they sort after 23. */
const SERVICE_DAY_STARTS_AT = 6;
const serviceOrder = (hour: number) => (hour < SERVICE_DAY_STARTS_AT ? hour + 24 : hour);

/**
 * The hour chart of a day, in service order (06..23, then 00..05 after midnight): every hour from the first to the
 * last hour that has a bill (or is in progress), empty hours as zeros, so the bars have no gaps. No data and no
 * current hour: empty. `nowHour` is null unless the day is today. `hour` stays the wall-clock hour (0..23).
 */
export function hourBuckets(
  hours: readonly { hour: number; revenue_minor: number; tips_minor: number; bills: number }[],
  nowHour: number | null,
): HourBucket[] {
  const marks = hours.map((h) => serviceOrder(h.hour));
  if (nowHour !== null) marks.push(serviceOrder(nowHour));
  if (marks.length === 0) return [];
  const first = Math.min(...marks);
  const last = Math.max(...marks);
  const byHour = new Map(hours.map((h) => [h.hour, h]));
  return Array.from({ length: last - first + 1 }, (_, i) => {
    const hour = (first + i) % 24;
    const h = byHour.get(hour);
    return {
      hour,
      revenue_minor: h?.revenue_minor ?? 0,
      tips_minor: h?.tips_minor ?? 0,
      bills: h?.bills ?? 0,
      inProgress: hour === nowHour,
    };
  });
}
