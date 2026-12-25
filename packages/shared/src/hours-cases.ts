/**
 * The case table of spec 006 AC 7 (plan 006, U7): the end of the OPEN PERIOD that contains an instant.
 *
 * Rows are half-open `[opens_at, closes_at)`; `closes_at <= opens_at` means the row ends after midnight, and a row ending
 * at 00:00 closes at 24:00 of its own day. Rows that touch (one closes exactly when the next opens, also across
 * midnight and from Sunday to Monday) are ONE period. `weekday` is 0 = Monday .. 6 = Sunday, in the restaurant's
 * `timezone`; `at` and `end` are UTC instants.
 *
 * `end` is:
 * - the instant the period ends;
 * - `null` when the period has no end (touching rows cover the whole week: the search stops after 7 days);
 * - equal to `at` when the restaurant is closed at `at` (no row contains it, so the period is empty).
 *
 * Two implementations answer this table and must agree:
 * - SQL: `private.hours_period_end(tenant, at)` (supabase/migrations/20270107000100_manage_settings_menu_functions.sql);
 *   `supabase/tests/019_manage_settings_menu.test.sql` embeds this table as JSON between the `$cases$` markers and runs
 *   every case against it (`hours-cases.test.ts` fails when the embedded copy and this file differ);
 * - TypeScript: `periodEnd(rows, instant)` in apps/web/lib/domain/hours/periods.ts (task B2) imports this table.
 *
 * A closing time that does not exist (inside the spring gap) closes one hour earlier, and one that happens twice (the
 * autumn change) is the first occurrence, as `private.res_slots` always did.
 */
export interface HoursCaseRow {
  weekday: number;
  opens_at: string;
  closes_at: string;
}

export interface HoursPeriodCase {
  name: string;
  timezone: string;
  rows: HoursCaseRow[];
  at: string;
  end: string | null;
}

const row = (weekday: number, opens_at: string, closes_at: string): HoursCaseRow => ({
  weekday,
  opens_at,
  closes_at,
});
/** "Open all day" as the editor writes it (Q-V): two touching rows per day. */
const allDay = (...days: number[]): HoursCaseRow[] =>
  days.flatMap((d) => [row(d, "00:00", "12:00"), row(d, "12:00", "00:00")]);
const week = [0, 1, 2, 3, 4, 5, 6];

