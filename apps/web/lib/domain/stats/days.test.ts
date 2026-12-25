import { describe, expect, it } from "vitest";
import { addDays, daysInclusive, localHourOf, serviceDayLocal, serviceDayOf } from "./days";

// 2027-01-11 is a Monday (weekday 0)
const FRI = { weekday: 4, opens_at: "18:00", closes_at: "02:00" };
const MON = { weekday: 0, opens_at: "12:00", closes_at: "23:00" };

describe("addDays / daysInclusive", () => {
  it("crosses month, year and leap day", () => {
    expect(addDays("2027-01-31", 1)).toBe("2027-02-01");
    expect(addDays("2027-01-01", -1)).toBe("2026-12-31");
    expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
    expect(daysInclusive("2027-01-01", "2027-01-01")).toBe(1);
    expect(daysInclusive("2027-01-01", "2027-01-31")).toBe(31);
  });
  it("is not moved by DST (calendar arithmetic)", () => {
    expect(addDays("2027-03-27", 1)).toBe("2027-03-28");
    expect(addDays("2027-03-28", 1)).toBe("2027-03-29");
  });
});

describe("serviceDayLocal (twin of private.service_day_local)", () => {
  it("counts a time after midnight on the opening day", () => {
    // Saturday 2027-01-16 01:30 is inside Friday's 18:00-02:00 row
    expect(serviceDayLocal([FRI], { day: "2027-01-16", minutes: 90 })).toBe("2027-01-15");
  });
  it("counts an evening time on its own day", () => {
    expect(serviceDayLocal([FRI], { day: "2027-01-15", minutes: 19 * 60 })).toBe("2027-01-15");
  });
  it("is half-open: 02:00 sharp is outside the row, so the calendar day", () => {
    expect(serviceDayLocal([FRI], { day: "2027-01-16", minutes: 120 })).toBe("2027-01-16");
    expect(serviceDayLocal([FRI], { day: "2027-01-16", minutes: 119 })).toBe("2027-01-15");
  });
  it("uses the calendar day outside every row and with no rows", () => {
    expect(serviceDayLocal([MON], { day: "2027-01-11", minutes: 600 })).toBe("2027-01-11");
    expect(serviceDayLocal([], { day: "2027-01-11", minutes: 600 })).toBe("2027-01-11");
  });
  it("a row closing at 00:00 ends at 24:00 of its own day", () => {
    const r = { weekday: 0, opens_at: "12:00", closes_at: "00:00" };
    expect(serviceDayLocal([r], { day: "2027-01-11", minutes: 1439 })).toBe("2027-01-11");
    expect(serviceDayLocal([r], { day: "2027-01-12", minutes: 0 })).toBe("2027-01-12");
  });
  it("the latest day wins when two rows overlap", () => {
    const rows = [
      { weekday: 4, opens_at: "20:00", closes_at: "03:00" },
      { weekday: 5, opens_at: "01:00", closes_at: "05:00" },
    ];
    expect(serviceDayLocal(rows, { day: "2027-01-16", minutes: 120 })).toBe("2027-01-16");
  });
});

describe("serviceDayOf (Europe/Bucharest)", () => {
  const tz = "Europe/Bucharest";
  it("01:30 local on Saturday is Friday's service day", () => {
    // 2027-01-16 01:30 +02:00 = 23:30Z on the 15th
    expect(serviceDayOf([FRI], Date.UTC(2027, 0, 15, 23, 30), tz)).toBe("2027-01-15");
  });
  it("uses the tenant zone, not UTC: 23:30Z in winter is already the next local day", () => {
    expect(serviceDayOf([], Date.UTC(2027, 0, 15, 23, 30), tz)).toBe("2027-01-16");
  });
  it("uses +03:00 in summer", () => {
    expect(serviceDayOf([], Date.UTC(2027, 6, 15, 21, 30), tz)).toBe("2027-07-16");
    expect(serviceDayOf([], Date.UTC(2027, 6, 15, 20, 59), tz)).toBe("2027-07-15");
  });
  it("localHourOf", () => {
    expect(localHourOf(Date.UTC(2027, 0, 15, 23, 30), tz)).toBe(1);
  });
});
