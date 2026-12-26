import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { BillingPeriod, BillingState } from "@repo/shared";
import {
  anchorLabel,
  anchorOf,
  billingBadge,
  billingState,
  daysBetween,
  nextBillingDate,
  todayIn,
} from "./billing";

// The one case table of the TypeScript and the SQL twins (spec 009 amendment 3, AC 3): a Vitest check in
// packages/shared keeps 026_billing.test.sql equal to this file.
const cases = JSON.parse(
  readFileSync(
    new URL("../../../../../packages/shared/src/billing-cases.json", import.meta.url),
    "utf8",
  ),
) as {
  nextBillingDate: {
    name: string;
    from: string;
    period: BillingPeriod;
    anchor: number;
    expected: string;
  }[];
  billingState: {
    name: string;
    today: string;
    complimentary: boolean;
    next_billing_on: string | null;
    state: BillingState;
    days: number | null;
  }[];
};

describe("nextBillingDate (shared case table)", () => {
  it("has cases to run", () => {
    expect(cases.nextBillingDate.length).toBeGreaterThan(10);
  });
  it.each(cases.nextBillingDate)("$name", ({ from, period, anchor, expected }) => {
    expect(nextBillingDate(from, period, anchor)).toBe(expected);
  });

  it("three monthly presses from 31 Jan give 28 Feb, 31 Mar and 30 Apr, and never drift", () => {
    const one = nextBillingDate("2027-01-31", "monthly", 31);
    const two = nextBillingDate(one, "monthly", 31);
    const three = nextBillingDate(two, "monthly", 31);
    expect([one, two, three]).toEqual(["2027-02-28", "2027-03-31", "2027-04-30"]);
  });
  it("rejects a bad date or anchor instead of guessing", () => {
    expect(() => nextBillingDate("2027-02-30", "monthly", 15)).toThrow(RangeError);
    expect(() => nextBillingDate("27-01-01", "monthly", 15)).toThrow(RangeError);
    expect(() => nextBillingDate("2027-01-01", "monthly", 0)).toThrow(RangeError);
    expect(() => nextBillingDate("2027-01-01", "monthly", 32)).toThrow(RangeError);
    expect(() => nextBillingDate("2027-01-01", "monthly", 1.5)).toThrow(RangeError);
  });
});

describe("billingState (shared case table)", () => {
  it("covers 0, 1, 7 and 8 days ahead and overdue by 1 day", () => {
    const days = cases.billingState.map((c) => c.days);
    for (const n of [0, 1, 7, 8]) expect(days).toContain(n);
    expect(cases.billingState.some((c) => c.state === "overdue" && c.days === 1)).toBe(true);
  });
  it.each(cases.billingState)("$name", (c) => {
    expect(billingState(c.today, c)).toEqual({ state: c.state, days: c.days });
  });
});

describe("daysBetween, anchorOf, anchorLabel", () => {
  it("counts whole days across month, year and leap days", () => {
    expect(daysBetween("2027-03-10", "2027-03-10")).toBe(0);
    expect(daysBetween("2026-12-31", "2027-01-01")).toBe(1);
    expect(daysBetween("2028-02-28", "2028-03-01")).toBe(2);
    expect(daysBetween("2027-03-10", "2027-03-09")).toBe(-1);
  });
  it("takes the anchor from the typed date", () => {
    expect(anchorOf("2027-01-31")).toBe(31);
    expect(anchorOf("2027-02-01")).toBe(1);
    expect(anchorLabel(31)).toBe("Bills on day 31");
  });
});

describe("todayIn", () => {
  it("is the tenant's own local day, not the server's", () => {
    // 22:30 UTC on 31 Dec is already 1 Jan in Bucharest (UTC+2) and still 31 Dec in New York.
    const now = new Date("2026-12-31T22:30:00Z");
    expect(todayIn("Europe/Bucharest", now)).toBe("2027-01-01");
    expect(todayIn("America/New_York", now)).toBe("2026-12-31");
    expect(todayIn("UTC", now)).toBe("2026-12-31");
  });
});

describe("billingBadge (the wording is fixed by the spec)", () => {
  it.each([
    ["due_soon", 0, "Due today"],
    ["due_soon", 1, "Due tomorrow"],
    ["due_soon", 2, "Due in 2 days"],
    ["due_soon", 7, "Due in 7 days"],
    ["overdue", 1, "Overdue by 1 day"],
    ["overdue", 9, "Overdue by 9 days"],
    ["complimentary", null, "Complimentary"],
    ["not_set", null, "Billing not set"],
  ] as const)("%s with %s days reads %s", (state, days, label) => {
    expect(billingBadge(state, days)?.label).toBe(label);
  });
  it("shows no badge when all is well", () => {
    expect(billingBadge("ok", 20)).toBeNull();
  });
});