// 2027-03-01 is a Monday: Mon 03-01 .. Sun 03-07. Times are UTC unless the case names a timezone.
export const HOURS_PERIOD_CASES: readonly HoursPeriodCase[] = [
  {
    name: "single row: inside it, the period ends at its closing time",
    timezone: "UTC",
    rows: [row(0, "11:00", "23:00")],
    at: "2027-03-01T12:00:00Z",
    end: "2027-03-01T23:00:00Z",
  },
  {
    name: "half-open: the opening instant is inside",
    timezone: "UTC",
    rows: [row(0, "11:00", "23:00")],
    at: "2027-03-01T11:00:00Z",
    end: "2027-03-01T23:00:00Z",
  },
  {
    name: "half-open: the closing instant is outside (closed: end = at)",
    timezone: "UTC",
    rows: [row(0, "11:00", "23:00")],
    at: "2027-03-01T23:00:00Z",
    end: "2027-03-01T23:00:00Z",
  },
  {
    name: "before opening is closed (end = at)",
    timezone: "UTC",
    rows: [row(0, "11:00", "23:00")],
    at: "2027-03-01T09:00:00Z",
    end: "2027-03-01T09:00:00Z",
  },
  {
    name: "a day with no row is closed (end = at)",
    timezone: "UTC",
    rows: [row(0, "11:00", "23:00")],
    at: "2027-03-02T12:00:00Z",
    end: "2027-03-02T12:00:00Z",
  },
  {
    name: "no rows at all is closed (end = at)",
    timezone: "UTC",
    rows: [],
    at: "2027-03-02T12:00:00Z",
    end: "2027-03-02T12:00:00Z",
  },
  {
    name: "overnight row, the evening part",
    timezone: "UTC",
    rows: [row(4, "18:00", "02:00")],
    at: "2027-03-05T20:00:00Z",
    end: "2027-03-06T02:00:00Z",
  },
  {
    name: "overnight row, the part after midnight belongs to the day before",
    timezone: "UTC",
    rows: [row(4, "18:00", "02:00")],
    at: "2027-03-06T01:00:00Z",
    end: "2027-03-06T02:00:00Z",
  },
  {
    name: "a row ending at 00:00 closes at 24:00 of its own day",
    timezone: "UTC",
    rows: [row(0, "12:00", "00:00")],
    at: "2027-03-01T13:00:00Z",
    end: "2027-03-02T00:00:00Z",
  },
  {
    name: "touching rows on one day are one period",
    timezone: "UTC",
    rows: [row(0, "11:00", "15:00"), row(0, "15:00", "23:00")],
    at: "2027-03-01T12:00:00Z",
    end: "2027-03-01T23:00:00Z",
  },
  {
    name: "touching rows: the instant a row closes and the next opens is inside",
    timezone: "UTC",
    rows: [row(0, "11:00", "15:00"), row(0, "15:00", "23:00")],
    at: "2027-03-01T15:00:00Z",
    end: "2027-03-01T23:00:00Z",
  },
  {
    name: "three touching rows chain",
    timezone: "UTC",
    rows: [row(0, "14:00", "16:00"), row(0, "10:00", "12:00"), row(0, "12:00", "14:00")],
    at: "2027-03-01T10:30:00Z",
    end: "2027-03-01T16:00:00Z",
  },
  {
    name: "touching across midnight (a row to 00:00, the next day from 00:00)",
    timezone: "UTC",
    rows: [row(0, "18:00", "00:00"), row(1, "00:00", "03:00")],
    at: "2027-03-01T19:00:00Z",
    end: "2027-03-02T03:00:00Z",
  },
  {
    name: "touching across midnight (an overnight row and the next day's first row)",
    timezone: "UTC",
    rows: [row(0, "18:00", "02:00"), row(1, "02:00", "06:00")],
    at: "2027-03-01T20:00:00Z",
    end: "2027-03-02T06:00:00Z",
  },
  {
    name: "Sunday into Monday (a row to 00:00)",
    timezone: "UTC",
    rows: [row(6, "20:00", "00:00"), row(0, "00:00", "02:00")],
    at: "2027-03-07T21:00:00Z",
    end: "2027-03-08T02:00:00Z",
  },
  {
    name: "Sunday into Monday (Sunday's overnight row and Monday's first row)",
    timezone: "UTC",
    rows: [row(6, "20:00", "02:00"), row(0, "02:00", "10:00")],
    at: "2027-03-07T22:00:00Z",
    end: "2027-03-08T10:00:00Z",
  },
  {
    name: "a gap of one minute is a gap",
    timezone: "UTC",
    rows: [row(0, "10:00", "12:00"), row(0, "12:01", "14:00")],
    at: "2027-03-01T11:00:00Z",
    end: "2027-03-01T12:00:00Z",
  },
  {
    name: "open all day (two rows) on one day ends at 24:00",
    timezone: "UTC",
    rows: allDay(2),
    at: "2027-03-03T11:00:00Z",
    end: "2027-03-04T00:00:00Z",
  },
  {
    name: "open all day on Monday and Tuesday is one period",
    timezone: "UTC",
    rows: allDay(0, 1),
    at: "2027-03-01T11:00:00Z",
    end: "2027-03-03T00:00:00Z",
  },
  {
    name: "open all day on Sunday and Monday is one period across the week's edge",
    timezone: "UTC",
    rows: allDay(6, 0),
    at: "2027-03-07T05:00:00Z",
    end: "2027-03-09T00:00:00Z",
  },
  {
    name: "all day Monday to Saturday, closed Sunday: the period ends when Sunday starts",
    timezone: "UTC",
    rows: allDay(0, 1, 2, 3, 4, 5),
    at: "2027-03-01T11:00:00Z",
    end: "2027-03-07T00:00:00Z",
  },
  {
    name: "a whole week of touching rows has no end",
    timezone: "UTC",
    rows: allDay(...week),
    at: "2027-03-03T11:00:00Z",
    end: null,
  },
  {
    name: "a whole week of touching rows has no end, whatever the cut (06:00-02:00 and 02:00-06:00 every day)",
    timezone: "UTC",
    rows: week.flatMap((d) => [row(d, "06:00", "02:00"), row(d, "02:00", "06:00")]),
    at: "2027-03-02T07:00:00Z",
    end: null,
  },
  {
    name: "a week that misses one minute has an end",
    timezone: "UTC",
    rows: [...allDay(0, 1, 2, 3, 4, 5), row(6, "00:00", "12:00"), row(6, "12:00", "23:59")],
    at: "2027-03-03T11:00:00Z",
    end: "2027-03-07T23:59:00Z",
  },
  {
    name: "spring change (Bucharest, 2027-03-28 03:00 to 04:00): a row closing at 04:00 ends at 01:00Z",
    timezone: "Europe/Bucharest",
    rows: [row(5, "18:00", "04:00")],
    at: "2027-03-27T20:00:00Z",
    end: "2027-03-28T01:00:00Z",
  },
  {
    name: "spring change: a closing time that does not exist (03:30) closes one hour earlier",
    timezone: "Europe/Bucharest",
    rows: [row(5, "18:00", "03:30")],
    at: "2027-03-27T20:00:00Z",
    end: "2027-03-28T00:30:00Z",
  },
  {
    name: "spring change: touching rows across the change merge",
    timezone: "Europe/Bucharest",
    rows: [row(5, "18:00", "00:00"), row(6, "00:00", "05:00")],
    at: "2027-03-27T20:00:00Z",
    end: "2027-03-28T02:00:00Z",
  },
  {
    name: "autumn change (Bucharest, 2027-10-31 04:00 to 03:00): a closing time that happens twice is its first occurrence",
    timezone: "Europe/Bucharest",
    rows: [row(5, "18:00", "03:30")],
    at: "2027-10-30T20:00:00Z",
    end: "2027-10-31T00:30:00Z",
  },
  {
    name: "autumn change: an instant in the repeated hour (its second occurrence) ends at the later occurrence of the closing time",
    timezone: "Europe/Bucharest",
    rows: [row(5, "18:00", "03:45")],
    at: "2027-10-31T01:30:00Z",
    end: "2027-10-31T01:45:00Z",
  },
  {
    name: "another timezone: New York, an overnight row",
    timezone: "America/New_York",
    rows: [row(4, "18:00", "02:00")],
    at: "2027-03-05T23:30:00Z",
    end: "2027-03-06T07:00:00Z",
  },
  {
    name: "another timezone's spring change (New York, 2027-03-14 02:00 to 03:00): a closing at 04:00 is 08:00Z",
    timezone: "America/New_York",
    rows: [row(5, "20:00", "04:00")],
    at: "2027-03-14T02:00:00Z",
    end: "2027-03-14T08:00:00Z",
  },
];
