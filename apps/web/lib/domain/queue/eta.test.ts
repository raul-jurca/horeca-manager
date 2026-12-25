import { describe, expect, it } from "vitest";
import { ETA_CASES, NOW } from "./cases";
import { currentWaitForParty, estimateQueue, groupsCount, peopleCount } from "./eta";

describe("estimateQueue case table", () => {
  it.each(ETA_CASES)("$name", (c) => {
    expect(estimateQueue(c, c.now)).toEqual(c.expected);
  });

  it("does not mutate its inputs", () => {
    const c = ETA_CASES[0]!;
    const copy = structuredClone(c);
    estimateQueue(c, c.now);
    expect(c).toEqual(copy);
  });

  it("accepts Date, number and ISO for now", () => {
    const c = ETA_CASES[1]!;
    const want = estimateQueue(c, NOW);
    expect(estimateQueue(c, new Date(NOW))).toEqual(want);
    expect(estimateQueue(c, Date.parse(NOW))).toEqual(want);
  });

  it("throws on an invalid now", () => {
    expect(() => estimateQueue({ tables: [], entries: [], avg_turn_minutes: 30 }, "nope")).toThrow(
      RangeError,
    );
  });

  it("throws on a non-finite avg_turn_minutes", () => {
    expect(() =>
      estimateQueue({ tables: [], entries: [], avg_turn_minutes: Number.NaN }, NOW),
    ).toThrow(RangeError);
  });

  it("works across a DST change because it only uses instants", () => {
    // Bucharest DST ends 2026-10-25 04:00 local; now is 02:30 UTC, table frees 30 min later.
    const r = estimateQueue(
      {
        avg_turn_minutes: 60,
        tables: [{ capacity: 2, area_id: null, free_at: "2026-10-25T03:00:00Z" }],
        entries: [{ position: 1, party: 2, area_id: null }],
      },
      "2026-10-25T02:30:00Z",
    );
    expect(r).toEqual([{ position: 1, eta_minutes: 30 }]);
  });
});

describe("summary helpers", () => {
  const inputs = {
    avg_turn_minutes: 30,
    tables: [{ capacity: 4, area_id: null, free_at: null }],
    entries: [
      { position: 1, party: 2, area_id: null },
      { position: 2, party: 3, area_id: null },
    ],
  };

  it("counts groups and people", () => {
    expect(groupsCount(inputs.entries)).toBe(2);
    expect(peopleCount(inputs.entries)).toBe(5);
    expect(groupsCount([])).toBe(0);
    expect(peopleCount([])).toBe(0);
  });

  it("gives the wait a new party would get, behind the queue", () => {
    expect(currentWaitForParty(inputs, NOW, 2)).toBe(60);
  });

  it("gives the first wait on an empty queue and null for a too-large party", () => {
    expect(currentWaitForParty({ ...inputs, entries: [] }, NOW, 2)).toBe(0);
    expect(currentWaitForParty(inputs, NOW, 9)).toBeNull();
  });
});
