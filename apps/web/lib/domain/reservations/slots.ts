/**
 * The bookable grid of one service day (spec 004 AC 2 and 3). Pure: no framework imports, Intl only.
 * `reservation_availability` in SQL implements the same rules; both are tested against `cases.ts`.
 *
 * Rules, in the order they are decided for each slot:
 * 1. Slots are every 15 minutes of local wall-clock time from `opens_at` up to (not including)
 *    `closes_at` of each opening-hours row of the day's weekday. A row with `closes_at <= opens_at`
 *    ends the next calendar day, and its after-midnight slots belong to the evening before.
 * 2. A local time that does not exist (spring DST change) is skipped. One that happens twice
 *    (autumn) is listed once, as its first occurrence.
 * 3. `past`: starts before `now`. `too_soon`: starts before now + `min_lead`.
 * 4. `closed`: the local date is more than `horizon_days` after today's local date, or the booking
 *    (`starts_at + duration` in real minutes) would end after the row's closing instant. A closing
 *    time that does not exist locally closes at the earlier of the two readings.
 * 5. `full`: no active table with capacity >= party is free in the range. A party larger than the
 *    biggest active table is `full` everywhere and `tooLarge` carries that table size.
 * Rows of one day that overlap are not supported (a deduplicated slot uses the close of the
 * earlier-opening row). A day with no opening-hours row has no slots (the UI says closed). `settings.max_party` is not
 * applied here: the form and the SQL functions enforce it.
 */
import { periodEnd } from "../hours/periods";
import {
  dayNumber,
  instantsAtLocal,
  localDateOf,
  parseLocalDate,
  parseTime,
  timeLabel,
  weekdayOf,
} from "./local-time";
import { biggestActiveTable, pickTable, type BookingInfo, type TableInfo } from "./tables";

export const SLOT_STEP_MINUTES = 15;

export type SlotReason = "past" | "too_soon" | "closed" | "full";

export type OpeningRow = { weekday: number; opens_at: string; closes_at: string };

export type ReservationSettings = {
  /** Minutes a booking holds a table (30..300). */
  duration: number;
  /** Minutes before a slot at which booking stops. */
  min_lead: number;
  /** How many local days ahead of today can be booked. */
  horizon_days: number;
};

export type SlotGridInput = {
  timeZone: string;
  openingHours: readonly OpeningRow[];
  settings: ReservationSettings;
  now: Date | string;
  /** Local service day, "YYYY-MM-DD". */
  day: string;
  party: number;
  tables: readonly TableInfo[];
  bookings: readonly BookingInfo[];
};

export type Slot = {
  /** Local "HH:MM" (after-midnight slots read 00:30, listed under the evening before). */
  time: string;
  starts_at: string;
  ends_at: string;
  available: boolean;
  reason: SlotReason | null;
};

export type SlotGrid = {
  slots: Slot[];
  /** Set when the party exceeds the biggest active table: "For more than N guests, please call". */
  tooLarge: { maxTable: number } | null;
};

export function buildSlots(input: SlotGridInput): SlotGrid {
  const { timeZone, settings, party, tables, bookings } = input;
  if (!Number.isInteger(party) || party < 1) throw new RangeError(`Invalid party: ${party}`);
  const nowMs = typeof input.now === "string" ? Date.parse(input.now) : input.now.getTime();
  if (Number.isNaN(nowMs)) throw new RangeError("Invalid now");

  const date = parseLocalDate(input.day);
  const aheadDays = dayNumber(date) - dayNumber(localDateOf(nowMs, timeZone));
  const beyondHorizon = aheadDays > settings.horizon_days;
  const maxTable = biggestActiveTable(tables);
  const tooLarge = party > maxTable ? { maxTable } : null;
  const durationMs = settings.duration * 60_000;
  const leadEnd = nowMs + settings.min_lead * 60_000;

  const rows = input.openingHours
    .filter((r) => r.weekday === weekdayOf(date))
    .map((r) => {
      const opens = parseTime(r.opens_at);
      let closes = parseTime(r.closes_at);
      if (closes <= opens) closes += 1440;
      return { opens, closes };
    })
    .sort((a, b) => a.opens - b.opens);

  const seen = new Set<number>();
  const slots: Slot[] = [];
  for (const row of rows) {
    // The booking must end before the OPEN PERIOD ends, not before this row does (touching rows are one period,
    // like `private.res_slots`); no end at all (a whole week open) never closes.
    // (an opening time inside the spring gap does not exist: read the period from an hour later)
    const opensAt =
      instantsAtLocal(date, row.opens, timeZone)[0] ??
      instantsAtLocal(date, row.opens + 60, timeZone)[0];
    if (opensAt === undefined) throw new RangeError(`Cannot resolve opening time ${row.opens}`);
    const periodEndAt = periodEnd(input.openingHours, timeZone, opensAt);
    const closeMs = periodEndAt === null ? Number.POSITIVE_INFINITY : periodEndAt.getTime();
    for (let m = row.opens; m < row.closes; m += SLOT_STEP_MINUTES) {
      const start = instantsAtLocal(date, m, timeZone)[0];
      if (start === undefined || seen.has(start)) continue;
      seen.add(start);
      const end = start + durationMs;

      let reason: SlotReason | null = null;
      if (start < nowMs) reason = "past";
      else if (start < leadEnd) reason = "too_soon";
      else if (beyondHorizon || end > closeMs) reason = "closed";
      else if (tooLarge || !pickTable(party, tables, bookings, rangeOf(start, end))) {
        reason = "full";
      }
      slots.push({
        time: timeLabel(m),
        starts_at: new Date(start).toISOString(),
        ends_at: new Date(end).toISOString(),
        available: reason === null,
        reason,
      });
    }
  }
  slots.sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at));
  return { slots, tooLarge };
}

function rangeOf(start: number, end: number) {
  return { starts_at: new Date(start).toISOString(), ends_at: new Date(end).toISOString() };
}
