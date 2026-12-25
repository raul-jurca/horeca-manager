import { describe, expect, it } from "vitest";
import { STATS_RANGE_MAX_DAYS, statsRangeInputSchema } from "@repo/shared";
import { fillDays, hourBuckets, isStatsPeriod, periodRange, shiftAnchor } from "./ranges";

const fig = {
  revenue_minor: 100,
  tips_minor: 10,
  bills: 1,
  covers: 2,
  avg_bill_minor: 100,
  avg_per_cover_minor: 50,
};

describe("periodRange", () => {
  it("week is the last 7 days ending on the anchor", () => {
    expect(periodRange("week", "2027-01-11")).toEqual({ from: "2027-01-05", to: "2027-01-11" });
  });
  it("month is the last 30 days, across a year change", () => {
    expect(periodRange("month", "2027-01-10")).toEqual({ from: "2026-12-12", to: "2027-01-10" });
  });
  it("both fit stats_range's schema", () => {
    for (const p of ["week", "month"] as const) {
      expect(statsRangeInputSchema.safeParse(periodRange(p, "2027-03-29")).success).toBe(true);
    }
    expect(STATS_RANGE_MAX_DAYS).toBeGreaterThanOrEqual(30);
  });
  it("shiftAnchor moves by whole periods", () => {
    expect(shiftAnchor("week", "2027-01-11", -1)).toBe("2027-01-04");
    expect(shiftAnchor("month", "2027-01-11", 1)).toBe("2027-02-10");
  });
  it("isStatsPeriod", () => {
    expect(isStatsPeriod("week")).toBe(true);
    expect(isStatsPeriod("year")).toBe(false);
    expect(isStatsPeriod(undefined)).toBe(false);
  });
});

describe("fillDays", () => {
  it("fills days without bills with zeros, keeps order", () => {
    const out = fillDays("2027-01-09", "2027-01-12", [
      { day: "2027-01-12", ...fig },
      { day: "2027-01-10", ...fig, bills: 3 },
    ]);
    expect(out.map((d) => d.day)).toEqual(["2027-01-09", "2027-01-10", "2027-01-11", "2027-01-12"]);
    expect(out.map((d) => d.bills)).toEqual([0, 3, 0, 1]);
  });
  it("drops days outside the range and answers one empty day for no data", () => {
    expect(fillDays("2027-01-09", "2027-01-09", [{ day: "2027-01-01", ...fig }])).toEqual([
      expect.objectContaining({ day: "2027-01-09", bills: 0 }),
    ]);
  });
  it("answers nothing for an inverted or too long range", () => {
    expect(fillDays("2027-01-10", "2027-01-09", [])).toEqual([]);
    expect(fillDays("2027-01-01", "2027-03-01", [])).toEqual([]);
  });
});

describe("hourBuckets", () => {
  const h = (hour: number, revenue_minor = 1000) => ({
    hour,
    revenue_minor,
    tips_minor: 0,
    bills: 1,
  });
  it("is empty with no data and no current hour", () => {
    expect(hourBuckets([], null)).toEqual([]);
  });
  it("fills the gap between the first and last hour", () => {
    const out = hourBuckets([h(13), h(16)], null);
    expect(out.map((b) => b.hour)).toEqual([13, 14, 15, 16]);
    expect(out.map((b) => b.bills)).toEqual([1, 0, 0, 1]);
    expect(out.some((b) => b.inProgress)).toBe(false);
  });
  it("marks the current hour and extends the range to it", () => {
    const out = hourBuckets([h(13)], 15);
    expect(out.map((b) => [b.hour, b.inProgress])).toEqual([
      [13, false],
      [14, false],
      [15, true],
    ]);
  });
  it("shows only the current hour on a day with no bills yet", () => {
    expect(hourBuckets([], 9)).toEqual([
      { hour: 9, revenue_minor: 0, tips_minor: 0, bills: 0, inProgress: true },
    ]);
  });
  it("orders a service day that crosses midnight: evening first, then the small hours", () => {
    const out = hourBuckets([h(22), h(0)], 1);
    expect(out.map((b) => b.hour)).toEqual([22, 23, 0, 1]);
    expect(out.map((b) => b.inProgress)).toEqual([false, false, false, true]);
  });
  it("a morning-only day stays in order", () => {
    expect(hourBuckets([h(0), h(23)], null)).toHaveLength(2);
  });
});
