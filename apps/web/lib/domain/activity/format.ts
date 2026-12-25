import type { ActivityRow } from "@repo/shared";

/** Dates of the log, always in the restaurant's time zone (never the server's or the browser's). Pure. */

const clockFormats = new Map<string, Intl.DateTimeFormat>();
const dayFormats = new Map<string, Intl.DateTimeFormat>();
const keyFormats = new Map<string, Intl.DateTimeFormat>();

function cached(
  cache: Map<string, Intl.DateTimeFormat>,
  tz: string,
  options: Intl.DateTimeFormatOptions,
) {
  let f = cache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-GB", { timeZone: tz, ...options });
    cache.set(tz, f);
  }
  return f;
}

/** "21:32" */
export const clockText = (iso: string, tz: string): string =>
  cached(clockFormats, tz, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(
    new Date(iso),
  );

/** "Thu 24 Dec 2026" */
export const dayText = (iso: string, tz: string): string =>
  cached(dayFormats, tz, { weekday: "short", day: "numeric", month: "short", year: "numeric" })
    .format(new Date(iso))
    .replace(",", "");

/** "24 Dec, 21:32": a moment with its day, for the header of an order. */
export const momentText = (iso: string, tz: string): string =>
  `${new Intl.DateTimeFormat("en-GB", { timeZone: tz, day: "numeric", month: "short" }).format(new Date(iso))}, ${clockText(iso, tz)}`;

/** `YYYY-MM-DD` of the local day: the group key. */
const dayKey = (iso: string, tz: string): string =>
  cached(keyFormats, tz, { year: "numeric", month: "2-digit", day: "2-digit" })
    .format(new Date(iso))
    .split("/")
    .reverse()
    .join("-");

export type DayGroup = { key: string; label: string; rows: ActivityRow[] };

/** Consecutive rows of the same local day, in the order given (newest first for the feed, oldest first for a timeline). */
export function groupByDay(rows: readonly ActivityRow[], tz: string): DayGroup[] {
  const groups: DayGroup[] = [];
  for (const row of rows) {
    const key = dayKey(row.occurred_at, tz);
    const last = groups[groups.length - 1];
    if (last?.key === key) last.rows.push(row);
    else groups.push({ key, label: dayText(row.occurred_at, tz), rows: [row] });
  }
  return groups;
}
