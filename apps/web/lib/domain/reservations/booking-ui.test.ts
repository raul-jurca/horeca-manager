import { describe, expect, it } from "vitest";
import { PHONE_COUNTRIES, normalizePhone, type AvailabilitySlot } from "@repo/shared";
import {
  bookingDays,
  clampParty,
  demoPrefill,
  describeActionError,
  firstInvalid,
  isClosedDay,
  partyState,
  slotView,
  validateBooking,
  type BookingValues,
} from "./booking-ui";

const TZ = "Europe/Bucharest";

describe("bookingDays", () => {
  it("starts with today in the tenant zone and covers the horizon", () => {
    // 2026-12-25 23:30 UTC is already 26 December 01:30 in Bucharest
    const days = bookingDays(Date.parse("2026-12-25T23:30:00Z"), TZ, 14);
    expect(days).toHaveLength(15);
    expect(days[0]).toMatchObject({
      day: "2026-12-26",
      isToday: true,
      weekday: "Sat",
      dayOfMonth: 26,
    });
    expect(days[1]).toMatchObject({ day: "2026-12-27", isToday: false, weekday: "Sun" });
    expect(days[14]?.day).toBe("2027-01-09");
  });
  it("crosses a month and a year", () => {
    const days = bookingDays(Date.parse("2026-12-30T10:00:00Z"), TZ, 3);
    expect(days.map((d) => d.day)).toEqual([
      "2026-12-30",
      "2026-12-31",
      "2027-01-01",
      "2027-01-02",
    ]);
  });
});

describe("partyState / clampParty", () => {
  it("is ok up to the biggest table", () => {
    expect(partyState(8, { biggest_table: 8 })).toEqual({ kind: "ok" });
  });
  it("is too large above it", () => {
    expect(partyState(9, { biggest_table: 8 })).toEqual({ kind: "too_large", biggest: 8 });
  });
  it("has no tables to book", () => {
    expect(partyState(2, { biggest_table: 0 })).toEqual({ kind: "no_tables" });
  });
  it("clamps to 1..max_party", () => {
    expect(clampParty(0, { max_party: 8 })).toBe(1);
    expect(clampParty(20, { max_party: 8 })).toBe(8);
    expect(clampParty(3, { max_party: 8 })).toBe(3);
  });
});

const slot = (over: Partial<AvailabilitySlot>): AvailabilitySlot => ({
  starts_at: "2026-12-27T12:00:00Z",
  local_time: "14:00",
  available: true,
  reason: null,
  ...over,
});

describe("slotView", () => {
  it("is enabled without a reason when available", () => {
    expect(slotView(slot({}))).toMatchObject({ disabled: false, reason: null, time: "14:00" });
  });
  it.each([
    ["past", "Past"],
    ["too_soon", "Too soon"],
    ["closed", "Closed"],
    ["full", "Full"],
  ] as const)("shows the text reason %s", (reason, text) => {
    expect(slotView(slot({ available: false, reason }))).toMatchObject({
      disabled: true,
      reason: text,
    });
  });
});

describe("isClosedDay", () => {
  it("is closed with no times or only closed ones", () => {
    expect(isClosedDay([])).toBe(true);
    expect(isClosedDay([slot({ available: false, reason: "closed" })])).toBe(true);
  });
  it("is open with a full or free time", () => {
    expect(isClosedDay([slot({ available: false, reason: "full" })])).toBe(false);
    expect(isClosedDay([slot({})])).toBe(false);
  });
});

const values: BookingValues = {
  startsAt: "2026-12-27T12:00:00.000Z",
  party: 2,
  name: "Ana",
  phone: "0722 123 456",
  channel: "email",
  email: "ana@example.com",
  note: "",
};

describe("validateBooking", () => {
  it("accepts a complete form and drops a blank note", () => {
    const r = validateBooking(values, "RO");
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.input).toMatchObject({ channel: "email", email: "ana@example.com" });
  });
  it("needs a time, a name, a phone and (for email) an email", () => {
    const r = validateBooking(
      { ...values, startsAt: null, name: " ", phone: "abc", email: "" },
      "RO",
    );
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(Object.keys(r.errors).sort()).toEqual(["email", "name", "phone", "time"]);
      expect(firstInvalid(r.errors)).toBe("time");
    }
  });
  it("does not need an email for the phone channel and sends none", () => {
    const r = validateBooking({ ...values, channel: "phone", email: "stale@example.com" }, "RO");
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.input.email).toBeNull();
  });
  it("rejects a note over 300 characters", () => {
    const r = validateBooking({ ...values, note: "x".repeat(301) }, "RO");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.note).toBeDefined();
  });
});

describe("describeActionError", () => {
  it("refreshes the times and clears the pick when the time was taken", () => {
    const v = describeActionError({ code: "slot_taken", message: "That time was just taken." });
    expect(v).toMatchObject({ refreshTimes: true, clearTime: true, field: null });
  });
  it("puts an invalid phone next to the phone field", () => {
    const v = describeActionError({ code: "invalid_input", message: "x", detail: "phone" });
    expect(v.field).toBe("phone");
    expect(v.message).toMatch(/phone/i);
  });
  it("keeps the server text for limit_reached", () => {
    const v = describeActionError({ code: "limit_reached", message: "Too many bookings" });
    expect(v).toMatchObject({ message: "Too many bookings", field: null, refreshTimes: false });
  });
});

describe("demoPrefill", () => {
  it.each(Object.keys(PHONE_COUNTRIES))("gives a valid phone for %s", (country) => {
    const p = demoPrefill(country, Math.random);
    expect(normalizePhone(p.phone, country).ok).toBe(true);
    expect(p.name).toMatch(/Demo$/);
  });
  it("uses a fictional example.com email, different each time", () => {
    const a = demoPrefill("RO");
    const b = demoPrefill("RO");
    expect(a.email).toMatch(/^guest-\d+@example\.com$/);
    expect(a.email).not.toBe(b.email);
  });
});
