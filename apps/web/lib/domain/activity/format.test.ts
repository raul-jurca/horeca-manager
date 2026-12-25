import { describe, expect, it } from "vitest";
import { clockText, dayText, groupByDay, momentText } from "./format";
import { makeActivityRow } from "./fixtures";

const BUC = "Europe/Bucharest";

describe("log dates", () => {
  it("reads the clock in the restaurant's zone", () => {
    expect(clockText("2026-12-24T19:32:00.000Z", BUC)).toBe("21:32");
    expect(clockText("2026-07-24T19:32:00.000Z", BUC)).toBe("22:32");
  });
  it("names the day and the moment", () => {
    expect(dayText("2026-12-24T19:32:00.000Z", BUC)).toBe("Thu 24 Dec 2026");
    expect(momentText("2026-12-24T19:32:00.000Z", BUC)).toBe("24 Dec, 21:32");
  });
  it("groups consecutive rows by local day, not UTC day", () => {
    const rows = [
      makeActivityRow({ id: "3", occurred_at: "2026-12-25T00:30:00.000Z" }), // 02:30 on the 25th
      makeActivityRow({ id: "2", occurred_at: "2026-12-24T23:30:00.000Z" }), // 01:30 on the 25th
      makeActivityRow({ id: "1", occurred_at: "2026-12-24T20:00:00.000Z" }), // 22:00 on the 24th
    ];
    const groups = groupByDay(rows, BUC);
    expect(groups.map((g) => [g.key, g.rows.length])).toEqual([
      ["2026-12-25", 2],
      ["2026-12-24", 1],
    ]);
    expect(groups[0]?.label).toBe("Fri 25 Dec 2026");
  });
});
