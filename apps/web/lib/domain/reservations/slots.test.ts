import { describe, expect, it } from "vitest";
import { PICK_TABLE_CASES, SLOT_CASES } from "./cases";
import { dayNumber, instantsAtLocal, parseLocalDate, timeLabel, weekdayOf } from "./local-time";
import { buildSlots } from "./slots";
import {
  biggestActiveTable,
  checkAbuseLimit,
  pickTable,
  rangesOverlap,
  tableHasOverlap,
  type ContactBooking,
} from "./tables";

describe("buildSlots (shared case table)", () => {
  for (const c of SLOT_CASES) {
    it(c.name, () => {
      const grid = buildSlots(c);
      expect(grid.slots).toHaveLength(c.expected.count);
      expect(grid.tooLarge).toEqual(c.expected.tooLarge);
      for (const p of c.expected.probes) {
        const slot = grid.slots.find((s) => s.time === p.time);
        expect(slot, `slot ${p.time}`).toEqual(p);
      }
      for (const t of c.expected.absent ?? []) {
        expect(
          grid.slots.find((s) => s.time === t),
          `absent ${t}`,
        ).toBeUndefined();
      }
      // sorted, unique, 15-minute wall-clock labels
      const starts = grid.slots.map((s) => Date.parse(s.starts_at));
      expect([...starts].sort((a, b) => a - b)).toEqual(starts);
      expect(new Set(starts).size).toBe(starts.length);
      for (const s of grid.slots) expect(s.available).toBe(s.reason === null);
    });
  }
});

