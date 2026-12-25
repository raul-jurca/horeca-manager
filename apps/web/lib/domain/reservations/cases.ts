/**
 * Shared case table for the availability rules of spec 004 (AC 1 to 3). The Vitest suite in
 * `slots.test.ts` runs every case against `buildSlots`/`pickTable`. The pgTAP tests of
 * `reservation_availability` and table choice mirror the same inputs and expectations (plan 004
 * R1: SQL is the authority at create time, TS is the reference). Keep this file the single source:
 * when a rule changes, change the case here first.
 *
 * Probes are matched by local time label and compared field by field; `absent` labels must not be
 * in the grid; `count` is the total number of slots. All instants are UTC ISO strings.
 */
import type { OpeningRow, ReservationSettings } from "./slots";
import type { BookingInfo, TableInfo } from "./tables";

export const BUCHAREST = "Europe/Bucharest";

export type SlotProbe = {
  time: string;
  starts_at: string;
  ends_at: string;
  available: boolean;
  reason: "past" | "too_soon" | "closed" | "full" | null;
};

export type SlotCase = {
  name: string;
  timeZone: string;
  openingHours: OpeningRow[];
  settings: ReservationSettings;
  now: string;
  day: string;
  party: number;
  tables: TableInfo[];
  bookings: BookingInfo[];
  expected: {
    count: number;
    tooLarge: { maxTable: number } | null;
    probes: SlotProbe[];
    absent?: string[];
  };
};

const SETTINGS: ReservationSettings = { duration: 120, min_lead: 60, horizon_days: 14 };
const ONE_TABLE: TableInfo[] = [{ id: "t1", capacity: 4, active: true }];

const probe = (
  time: string,
  starts_at: string,
  ends_at: string,
  reason: SlotProbe["reason"],
): SlotProbe => ({ time, starts_at, ends_at, available: reason === null, reason });

// Weekdays: 0 = Monday .. 6 = Sunday. 2027-06-16 is a Wednesday; June 2027 is UTC+3 in Bucharest.
const WED_AND_THU: OpeningRow[] = [
  { weekday: 2, opens_at: "10:00", closes_at: "23:00" },
  { weekday: 3, opens_at: "10:00:00", closes_at: "23:00:00" },
];

const SPLIT_TABLES: TableInfo[] = [
  { id: "t1", capacity: 2, active: true },
  { id: "t2", capacity: 4, active: true },
  { id: "t3", capacity: 10, active: false },
];
// Local 18:00-20:00 on t1, 19:00-21:00 on t2 (UTC+3). Cancelled and requested ones never block.
const OVERLAP_BOOKINGS: BookingInfo[] = [
  {
    table_id: "t1",
    starts_at: "2027-06-16T15:00:00.000Z",
    ends_at: "2027-06-16T17:00:00.000Z",
    status: "booked",
  },
  {
    table_id: "t2",
    starts_at: "2027-06-16T16:00:00.000Z",
    ends_at: "2027-06-16T18:00:00.000Z",
    status: "seated",
  },
  {
    table_id: "t2",
    starts_at: "2027-06-16T13:00:00.000Z",
    ends_at: "2027-06-16T21:00:00.000Z",
    status: "cancelled",
  },
  {
    table_id: null,
    starts_at: "2027-06-16T13:00:00.000Z",
    ends_at: "2027-06-16T21:00:00.000Z",
    status: "requested",
  },
];

const base = {
  timeZone: BUCHAREST,
  settings: SETTINGS,
  tables: ONE_TABLE,
  bookings: [] as BookingInfo[],
};

