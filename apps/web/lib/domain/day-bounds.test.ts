import { describe, expect, it } from "vitest";
import { dayBounds, localDayOf, localDayStart } from "./day-bounds";

const BUC = "Europe/Bucharest";

describe("dayBounds", () => {
  it("is the local calendar day in winter (UTC+2)", () => {
    expect(dayBounds(new Date("2026-12-25T10:00:00Z"), BUC)).toEqual({
      from: "2026-12-24T22:00:00.000Z",
      to: "2026-12-25T22:00:00.000Z",
    });
  });

  it("is the local calendar day in summer (UTC+3)", () => {
    expect(dayBounds(new Date("2026-07-15T10:00:00Z"), BUC)).toEqual({
      from: "2026-07-14T21:00:00.000Z",
      to: "2026-07-15T21:00:00.000Z",
    });
  });

  it("belongs to the next local day just after local midnight", () => {
    // 2026-12-24T22:00:00Z is 00:00 on the 25th in Bucharest
    expect(dayBounds(new Date("2026-12-24T22:00:00Z"), BUC).from).toBe("2026-12-24T22:00:00.000Z");
    expect(dayBounds(new Date("2026-12-24T21:59:59Z"), BUC).to).toBe("2026-12-24T22:00:00.000Z");
  });

  it("uses the tenant's zone, not UTC, near midnight", () => {
    // 23:30 UTC on the 24th is already the 25th, 01:30 in Bucharest
    expect(dayBounds(new Date("2026-12-24T23:30:00Z"), BUC).to).toBe("2026-12-25T22:00:00.000Z");
  });

  it("is 23 hours long on the spring-forward day", () => {
    // 2026-03-29: clocks go 03:00 -> 04:00 in Bucharest
    const b = dayBounds(new Date("2026-03-29T12:00:00Z"), BUC);
    expect(b).toEqual({ from: "2026-03-28T22:00:00.000Z", to: "2026-03-29T21:00:00.000Z" });
    expect((Date.parse(b.to) - Date.parse(b.from)) / 3_600_000).toBe(23);
  });

  it("is 25 hours long on the fall-back day", () => {
    // 2026-10-25: clocks go 04:00 -> 03:00
    const b = dayBounds(new Date("2026-10-25T12:00:00Z"), BUC);
    expect(b).toEqual({ from: "2026-10-24T21:00:00.000Z", to: "2026-10-25T22:00:00.000Z" });
    expect((Date.parse(b.to) - Date.parse(b.from)) / 3_600_000).toBe(25);
  });

  it("works across a year end and in UTC and in a western zone", () => {
    expect(dayBounds(new Date("2026-12-31T22:30:00Z"), BUC)).toEqual({
      from: "2026-12-31T22:00:00.000Z",
      to: "2027-01-01T22:00:00.000Z",
    });
    expect(dayBounds(new Date("2026-12-25T10:00:00Z"), "UTC")).toEqual({
      from: "2026-12-25T00:00:00.000Z",
      to: "2026-12-26T00:00:00.000Z",
    });
    expect(dayBounds(new Date("2026-12-25T03:00:00Z"), "America/New_York")).toEqual({
      from: "2026-12-24T05:00:00.000Z",
      to: "2026-12-25T05:00:00.000Z",
    });
  });
});

describe("localDayStart and localDayOf", () => {
  it("starts a day at local midnight, in winter and in summer", () => {
    expect(localDayStart("2026-12-25", BUC)).toBe("2026-12-24T22:00:00.000Z");
    expect(localDayStart("2026-07-15", BUC)).toBe("2026-07-14T21:00:00.000Z");
  });

  it("moves by days: the exclusive end of a day is the start of the next", () => {
    expect(localDayStart("2026-12-25", BUC, 1)).toBe("2026-12-25T22:00:00.000Z");
    expect(localDayStart("2026-12-31", BUC, 1)).toBe(localDayStart("2027-01-01", BUC));
  });

  it("is null for a date that does not exist", () => {
    expect(localDayStart("2026-02-30", BUC)).toBeNull();
    expect(localDayStart("tomorrow", BUC)).toBeNull();
    expect(localDayStart("2026-1-5", BUC)).toBeNull();
  });

  it("names the local day of an instant", () => {
    expect(localDayOf(new Date("2026-12-24T23:30:00Z"), BUC)).toBe("2026-12-25");
    expect(localDayOf(new Date("2026-12-25T10:00:00Z"), BUC, -6)).toBe("2026-12-19");
  });
});
