import { describe, expect, it } from "vitest";
import {
  activityOf,
  addRevenue,
  parseUsageDays,
  platformTotals,
  rankActivity,
  revenueEntries,
  staffLine,
  type UsageRowLike,
} from "./admin-usage";

let n = 0;
function row(over: Partial<UsageRowLike> = {}): UsageRowLike {
  n += 1;
  return {
    tenant_id: `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`,
    created_at: `2027-01-${String(n % 28 || 1).padStart(2, "0")}T10:00:00Z`,
    is_demo: false,
    active: true,
    complimentary: false,
    billing_state: "ok",
    orders: 0,
    reservations: 0,
    queue_joins: 0,
    revenue: {},
    ...over,
  };
}

describe("activityOf", () => {
  it("adds orders, reservations and queue joins", () => {
    expect(activityOf({ orders: 2, reservations: 3, queue_joins: 4 })).toBe(9);
  });
});

describe("addRevenue", () => {
  it("sums per currency and never across currencies", () => {
    expect(addRevenue({ RON: 100, EUR: 5 }, { RON: 50, USD: 7 })).toEqual({
      RON: 150,
      EUR: 5,
      USD: 7,
    });
  });
  it("does not change its inputs", () => {
    const a = { RON: 1 };
    addRevenue(a, { RON: 2 });
    expect(a).toEqual({ RON: 1 });
  });
});

describe("revenueEntries", () => {
  it("orders the codes alphabetically", () => {
    expect(revenueEntries({ RON: 1, EUR: 2 })).toEqual([
      ["EUR", 2],
      ["RON", 1],
    ]);
  });
});

describe("platformTotals", () => {
  it("is all zero without rows", () => {
    expect(platformTotals([])).toEqual({
      restaurants: 0,
      active: 0,
      deactivated: 0,
      complimentary: 0,
      overdue: 0,
      orders: 0,
      reservations: 0,
      queueJoins: 0,
      revenue: {},
    });
  });

  it("counts restaurants by state and sums activity and revenue per currency", () => {
    const totals = platformTotals([
      row({ orders: 2, reservations: 1, queue_joins: 3, revenue: { RON: 1000 } }),
      row({ orders: 1, revenue: { RON: 500, EUR: 20 } }),
      row({ active: false, complimentary: true, billing_state: "complimentary" }),
      row({ billing_state: "overdue", queue_joins: 4 }),
    ]);
    expect(totals).toEqual({
      restaurants: 4,
      active: 3,
      deactivated: 1,
      complimentary: 1,
      overdue: 1,
      orders: 3,
      reservations: 1,
      queueJoins: 7,
      revenue: { RON: 1500, EUR: 20 },
    });
  });
});

describe("rankActivity", () => {
  it("lists the most active first and the least active first", () => {
    const rows = [row({ orders: 5 }), row({ orders: 1 }), row({ reservations: 9 })];
    const { most, least } = rankActivity(rows, 2);
    expect(most.map(activityOf)).toEqual([9, 5]);
    expect(least.map(activityOf)).toEqual([1, 5]);
  });

  it("breaks ties with the oldest restaurant first, in both lists", () => {
    const young = row({ orders: 3, created_at: "2027-03-01T00:00:00Z" });
    const old = row({ orders: 3, created_at: "2027-01-01T00:00:00Z" });
    const mid = row({ orders: 3, created_at: "2027-02-01T00:00:00Z" });
    const { most, least } = rankActivity([young, old, mid]);
    expect(most).toEqual([old, mid, young]);
    expect(least).toEqual([old, mid, young]);
  });

  it("breaks a tie on the same instant by id, so the order is stable", () => {
    const a = row({ created_at: "2027-01-01T00:00:00Z" });
    const b = row({ created_at: "2027-01-01T00:00:00Z" });
    expect(rankActivity([b, a]).most).toEqual([a, b]);
  });

  it("leaves out the demo and deactivated restaurants", () => {
    const live = row({ orders: 1 });
    const { most, least } = rankActivity([
      row({ orders: 99, is_demo: true }),
      row({ orders: 50, active: false }),
      live,
    ]);
    expect(most).toEqual([live]);
    expect(least).toEqual([live]);
  });

  it("puts a restaurant with no activity among the least active", () => {
    const quiet = row();
    const busy = Array.from({ length: 6 }, (_, i) => row({ orders: i + 1 }));
    const { least } = rankActivity([...busy, quiet]);
    expect(least[0]).toBe(quiet);
    expect(least).toHaveLength(5);
  });

  it("returns empty lists without eligible restaurants", () => {
    expect(rankActivity([row({ is_demo: true })])).toEqual({ most: [], least: [] });
  });
});

describe("parseUsageDays", () => {
  it.each([
    ["7", 7],
    ["30", 30],
    ["90", 90],
    ["45", 30],
    [undefined, 30],
    [["90", "7"], 90],
    ["", 30],
  ] as const)("%j -> %d", (raw, days) => {
    expect(parseUsageDays(raw as string | string[] | undefined)).toBe(days);
  });
});

describe("staffLine", () => {
  it("reads '3 of 5' or '3 (no limit)'", () => {
    expect(staffLine(3, 5)).toBe("3 of 5");
    expect(staffLine(3, null)).toBe("3 (no limit)");
    expect(staffLine(0, 0)).toBe("0 of 0");
  });
});
