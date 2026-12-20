import { describe, expect, it } from "vitest";
import { getOpeningStatus, groupHoursByWeekday, type HoursPeriod } from "./opening-status";

const TZ = "Europe/Bucharest";
const p = (weekday: number, opens_at: string, closes_at: string): HoursPeriod => ({
  weekday,
  opens_at,
  closes_at,
});
const at = (iso: string) => new Date(iso);
const iso = (d: Date | null) => d?.toISOString() ?? null;

// 2026-06-01 is a Monday; Bucharest is UTC+3 in summer (EEST), UTC+2 in winter (EET).
describe("getOpeningStatus", () => {
  it("is open inside a period and reports the closing time", () => {
    const s = getOpeningStatus([p(0, "12:00", "22:00")], TZ, at("2026-06-01T10:00:00Z")); // 13:00 local
    expect(s).toEqual({ open: true, changesAt: at("2026-06-01T19:00:00Z"), today: 0 });
  });

  it("is closed before opening and reports the opening time", () => {
    const s = getOpeningStatus([p(0, "12:00", "22:00")], TZ, at("2026-06-01T06:00:00Z")); // 09:00
    expect(s).toEqual({ open: false, changesAt: at("2026-06-01T09:00:00Z"), today: 0 });
  });

  it("treats opening as inclusive and closing as exclusive", () => {
    const hours = [p(0, "12:00", "22:00")];
    expect(getOpeningStatus(hours, TZ, at("2026-06-01T09:00:00Z")).open).toBe(true);
    expect(getOpeningStatus(hours, TZ, at("2026-06-01T19:00:00Z")).open).toBe(false);
  });

  it("accepts HH:MM:SS times from the database", () => {
    const s = getOpeningStatus([p(0, "12:00:00", "22:00:00")], TZ, at("2026-06-01T10:00:00Z"));
    expect(s.open).toBe(true);
  });

  it("returns closed with no changesAt when there are no hours", () => {
    expect(getOpeningStatus([], TZ, at("2026-06-01T10:00:00Z"))).toEqual({
      open: false,
      changesAt: null,
      today: 0,
    });
  });

  it("is open after midnight for a period that started the previous day", () => {
    const hours = [p(4, "12:00", "01:00")]; // Friday 12:00-01:00
    const s = getOpeningStatus(hours, TZ, at("2026-06-05T21:30:00Z")); // Sat 00:30 local
    expect(s).toEqual({ open: true, changesAt: at("2026-06-05T22:00:00Z"), today: 5 });
    expect(getOpeningStatus(hours, TZ, at("2026-06-05T22:00:00Z")).open).toBe(false); // Sat 01:00
  });

  it("wraps a Sunday late-night period into Monday", () => {
    const s = getOpeningStatus([p(6, "20:00", "02:00")], TZ, at("2026-05-31T22:00:00Z")); // Mon 01:00
    expect(s).toEqual({ open: true, changesAt: at("2026-05-31T23:00:00Z"), today: 0 });
  });

  it("handles split shifts", () => {
    const hours = [p(0, "18:00", "23:00"), p(0, "12:00", "15:00")]; // unsorted on purpose
    const between = getOpeningStatus(hours, TZ, at("2026-06-01T13:00:00Z")); // 16:00
    expect(between).toEqual({ open: false, changesAt: at("2026-06-01T15:00:00Z"), today: 0 });
    const lunch = getOpeningStatus(hours, TZ, at("2026-06-01T10:00:00Z")); // 13:00
    expect(iso(lunch.changesAt)).toBe("2026-06-01T12:00:00.000Z");
  });

  it("joins periods that touch at midnight into one stretch", () => {
    const hours = [p(0, "12:00", "00:00"), p(1, "00:00", "02:00")];
    const s = getOpeningStatus(hours, TZ, at("2026-06-01T20:00:00Z")); // Mon 23:00
    expect(s.open).toBe(true);
    expect(iso(s.changesAt)).toBe("2026-06-01T23:00:00.000Z"); // Tue 02:00
  });

  it("skips closed days to find the next opening", () => {
    const hours = [p(0, "12:00", "22:00"), p(2, "12:00", "22:00")]; // Mon, Wed
    const s = getOpeningStatus(hours, TZ, at("2026-06-01T20:00:00Z")); // Mon 23:00, closed
    expect(s).toEqual({ open: false, changesAt: at("2026-06-03T09:00:00Z"), today: 0 });
  });

  it("finds the next opening on the same weekday next week", () => {
    const s = getOpeningStatus([p(0, "12:00", "22:00")], TZ, at("2026-06-01T20:00:00Z"));
    expect(iso(s.changesAt)).toBe("2026-06-08T09:00:00.000Z");
  });

  it("has no changesAt when open around the clock", () => {
    // opens_at == closes_at is invalid in the DB, so use two touching halves per day
    const all = Array.from({ length: 7 }, (_, d) => d).flatMap((d) => [
      p(d, "00:00", "12:00"),
      p(d, "12:00", "00:00"),
    ]);
    const s = getOpeningStatus(all, TZ, at("2026-06-01T10:00:00Z"));
    expect(s).toEqual({ open: true, changesAt: null, today: 0 });
  });

  it("uses the tenant time zone for the weekday near midnight UTC", () => {
    // Sun 23:30Z is already Monday 02:30 in Bucharest (summer)
    const s = getOpeningStatus([p(0, "12:00", "22:00")], TZ, at("2026-05-31T23:30:00Z"));
    expect(s.today).toBe(0);
    expect(getOpeningStatus([], "UTC", at("2026-05-31T23:30:00Z")).today).toBe(6);
  });

  describe("DST in Europe/Bucharest", () => {
    it("spring forward (Sun 2026-03-29, 03:00 becomes 04:00): closes at 06:00 local", () => {
      const hours = [p(5, "22:00", "06:00")]; // Sat 22:00 - Sun 06:00
      const s = getOpeningStatus(hours, TZ, at("2026-03-29T00:30:00Z")); // Sun 02:30 EET
      expect(s).toEqual({ open: true, changesAt: at("2026-03-29T03:00:00Z"), today: 6 }); // 06:00 EEST
      expect(getOpeningStatus(hours, TZ, at("2026-03-29T03:00:00Z")).open).toBe(false);
    });

    it("spring forward: next opening on the transition day is at local time", () => {
      const hours = [p(6, "10:00", "18:00")];
      const before = getOpeningStatus(hours, TZ, at("2026-03-28T12:00:00Z")); // Sat 14:00 EET
      expect(iso(before.changesAt)).toBe("2026-03-29T07:00:00.000Z"); // Sun 10:00 EEST
      const after = getOpeningStatus(hours, TZ, at("2026-03-29T07:00:00Z"));
      expect(after.open).toBe(true);
      expect(iso(after.changesAt)).toBe("2026-03-29T15:00:00.000Z"); // 18:00 EEST
    });

    it("fall back (Sun 2026-10-25, 04:00 becomes 03:00): closes at 06:00 local", () => {
      const hours = [p(5, "22:00", "06:00")];
      const early = getOpeningStatus(hours, TZ, at("2026-10-24T23:00:00Z")); // Sun 02:00 EEST
      expect(early).toEqual({ open: true, changesAt: at("2026-10-25T04:00:00Z"), today: 6 }); // 06:00 EET
      const late = getOpeningStatus(hours, TZ, at("2026-10-25T02:00:00Z")); // Sun 04:00 EET
      expect(iso(late.changesAt)).toBe("2026-10-25T04:00:00.000Z");
      expect(getOpeningStatus(hours, TZ, at("2026-10-25T04:00:00Z")).open).toBe(false);
    });

    it("fall back: next opening on the transition day is at local time", () => {
      const hours = [p(6, "10:00", "18:00")];
      const before = getOpeningStatus(hours, TZ, at("2026-10-24T12:00:00Z")); // Sat 15:00 EEST
      expect(iso(before.changesAt)).toBe("2026-10-25T08:00:00.000Z"); // Sun 10:00 EET
    });

    it("keeps the weekday right across both transitions", () => {
      expect(getOpeningStatus([], TZ, at("2026-03-28T22:30:00Z")).today).toBe(6); // Sun 00:30 EET
      expect(getOpeningStatus([], TZ, at("2026-10-24T21:30:00Z")).today).toBe(6); // Sun 00:30 EEST
    });
  });
});

describe("groupHoursByWeekday", () => {
  it("returns seven days, Monday first, with periods sorted and trimmed to HH:MM", () => {
    const days = groupHoursByWeekday([
      p(4, "18:00:00", "01:00:00"),
      p(4, "12:00:00", "15:00:00"),
      p(0, "09:00", "17:00"),
    ]);
    expect(days.map((d) => d.weekday)).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(days[0]!.periods).toEqual([{ opensAt: "09:00", closesAt: "17:00" }]);
    expect(days[4]!.periods).toEqual([
      { opensAt: "12:00", closesAt: "15:00" },
      { opensAt: "18:00", closesAt: "01:00" },
    ]);
    expect(days[1]!.periods).toEqual([]);
  });

  it("returns seven closed days for no hours", () => {
    const days = groupHoursByWeekday([]);
    expect(days).toHaveLength(7);
    expect(days.every((d) => d.periods.length === 0)).toBe(true);
  });
});
