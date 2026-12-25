import { HOURS_MAX_ROWS } from "@repo/shared";
import type { HoursRowInput } from "@repo/shared";

/**
 * The week editor's model of opening hours (spec 006 AC 7), pure: no framework imports.
 *
 * The database has no 24-hour row. "Open all day" (Q-V) is stored as TWO touching rows, 00:00-12:00 and 12:00-00:00,
 * and shown as one row. `editorFromRows` recognises a day as all-day when it has exactly two rows that cover the whole
 * day with no gap (00:00 to 24:00, touching); `rowsFromEditor` writes it back. Everything else is a list of periods.
 * "Closed" is a day with no periods and `allDay: false`.
 */

export type EditorPeriod = { opens_at: string; closes_at: string };
export type EditorDay = {
  /** 0 = Monday .. 6 = Sunday. */
  weekday: number;
  allDay: boolean;
  /** Empty when `allDay` or closed. "HH:MM", closing at or before opening means after midnight. */
  periods: EditorPeriod[];
};
/** Seven days, Monday first. */
export type EditorWeek = EditorDay[];

export type HoursRowLike = { weekday: number; opens_at: string; closes_at: string };

/** The two rows "Open all day" is stored as. */
export const ALL_DAY_ROWS: readonly EditorPeriod[] = [
  { opens_at: "00:00", closes_at: "12:00" },
  { opens_at: "12:00", closes_at: "00:00" },
];

const hhmm = (t: string) => t.slice(0, 5);

/** True for exactly two rows that touch and cover 00:00 to 24:00 of the day: [00:00, X) and [X, 00:00). */
export function isAllDay(rows: readonly { opens_at: string; closes_at: string }[]): boolean {
  if (rows.length !== 2) return false;
  const [a, b] = [...rows]
    .map((r) => ({ opens: hhmm(r.opens_at), closes: hhmm(r.closes_at) }))
    .sort((x, y) => x.opens.localeCompare(y.opens));
  return (
    a!.opens === "00:00" && a!.closes !== "00:00" && a!.closes === b!.opens && b!.closes === "00:00"
  );
}

/** The stored rows (any order, "HH:MM" or "HH:MM:SS") as seven editor days. */
export function editorFromRows(rows: readonly HoursRowLike[]): EditorWeek {
  return Array.from({ length: 7 }, (_, weekday) => {
    const day = rows
      .filter((r) => r.weekday === weekday)
      .map((r) => ({ opens_at: hhmm(r.opens_at), closes_at: hhmm(r.closes_at) }))
      .sort((a, b) => a.opens_at.localeCompare(b.opens_at));
    return isAllDay(day)
      ? { weekday, allDay: true, periods: [] }
      : { weekday, allDay: false, periods: day };
  });
}

/** The editor week as the rows `manage_replace_hours` takes (the schema checks the grid and the maximum). */
export function rowsFromEditor(week: readonly EditorDay[]): HoursRowInput[] {
  return week.flatMap((d) =>
    (d.allDay ? ALL_DAY_ROWS : d.periods).map((p) => ({
      weekday: d.weekday,
      opens_at: p.opens_at,
      closes_at: p.closes_at,
    })),
  );
}

/** Whether the week fits the row maximum of the definer (`HOURS_MAX_ROWS`); the editor stops adding at this point. */
export function weekFitsRowLimit(week: readonly EditorDay[]): boolean {
  return rowsFromEditor(week).length <= HOURS_MAX_ROWS;
}

/** Turns a day on as "Open all day" (its periods are dropped) or off again into one empty period 12:00-23:00. */
export function setAllDay(day: EditorDay, allDay: boolean): EditorDay {
  if (allDay) return { ...day, allDay: true, periods: [] };
  return {
    ...day,
    allDay: false,
    periods: day.allDay ? [{ opens_at: "12:00", closes_at: "23:00" }] : day.periods,
  };
}

/** The 15-minute grid the editor offers, "00:00" to "23:45". */
export const TIME_OPTIONS: readonly string[] = Array.from({ length: 96 }, (_, i) => {
  const h = String(Math.floor(i / 4)).padStart(2, "0");
  const m = String((i % 4) * 15).padStart(2, "0");
  return `${h}:${m}`;
});

/** Closing at or before opening (but not the same time) means the period ends after midnight. */
export function isOvernight(p: EditorPeriod): boolean {
  return p.closes_at <= p.opens_at && p.closes_at !== p.opens_at;
}

/** A period that cannot be saved: it opens and closes at the same time. */
export function hasEmptyPeriod(day: EditorDay): boolean {
  return !day.allDay && day.periods.some((p) => p.opens_at === p.closes_at);
}

const toMinutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const fromMinutes = (m: number) =>
  `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

/**
 * Adds a period to a day, starting where the last same-day period closes and lasting two hours (capped at 23:45).
 * A closed day gets 12:00-22:00. After an overnight period, or one closing at 23:45, it is 18:00-22:00 (the server
 * reports an overlap if that is wrong).
 */
export function addPeriod(day: EditorDay): EditorDay {
  const last = day.periods[day.periods.length - 1];
  let next: EditorPeriod = { opens_at: "12:00", closes_at: "22:00" };
  if (last) {
    const start = toMinutes(last.closes_at);
    next =
      last.closes_at > last.opens_at && start < 23 * 60 + 45
        ? { opens_at: last.closes_at, closes_at: fromMinutes(Math.min(start + 120, 23 * 60 + 45)) }
        : { opens_at: "18:00", closes_at: "22:00" };
  }
  return { ...day, allDay: false, periods: [...day.periods, next] };
}

export function removePeriod(day: EditorDay, index: number): EditorDay {
  return { ...day, periods: day.periods.filter((_, i) => i !== index) };
}

export function updatePeriod(
  day: EditorDay,
  index: number,
  patch: Partial<EditorPeriod>,
): EditorDay {
  return { ...day, periods: day.periods.map((p, i) => (i === index ? { ...p, ...patch } : p)) };
}