export const SLOT_CASES: SlotCase[] = [
  {
    ...base,
    name: "overnight row 18:00-02:00: 00:30 is listed under the evening before; booking ends by close",
    openingHours: [{ weekday: 4, opens_at: "18:00", closes_at: "02:00" }], // Friday
    now: "2027-06-10T00:00:00.000Z",
    day: "2027-06-18",
    party: 2,
    expected: {
      count: 32,
      tooLarge: null,
      probes: [
        probe("18:00", "2027-06-18T15:00:00.000Z", "2027-06-18T17:00:00.000Z", null),
        probe("23:45", "2027-06-18T20:45:00.000Z", "2027-06-18T22:45:00.000Z", null),
        // 00:00 + 120 min ends exactly at the 02:00 close: allowed (closing boundary)
        probe("00:00", "2027-06-18T21:00:00.000Z", "2027-06-18T23:00:00.000Z", null),
        probe("00:15", "2027-06-18T21:15:00.000Z", "2027-06-18T23:15:00.000Z", "closed"),
        probe("00:30", "2027-06-18T21:30:00.000Z", "2027-06-18T23:30:00.000Z", "closed"),
        probe("01:45", "2027-06-18T22:45:00.000Z", "2027-06-19T00:45:00.000Z", "closed"),
      ],
      absent: ["02:00", "17:45"],
    },
  },
  {
    ...base,
    name: "the day after an overnight row has no slots of its own (Saturday has no row)",
    openingHours: [{ weekday: 4, opens_at: "18:00", closes_at: "02:00" }],
    now: "2027-06-10T00:00:00.000Z",
    day: "2027-06-19",
    party: 2,
    expected: { count: 0, tooLarge: null, probes: [] },
  },
  {
    ...base,
    name: "spring DST night (2027-03-28, 03:00 -> 04:00): missing local times skipped, real-minute close",
    openingHours: [{ weekday: 5, opens_at: "22:00", closes_at: "06:00" }], // Saturday
    now: "2027-03-20T00:00:00.000Z",
    day: "2027-03-27",
    party: 2,
    expected: {
      count: 28, // 32 wall-clock steps minus 03:00, 03:15, 03:30, 03:45
      tooLarge: null,
      probes: [
        probe("22:00", "2027-03-27T20:00:00.000Z", "2027-03-27T22:00:00.000Z", null),
        // 02:00 EET + 120 real minutes = 05:00 EEST
        probe("02:00", "2027-03-28T00:00:00.000Z", "2027-03-28T02:00:00.000Z", null),
        probe("02:45", "2027-03-28T00:45:00.000Z", "2027-03-28T02:45:00.000Z", null),
        // 04:00 EEST = 01:00Z, ends 03:00Z = the 06:00 EEST close
        probe("04:00", "2027-03-28T01:00:00.000Z", "2027-03-28T03:00:00.000Z", null),
        probe("04:15", "2027-03-28T01:15:00.000Z", "2027-03-28T03:15:00.000Z", "closed"),
      ],
      absent: ["03:00", "03:15", "03:30", "03:45"],
    },
  },
  {
    ...base,
    name: "autumn DST night (2027-10-31, 04:00 -> 03:00): repeated hour offered once, first occurrence",
    openingHours: [{ weekday: 5, opens_at: "22:00", closes_at: "06:00" }], // Saturday 2027-10-30
    now: "2027-10-20T00:00:00.000Z",
    day: "2027-10-30",
    party: 2,
    expected: {
      count: 32,
      tooLarge: null,
      probes: [
        probe("22:00", "2027-10-30T19:00:00.000Z", "2027-10-30T21:00:00.000Z", null),
        probe("02:45", "2027-10-30T23:45:00.000Z", "2027-10-31T01:45:00.000Z", null),
        // 03:00 happens twice (EEST then EET): the first, 00:00Z, is the one offered
        probe("03:00", "2027-10-31T00:00:00.000Z", "2027-10-31T02:00:00.000Z", null),
        probe("03:45", "2027-10-31T00:45:00.000Z", "2027-10-31T02:45:00.000Z", null),
        // 04:00 exists once, as EET (02:00Z); ends 04:00Z = the 06:00 EET close
        probe("04:00", "2027-10-31T02:00:00.000Z", "2027-10-31T04:00:00.000Z", null),
        probe("04:15", "2027-10-31T02:15:00.000Z", "2027-10-31T04:15:00.000Z", "closed"),
      ],
    },
  },
  {
    ...base,
    name: "reasons: past, too_soon (inside min_lead), available at exactly now + min_lead, closing boundary",
    openingHours: WED_AND_THU,
    now: "2027-06-16T09:00:00.000Z", // 12:00 local
    day: "2027-06-16",
    party: 2,
    expected: {
      count: 52,
      tooLarge: null,
      probes: [
        probe("10:00", "2027-06-16T07:00:00.000Z", "2027-06-16T09:00:00.000Z", "past"),
        probe("11:45", "2027-06-16T08:45:00.000Z", "2027-06-16T10:45:00.000Z", "past"),
        probe("12:00", "2027-06-16T09:00:00.000Z", "2027-06-16T11:00:00.000Z", "too_soon"),
        probe("12:45", "2027-06-16T09:45:00.000Z", "2027-06-16T11:45:00.000Z", "too_soon"),
        probe("13:00", "2027-06-16T10:00:00.000Z", "2027-06-16T12:00:00.000Z", null),
        probe("20:45", "2027-06-16T17:45:00.000Z", "2027-06-16T19:45:00.000Z", null),
        probe("21:00", "2027-06-16T18:00:00.000Z", "2027-06-16T20:00:00.000Z", null),
        probe("21:15", "2027-06-16T18:15:00.000Z", "2027-06-16T20:15:00.000Z", "closed"),
      ],
      absent: ["09:45", "23:00"],
    },
  },
  {
    ...base,
    name: "closing boundary: last slot ends exactly at close, the next one is closed",
    openingHours: WED_AND_THU,
    now: "2027-06-15T00:00:00.000Z",
    day: "2027-06-16",
    party: 2,
    expected: {
      count: 52,
      tooLarge: null,
      probes: [
        probe("21:00", "2027-06-16T18:00:00.000Z", "2027-06-16T20:00:00.000Z", null),
        probe("21:15", "2027-06-16T18:15:00.000Z", "2027-06-16T20:15:00.000Z", "closed"),
        probe("22:45", "2027-06-16T19:45:00.000Z", "2027-06-16T21:45:00.000Z", "closed"),
      ],
    },
  },
  {
    ...base,
    name: "reason precedence: past and too_soon win over closed",
    openingHours: WED_AND_THU,
    now: "2027-06-16T19:30:00.000Z", // 22:30 local
    day: "2027-06-16",
    party: 2,
    expected: {
      count: 52,
      tooLarge: null,
      probes: [
        probe("22:00", "2027-06-16T19:00:00.000Z", "2027-06-16T21:00:00.000Z", "past"),
        probe("22:45", "2027-06-16T19:45:00.000Z", "2027-06-16T21:45:00.000Z", "too_soon"),
      ],
    },
  },
  {
    ...base,
    name: "closing time inside the spring gap (03:30 does not exist): closes at 02:30 EET",
    openingHours: [{ weekday: 5, opens_at: "22:00", closes_at: "03:30" }],
    now: "2027-03-20T00:00:00.000Z",
    day: "2027-03-27",
    party: 2,
    expected: {
      count: 22,
      tooLarge: null,
      probes: [
        probe("00:30", "2027-03-27T22:30:00.000Z", "2027-03-28T00:30:00.000Z", null),
        probe("00:45", "2027-03-27T22:45:00.000Z", "2027-03-28T00:45:00.000Z", "closed"),
      ],
    },
  },
  {
    ...base,
    name: "closing time inside the repeated autumn hour: first occurrence",
    openingHours: [{ weekday: 5, opens_at: "22:00", closes_at: "03:30" }],
    now: "2027-10-20T00:00:00.000Z",
    day: "2027-10-30",
    party: 2,
    expected: {
      count: 22,
      tooLarge: null,
      probes: [
        probe("01:30", "2027-10-30T22:30:00.000Z", "2027-10-31T00:30:00.000Z", null),
        probe("01:45", "2027-10-30T22:45:00.000Z", "2027-10-31T00:45:00.000Z", "closed"),
      ],
    },
  },
  {
    ...base,
    name: "a whole past day is 'past'",
    openingHours: WED_AND_THU,
    now: "2027-06-16T09:00:00.000Z",
    day: "2027-06-09",
    party: 2,
    expected: {
      count: 52,
      tooLarge: null,
      probes: [probe("12:00", "2027-06-09T09:00:00.000Z", "2027-06-09T11:00:00.000Z", "past")],
    },
  },
  {
    ...base,
    name: "horizon: today + horizon_days is open, one day further is closed",
    openingHours: WED_AND_THU,
    now: "2027-06-16T09:00:00.000Z",
    day: "2027-06-30", // 14 days ahead
    party: 2,
    expected: {
      count: 52,
      tooLarge: null,
      probes: [probe("12:00", "2027-06-30T09:00:00.000Z", "2027-06-30T11:00:00.000Z", null)],
    },
  },
  {
    ...base,
    name: "horizon: 15 days ahead is closed",
    openingHours: WED_AND_THU,
    now: "2027-06-16T09:00:00.000Z",
    day: "2027-07-01",
    party: 2,
    expected: {
      count: 52,
      tooLarge: null,
      probes: [probe("12:00", "2027-07-01T09:00:00.000Z", "2027-07-01T11:00:00.000Z", "closed")],
    },
  },
  {
    ...base,
    name: "capacity and overlap, party 2: touching ranges do not overlap; a free big table serves a small party",
    tables: SPLIT_TABLES,
    bookings: OVERLAP_BOOKINGS,
    openingHours: WED_AND_THU,
    now: "2027-06-15T00:00:00.000Z",
    day: "2027-06-16",
    party: 2,
    expected: {
      count: 52,
      tooLarge: null,
      probes: [
        // t1 free until its booking starts at 15:00Z: touching
        probe("16:00", "2027-06-16T13:00:00.000Z", "2027-06-16T15:00:00.000Z", null),
        // t1 taken, t2 free until 16:00Z: touching
        probe("17:00", "2027-06-16T14:00:00.000Z", "2027-06-16T16:00:00.000Z", null),
        // both taken
        probe("18:00", "2027-06-16T15:00:00.000Z", "2027-06-16T17:00:00.000Z", "full"),
        probe("19:30", "2027-06-16T16:30:00.000Z", "2027-06-16T18:30:00.000Z", "full"),
        // t1 booking ended at 17:00Z: touching
        probe("20:00", "2027-06-16T17:00:00.000Z", "2027-06-16T19:00:00.000Z", null),
      ],
    },
  },
  {
    ...base,
    name: "capacity and overlap, party 3: only the 4-seat table fits (the inactive 10-seat one never counts)",
    tables: SPLIT_TABLES,
    bookings: OVERLAP_BOOKINGS,
    openingHours: WED_AND_THU,
    now: "2027-06-15T00:00:00.000Z",
    day: "2027-06-16",
    party: 3,
    expected: {
      count: 52,
      tooLarge: null,
      probes: [
        probe("17:00", "2027-06-16T14:00:00.000Z", "2027-06-16T16:00:00.000Z", null),
        probe("17:15", "2027-06-16T14:15:00.000Z", "2027-06-16T16:15:00.000Z", "full"),
        probe("20:00", "2027-06-16T17:00:00.000Z", "2027-06-16T19:00:00.000Z", "full"),
        probe("21:00", "2027-06-16T18:00:00.000Z", "2027-06-16T20:00:00.000Z", null),
      ],
    },
  },
  {
    ...base,
    name: "biggest-table limit: a party above the biggest active table is full everywhere",
    tables: SPLIT_TABLES,
    openingHours: WED_AND_THU,
    now: "2027-06-15T00:00:00.000Z",
    day: "2027-06-16",
    party: 5,
    expected: {
      count: 52,
      tooLarge: { maxTable: 4 },
      probes: [
        probe("12:00", "2027-06-16T09:00:00.000Z", "2027-06-16T11:00:00.000Z", "full"),
        probe("21:00", "2027-06-16T18:00:00.000Z", "2027-06-16T20:00:00.000Z", "full"),
        // closed wins over full: the booking would end after the 23:00 close
        probe("22:15", "2027-06-16T19:15:00.000Z", "2027-06-16T21:15:00.000Z", "closed"),
      ],
    },
  },
  {
    ...base,
    name: "biggest-table limit: no active table at all",
    tables: [{ id: "t1", capacity: 6, active: false }],
    openingHours: WED_AND_THU,
    now: "2027-06-15T00:00:00.000Z",
    day: "2027-06-16",
    party: 1,
    expected: {
      count: 52,
      tooLarge: { maxTable: 0 },
      probes: [probe("12:00", "2027-06-16T09:00:00.000Z", "2027-06-16T11:00:00.000Z", "full")],
    },
  },
];