describe("buildSlots (extra rules)", () => {
  const base = SLOT_CASES[4]!;

  it("lists the evening's after-midnight slots under the evening before only", () => {
    const night = SLOT_CASES[0]!;
    const next = buildSlots({ ...night, day: "2027-06-19" });
    expect(next.slots).toHaveLength(0);
  });

  it("supports two rows in one day and drops duplicate starts", () => {
    const grid = buildSlots({
      ...base,
      now: "2027-06-15T00:00:00.000Z",
      openingHours: [
        { weekday: 2, opens_at: "12:00", closes_at: "15:00" },
        { weekday: 2, opens_at: "18:00", closes_at: "22:00" },
        { weekday: 2, opens_at: "14:00", closes_at: "16:00" }, // overlaps the first row
      ],
    });
    const times = grid.slots.map((s) => s.time);
    expect(new Set(times).size).toBe(times.length);
    expect(times[0]).toBe("12:00");
    expect(times).toContain("15:45");
    expect(times).not.toContain("16:00");
    expect(times).toContain("18:00");
  });

  it("a booking may run past the end of its row while the touching row goes on (one open period, AC 7)", () => {
    const duration = base.settings.duration;
    const opened = (rows: { weekday: number; opens_at: string; closes_at: string }[]) =>
      buildSlots({ ...base, now: "2027-06-15T00:00:00.000Z", openingHours: rows }).slots.find(
        (s) => s.time === "14:45",
      )!;
    expect(duration).toBeGreaterThan(15);
    // 12:00-15:00 alone: a 14:45 booking ends after closing
    expect(opened([{ weekday: 2, opens_at: "12:00", closes_at: "15:00" }]).reason).toBe("closed");
    // touching 15:00-23:00: the period goes on until 23:00
    expect(
      opened([
        { weekday: 2, opens_at: "12:00", closes_at: "15:00" },
        { weekday: 2, opens_at: "15:00", closes_at: "23:00" },
      ]).reason,
    ).toBeNull();
    // one minute apart is a gap
    expect(
      opened([
        { weekday: 2, opens_at: "12:00", closes_at: "15:00" },
        { weekday: 2, opens_at: "15:15", closes_at: "23:00" },
      ]).reason,
    ).toBe("closed");
  });

  it("a restaurant open all week never closes: only the duration has to fit", () => {
    const rows = [0, 1, 2, 3, 4, 5, 6].flatMap((weekday) => [
      { weekday, opens_at: "00:00", closes_at: "12:00" },
      { weekday, opens_at: "12:00", closes_at: "00:00" },
    ]);
    const grid = buildSlots({ ...base, now: "2027-06-15T00:00:00.000Z", openingHours: rows });
    const last = grid.slots.find((s) => s.time === "23:45")!;
    expect(last.reason).toBeNull();
  });

  it("uses real minutes for the duration and the tenant's offset", () => {
    const grid = buildSlots({ ...base, settings: { ...base.settings, duration: 45 } });
    const s = grid.slots.find((x) => x.time === "21:15")!;
    expect(s.ends_at).toBe("2027-06-16T19:00:00.000Z");
    expect(s.reason).toBeNull();
  });

  it("decides 'today' by the tenant's local date, not UTC", () => {
    // 22:30Z on 06-15 is already 01:30 on 06-16 in Bucharest
    const grid = buildSlots({ ...base, now: "2027-06-15T22:30:00.000Z", day: "2027-06-16" });
    expect(grid.slots.find((s) => s.time === "10:00")!.reason).toBeNull();
    const yesterday = buildSlots({ ...base, now: "2027-06-15T22:30:00.000Z", day: "2027-06-15" });
    expect(yesterday.slots.every((s) => s.reason === "past" || s.reason === null)).toBe(true);
  });

  it("accepts a Date for now and rejects bad input", () => {
    expect(buildSlots({ ...base, now: new Date(base.now) }).slots).toHaveLength(52);
    expect(() => buildSlots({ ...base, party: 0 })).toThrow(RangeError);
    expect(() => buildSlots({ ...base, party: 1.5 })).toThrow(RangeError);
    expect(() => buildSlots({ ...base, day: "2027-02-30" })).toThrow(RangeError);
    expect(() => buildSlots({ ...base, now: "nope" })).toThrow(RangeError);
  });

  it("a booking on the other table does not block, and an excluded one is ignored by pickTable", () => {
    const booking = {
      id: "r1",
      table_id: "t1",
      starts_at: "2027-06-16T10:00:00.000Z",
      ends_at: "2027-06-16T12:00:00.000Z",
      status: "booked" as const,
    };
    const full = buildSlots({ ...base, bookings: [booking] });
    expect(full.slots.find((s) => s.time === "13:00")!.reason).toBe("full");
    const range = { starts_at: booking.starts_at, ends_at: booking.ends_at };
    expect(pickTable(2, base.tables, [booking], range)).toBeNull();
    expect(pickTable(2, base.tables, [booking], range, "r1")?.id).toBe("t1");
  });
});

describe("pickTable (shared case table)", () => {
  for (const c of PICK_TABLE_CASES) {
    it(c.name, () => {
      expect(pickTable(c.party, c.tables, c.bookings, c.range)?.id ?? null).toBe(c.expected);
    });
  }
});

describe("overlap helpers", () => {
  it("treats ranges as half-open", () => {
    expect(rangesOverlap(0, 10, 10, 20)).toBe(false);
    expect(rangesOverlap(0, 10, 9, 20)).toBe(true);
    expect(rangesOverlap(5, 6, 0, 100)).toBe(true);
  });

  it("tableHasOverlap only counts booked and seated bookings of that table", () => {
    const range = { starts_at: "2027-06-16T16:00:00.000Z", ends_at: "2027-06-16T18:00:00.000Z" };
    const mk = (table_id: string | null, status: "booked" | "requested") => ({
      table_id,
      status,
      starts_at: "2027-06-16T17:00:00.000Z",
      ends_at: "2027-06-16T19:00:00.000Z",
    });
    expect(tableHasOverlap("a", [mk("a", "booked")], range)).toBe(true);
    expect(tableHasOverlap("a", [mk("b", "booked")], range)).toBe(false);
    expect(tableHasOverlap("a", [mk("a", "requested")], range)).toBe(false);
    expect(tableHasOverlap("a", [mk(null, "requested")], range)).toBe(false);
  });

  it("biggestActiveTable ignores inactive tables", () => {
    expect(biggestActiveTable([])).toBe(0);
    expect(
      biggestActiveTable([
        { id: "a", capacity: 12, active: false },
        { id: "b", capacity: 4, active: true },
      ]),
    ).toBe(4);
  });
});

