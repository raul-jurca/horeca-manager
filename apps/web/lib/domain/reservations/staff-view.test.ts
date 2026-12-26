import { describe, expect, it } from "vitest";
import {
  addDays,
  canEraseGuest,
  dayTotals,
  dayWindow,
  formatClock,
  formatDayLabel,
  formatWhen,
  noShowAllowed,
  noShowOpensAt,
  reservedTimes,
  staffActionsFor,
} from "./staff-view";

describe("staffActionsFor", () => {
  it("offers confirm and decline for a request", () => {
    expect(staffActionsFor("requested")).toEqual(["confirm", "decline", "change_time", "cancel"]);
  });
  it("offers arrived, no-show, table, time and cancel for a booking", () => {
    expect(staffActionsFor("booked")).toEqual([
      "arrived",
      "no_show",
      "change_table",
      "change_time",
      "cancel",
    ]);
  });
  it.each(["seated", "cancelled", "declined", "no_show"] as const)("offers nothing for %s", (s) => {
    expect(staffActionsFor(s)).toEqual([]);
  });
});

describe("no-show window", () => {
  const start = "2026-12-25T18:30:00.000Z";
  it("opens 15 minutes after the start", () => {
    expect(noShowOpensAt(start)).toBe(Date.parse("2026-12-25T18:45:00.000Z"));
    expect(noShowAllowed(start, Date.parse("2026-12-25T18:44:59.000Z"))).toBe(false);
    expect(noShowAllowed(start, Date.parse("2026-12-25T18:45:00.000Z"))).toBe(true);
  });
});

describe("days", () => {
  it("adds days across month and year ends", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2027-03-01", -1)).toBe("2027-02-28");
  });
  it("windows from the tenant's today to the horizon", () => {
    // 22:30 UTC on the 24th is already the 25th in Bucharest (UTC+2)
    const now = Date.parse("2026-12-24T22:30:00Z");
    expect(dayWindow(now, "Europe/Bucharest", 30)).toEqual({
      min: "2026-12-25",
      max: "2027-01-24",
    });
  });
  it("labels a day", () => {
    expect(formatDayLabel("2026-12-25")).toBe("Fri 25 Dec");
  });
  it("formats the wall clock in the zone, midnight as 00:xx", () => {
    expect(formatClock("2026-12-25T18:30:00Z", "Europe/Bucharest")).toBe("20:30");
    expect(formatClock("2026-12-24T22:05:00Z", "Europe/Bucharest")).toBe("00:05");
  });
});

describe("dayTotals", () => {
  it("counts active bookings and their guests only", () => {
    expect(
      dayTotals([
        { status: "booked", party: 4 },
        { status: "seated", party: 2 },
        { status: "requested", party: 7 },
        { status: "cancelled", party: 9 },
        { status: "no_show", party: 3 },
      ]),
    ).toEqual({ bookings: 3, guests: 13 });
  });
});

describe("reservedTimes", () => {
  it("keeps the earliest start per table, formatted in the zone", () => {
    expect(
      reservedTimes(
        [
          { tableId: "a", startsAt: "2026-12-25T19:00:00Z" },
          { tableId: "a", startsAt: "2026-12-25T18:30:00Z" },
          { tableId: "b", startsAt: "2026-12-25T18:45:00Z" },
        ],
        "Europe/Bucharest",
      ),
    ).toEqual({ a: "20:30", b: "20:45" });
  });
});

describe("formatWhen", () => {
  it("joins the local day and the wall clock", () => {
    expect(formatWhen("2026-12-25T18:30:00Z", "Europe/Bucharest")).toBe("Fri 25 Dec, 20:30");
    // 22:30 UTC is already the next local day
    expect(formatWhen("2026-12-25T22:30:00Z", "Europe/Bucharest")).toBe("Sat 26 Dec, 00:30");
  });
});

describe("canEraseGuest (spec 007 AC 6)", () => {
  const NOW = Date.parse("2027-01-10T20:00:00Z");
  const row = (
    status: Parameters<typeof canEraseGuest>[0]["status"],
    endsAt: string,
    erased: string | null = null,
  ) => ({
    status,
    ends_at: endsAt,
    erased_at: erased,
  });
  const past = "2027-01-10T19:00:00Z";
  const future = "2027-02-10T19:00:00Z";

  it.each(["cancelled", "declined", "no_show"] as const)(
    "%s is eligible even when it ends in the future",
    (s) => {
      expect(canEraseGuest(row(s, future), NOW)).toBe(true);
    },
  );
  it.each(["booked", "requested", "seated"] as const)(
    "%s is eligible only once it has ended",
    (s) => {
      expect(canEraseGuest(row(s, past), NOW)).toBe(true);
      expect(canEraseGuest(row(s, future), NOW)).toBe(false);
    },
  );
  it("counts the end instant itself as ended", () => {
    expect(canEraseGuest(row("booked", "2027-01-10T20:00:00Z"), NOW)).toBe(true);
    expect(canEraseGuest(row("booked", "2027-01-10T20:00:01Z"), NOW)).toBe(false);
  });
  it("is never eligible once erased", () => {
    for (const s of ["cancelled", "booked", "seated"] as const) {
      expect(canEraseGuest(row(s, past, "2027-01-10T00:00:00Z"), NOW)).toBe(false);
    }
  });
});