export type PickTableCase = {
  name: string;
  party: number;
  tables: TableInfo[];
  bookings: BookingInfo[];
  range: { starts_at: string; ends_at: string };
  /** Expected table id, or null when none fits. */
  expected: string | null;
};

const RANGE = { starts_at: "2027-06-16T16:00:00.000Z", ends_at: "2027-06-16T18:00:00.000Z" };
const busy = (table_id: string, status: BookingInfo["status"] = "booked"): BookingInfo => ({
  table_id,
  starts_at: "2027-06-16T17:00:00.000Z",
  ends_at: "2027-06-16T19:00:00.000Z",
  status,
});

export const PICK_TABLE_CASES: PickTableCase[] = [
  {
    name: "smallest fitting table",
    party: 2,
    tables: [
      { id: "a", capacity: 6, active: true },
      { id: "b", capacity: 2, active: true },
      { id: "c", capacity: 4, active: true },
    ],
    bookings: [],
    range: RANGE,
    expected: "b",
  },
  {
    name: "skips a table with an overlapping booked or seated booking",
    party: 2,
    tables: [
      { id: "b", capacity: 2, active: true },
      { id: "c", capacity: 4, active: true },
    ],
    bookings: [busy("b", "seated")],
    range: RANGE,
    expected: "c",
  },
  {
    name: "cancelled, declined, no_show bookings do not block",
    party: 2,
    tables: [{ id: "b", capacity: 2, active: true }],
    bookings: [busy("b", "cancelled"), busy("b", "declined"), busy("b", "no_show")],
    range: RANGE,
    expected: "b",
  },
  {
    name: "ties on capacity go to the lowest id",
    party: 3,
    tables: [
      { id: "t9", capacity: 4, active: true },
      { id: "t10", capacity: 4, active: true },
      { id: "t2", capacity: 4, active: true },
    ],
    bookings: [],
    range: RANGE,
    expected: "t10", // plain string order: "t10" < "t2" < "t9"
  },
  {
    name: "inactive tables are never chosen",
    party: 2,
    tables: [
      { id: "a", capacity: 2, active: false },
      { id: "b", capacity: 8, active: true },
    ],
    bookings: [],
    range: RANGE,
    expected: "b",
  },
  {
    name: "touching ranges do not overlap",
    party: 2,
    tables: [{ id: "a", capacity: 2, active: true }],
    bookings: [
      {
        table_id: "a",
        starts_at: "2027-06-16T18:00:00.000Z",
        ends_at: "2027-06-16T20:00:00.000Z",
        status: "booked",
      },
    ],
    range: RANGE,
    expected: "a",
  },
  {
    name: "nothing fits: party above the biggest table",
    party: 9,
    tables: [{ id: "a", capacity: 8, active: true }],
    bookings: [],
    range: RANGE,
    expected: null,
  },
  {
    name: "nothing fits: every fitting table is taken",
    party: 4,
    tables: [
      { id: "a", capacity: 4, active: true },
      { id: "b", capacity: 6, active: true },
    ],
    bookings: [busy("a"), busy("b")],
    range: RANGE,
    expected: null,
  },
];