describe("checkAbuseLimit", () => {
  const now = "2027-06-16T09:00:00.000Z";
  const future = "2027-06-17T18:00:00.000Z";
  const past = "2027-06-15T18:00:00.000Z";
  const b = (over: Partial<ContactBooking>): ContactBooking => ({
    phone: "+40721234567",
    email: "a@example.com",
    starts_at: future,
    status: "booked",
    ...over,
  });

  it("allows up to two and refuses the third by phone", () => {
    const contact = { phone: "+40721234567" };
    expect(checkAbuseLimit(contact, [b({})], now)).toEqual({ ok: true });
    expect(checkAbuseLimit(contact, [b({}), b({ status: "requested" })], now)).toEqual({
      ok: false,
      by: "phone",
    });
  });

  it("refuses by email, case-insensitively, even with another phone", () => {
    const rows = [
      b({ phone: "+40700000001" }),
      b({ phone: "+40700000002", email: " A@Example.COM " }),
    ];
    expect(checkAbuseLimit({ phone: "+40799999999", email: "a@EXAMPLE.com" }, rows, now)).toEqual({
      ok: false,
      by: "email",
    });
  });

  it("ignores past, cancelled, declined and no-show bookings and a missing email", () => {
    const rows = [
      b({ starts_at: past }),
      b({ status: "cancelled" }),
      b({ status: "declined" }),
      b({ status: "no_show" }),
      b({ email: null }),
    ];
    expect(checkAbuseLimit({ phone: "+40721234567", email: "a@example.com" }, rows, now)).toEqual({
      ok: true,
    });
    expect(checkAbuseLimit({ phone: "+40721234567", email: null }, rows, new Date(now))).toEqual({
      ok: true,
    });
  });

  it("counts a seated future booking and honours a custom limit", () => {
    expect(checkAbuseLimit({ phone: "+40721234567" }, [b({ status: "seated" })], now, 1)).toEqual({
      ok: false,
      by: "phone",
    });
  });

  it("does not count a booking that starts exactly now", () => {
    expect(checkAbuseLimit({ phone: "+40721234567" }, [b({ starts_at: now })], now, 1)).toEqual({
      ok: true,
    });
  });
});

describe("local-time", () => {
  it("finds no instant for a nonexistent local time and two for a repeated one", () => {
    const spring = parseLocalDate("2027-03-28");
    expect(instantsAtLocal(spring, 3 * 60 + 30, "Europe/Bucharest")).toEqual([]);
    const autumn = parseLocalDate("2027-10-31");
    const twice = instantsAtLocal(autumn, 3 * 60 + 30, "Europe/Bucharest");
    expect(twice.map((t) => new Date(t).toISOString())).toEqual([
      "2027-10-31T00:30:00.000Z",
      "2027-10-31T01:30:00.000Z",
    ]);
  });

  it("rolls minutes past 24 h into the next day", () => {
    const d = parseLocalDate("2027-06-18");
    const [t] = instantsAtLocal(d, 24 * 60 + 30, "Europe/Bucharest");
    expect(new Date(t!).toISOString()).toBe("2027-06-18T21:30:00.000Z");
    expect(timeLabel(24 * 60 + 30)).toBe("00:30");
  });

  it("numbers weekdays from Monday and days continuously", () => {
    expect(weekdayOf(parseLocalDate("2027-06-14"))).toBe(0);
    expect(weekdayOf(parseLocalDate("2027-06-20"))).toBe(6);
    expect(dayNumber(parseLocalDate("2027-03-01")) - dayNumber(parseLocalDate("2027-02-28"))).toBe(
      1,
    );
  });
});
