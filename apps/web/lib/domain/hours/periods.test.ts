import { HOURS_PERIOD_CASES } from "@repo/shared";
import { describe, expect, it } from "vitest";
import { periodEnd } from "./periods";

describe("periodEnd: the shared case table (also run by pgTAP against private.hours_period_end)", () => {
  for (const c of HOURS_PERIOD_CASES) {
    it(c.name, () => {
      const end = periodEnd(c.rows, c.timezone, c.at);
      expect(end === null ? null : end.toISOString()).toBe(
        c.end === null ? null : new Date(c.end).toISOString(),
      );
    });
  }
});

describe("periodEnd: input forms", () => {
  const rows = [{ weekday: 0, opens_at: "11:00:00", closes_at: "23:00:00" }];
  it("accepts HH:MM:SS rows, Date, ISO and epoch inputs", () => {
    const iso = "2027-03-01T12:00:00Z";
    const want = "2027-03-01T23:00:00.000Z";
    expect(periodEnd(rows, "UTC", iso)?.toISOString()).toBe(want);
    expect(periodEnd(rows, "UTC", new Date(iso))?.toISOString()).toBe(want);
    expect(periodEnd(rows, "UTC", Date.parse(iso))?.toISOString()).toBe(want);
  });
  it("uses the restaurant's wall clock, not UTC (Bucharest, 11:00 local = 09:00Z in winter)", () => {
    expect(periodEnd(rows, "Europe/Bucharest", "2027-03-01T08:59:00Z")?.getTime()).toBe(
      Date.parse("2027-03-01T08:59:00Z"),
    );
    expect(periodEnd(rows, "Europe/Bucharest", "2027-03-01T09:00:00Z")?.toISOString()).toBe(
      "2027-03-01T21:00:00.000Z",
    );
  });
  it("rejects an invalid instant", () => {
    expect(() => periodEnd(rows, "UTC", "nope")).toThrow(RangeError);
  });
});
