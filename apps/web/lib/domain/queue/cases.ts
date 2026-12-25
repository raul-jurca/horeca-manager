/**
 * Shared case table for the queue estimate of spec 005 AC 1. `eta.test.ts` runs every case against
 * `estimateQueue`. The pgTAP test of `queue_eta_inputs` (plan 005 Q1) copies these inputs by hand
 * (pgTAP cannot import TS) and checks that `free_at` matches the `free_at` here. The
 * estimate itself exists only in TypeScript (no SQL copy), so these are the reference. When a rule
 * changes, change the case here first.
 *
 * `free_at` values are what SQL returns (the TS clamps occupied tables to now + 5 min). Expected
 * output is per entry in `position` order.
 */
import type { EtaEntry, EtaTable, EntryEstimate } from "./eta";

export const NOW = "2026-12-25T18:00:00Z";

export type EtaCase = {
  name: string;
  now: string;
  avg_turn_minutes: number;
  tables: EtaTable[];
  entries: EtaEntry[];
  expected: EntryEstimate[];
};

const AREA_A = "00000000-0000-4000-8000-00000000000a";
const AREA_B = "00000000-0000-4000-8000-00000000000b";

const t = (capacity: number, area_id: string | null, free_at: string | null): EtaTable => ({
  capacity,
  area_id,
  free_at,
});
const e = (position: number, party: number, area_id: string | null = null): EtaEntry => ({
  position,
  party,
  area_id,
});
const eta = (position: number, eta_minutes: number | null): EntryEstimate => ({
  position,
  eta_minutes,
});

export const ETA_CASES: EtaCase[] = [
  {
    name: "free tables: both free now, tie goes to the lowest index",
    now: NOW,
    avg_turn_minutes: 60,
    tables: [t(4, null, null), t(2, null, null)],
    entries: [e(1, 2), e(2, 4)],
    // 1 takes table 0 (tie), so 2 (party 4, only table 0 fits) waits one turn.
    expected: [eta(1, 0), eta(2, 60)],
  },
  {
    name: "none free: occupied tables, free_at under 5 min is clamped to now + 5",
    now: NOW,
    avg_turn_minutes: 40,
    tables: [t(4, null, "2026-12-25T18:12:00Z"), t(4, null, "2026-12-25T18:03:00Z")],
    entries: [e(1, 2), e(2, 2), e(3, 2)],
    // 1: table 1 at 5; 2: table 0 at 12 -> 15; 3: min(5+40, 12+40) = 45.
    expected: [eta(1, 5), eta(2, 15), eta(3, 45)],
  },
  {
    name: "free_at in the past is clamped to now + 5",
    now: NOW,
    avg_turn_minutes: 60,
    tables: [t(2, null, "2026-12-25T17:00:00Z")],
    entries: [e(1, 2)],
    expected: [eta(1, 5)],
  },
  {
    name: "preference areas: an area entry only takes tables of that area",
    now: NOW,
    avg_turn_minutes: 30,
    tables: [t(4, AREA_A, null), t(4, AREA_B, "2026-12-25T18:30:00Z")],
    entries: [e(1, 2, AREA_B), e(2, 2, AREA_A), e(3, 2, null)],
    // 1: B table at 30 (busy to 60); 2: A table now (busy to 30); 3 anywhere: A at 30.
    expected: [eta(1, 30), eta(2, 0), eta(3, 30)],
  },
  {
    name: "preference for an area with no table gives ask the staff",
    now: NOW,
    avg_turn_minutes: 30,
    tables: [t(4, AREA_A, null)],
    entries: [e(1, 2, AREA_B), e(2, 2, null)],
    expected: [eta(1, null), eta(2, 0)],
  },
  {
    name: "party larger than every table: null, and it does not use up a table",
    now: NOW,
    avg_turn_minutes: 45,
    tables: [t(4, null, null)],
    entries: [e(1, 6), e(2, 2)],
    expected: [eta(1, null), eta(2, 0)],
  },
  {
    name: "ties: equal free_at goes to the lowest index that fits",
    now: NOW,
    avg_turn_minutes: 60,
    tables: [t(2, null, "2026-12-25T18:20:00Z"), t(4, null, "2026-12-25T18:20:00Z")],
    entries: [e(1, 2), e(2, 3)],
    // 1 takes table 0; 2 (party 3) only fits table 1.
    expected: [eta(1, 20), eta(2, 20)],
  },
  {
    name: "reservation-driven free_at: a free table booked in 40 min is busy until the booking ends",
    now: NOW,
    avg_turn_minutes: 60,
    // SQL returns the reservation's ends_at as free_at for a table booked within avg_turn: a booking from
    // 18:40 to 20:40 (120 min), so the table is free at 20:40.
    tables: [t(2, null, "2026-12-25T20:40:00Z")],
    entries: [e(1, 2)],
    expected: [eta(1, 160)],
  },
  {
    name: "avg_turn chaining on one free table",
    now: NOW,
    avg_turn_minutes: 25,
    tables: [t(2, null, null)],
    entries: [e(1, 2), e(2, 2), e(3, 2)],
    expected: [eta(1, 0), eta(2, 25), eta(3, 50)],
  },
  {
    name: "avg_turn chaining rounds up to 5 only at the end",
    now: NOW,
    avg_turn_minutes: 12,
    tables: [t(2, null, null)],
    entries: [e(1, 2), e(2, 2), e(3, 2)],
    // starts at 0, 12, 24 -> 0, 15, 25.
    expected: [eta(1, 0), eta(2, 15), eta(3, 25)],
  },
  {
    name: "rounding: a few seconds past a 5-minute mark goes up",
    now: NOW,
    avg_turn_minutes: 60,
    tables: [t(2, null, "2026-12-25T18:10:01Z")],
    entries: [e(1, 2)],
    expected: [eta(1, 15)],
  },
  {
    name: "a table booked in under 5 min is clamped to now + 5 like an occupied one",
    now: NOW,
    avg_turn_minutes: 60,
    tables: [t(2, null, "2026-12-25T18:02:00Z")],
    entries: [e(1, 2)],
    expected: [eta(1, 5)],
  },
  {
    name: "empty queue",
    now: NOW,
    avg_turn_minutes: 60,
    tables: [t(2, null, null)],
    entries: [],
    expected: [],
  },
  {
    name: "no tables at all",
    now: NOW,
    avg_turn_minutes: 60,
    tables: [],
    entries: [e(1, 2)],
    expected: [eta(1, null)],
  },
  {
    name: "entries are processed and returned in position order",
    now: NOW,
    avg_turn_minutes: 30,
    tables: [t(2, null, null)],
    entries: [e(3, 2), e(1, 2), e(2, 2)],
    expected: [eta(1, 0), eta(2, 30), eta(3, 60)],
  },
];
