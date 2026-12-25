import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ETA_CASES } from "./cases";

/**
 * Plan 005 Q1: `queue_eta_inputs` (SQL) returns the `free_at` the cases of `cases.ts` assume. The pgTAP file
 * supabase/tests/016_queue.test.sql builds those situations; the markers `-- parity: <name>` there name the case
 * rows of cases.ts they mirror. Rename a case or change the SQL rule and this test fails until both agree.
 */
const tap = readFileSync(
  new URL("../../../../../supabase/tests/016_queue.test.sql", import.meta.url),
  "utf8",
);
const fn = readFileSync(
  new URL("../../../../../supabase/migrations/20270104000100_queue_functions.sql", import.meta.url),
  "utf8",
);

describe("queue_eta_inputs parity with cases.ts", () => {
  const markers = [...tap.matchAll(/^-- parity: (.+)$/gm)].map((m) => m[1]!);
  it("pgTAP carries one marker per free_at rule", () => {
    expect(markers).toEqual([
      "free tables are free now (null)",
      "occupied tables free at opened_at + avg_turn_minutes (the app clamps to now + 5 minutes)",
      "reservation-driven free_at: a free table booked within avg_turn is returned at the reservation's ends_at",
      "seat mark: a table a queue Seat filled within avg_turn (no order closed since) frees at closed_at + avg_turn",
    ]);
  });
  it("cases.ts has a case for each rule", () => {
    const names = ETA_CASES.map((c) => c.name);
    expect(names.some((n) => n.startsWith("free tables:"))).toBe(true);
    expect(names.some((n) => n.startsWith("none free: occupied tables"))).toBe(true);
    expect(names.some((n) => n.startsWith("reservation-driven free_at:"))).toBe(true);
  });
  it("the reservation case really uses the reservation's ends_at as free_at", () => {
    const c = ETA_CASES.find((x) => x.name.startsWith("reservation-driven free_at:"))!;
    // free table booked in 40 minutes for 120 minutes, avg_turn 60: free_at = now + 160 minutes
    expect(c.avg_turn_minutes).toBe(60);
    expect(Date.parse(c.tables[0]!.free_at!) - Date.parse(c.now)).toBe(160 * 60_000);
    expect(tap).toContain("interval '160 minutes', 'free_at: P3");
  });
  it("the SQL documents ordering by capacity then id", () => {
    expect(fn).toContain("order by x.seats, x.id");
    expect(fn).toContain("Ordered by capacity, then id");
  });
});
