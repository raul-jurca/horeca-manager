import { describe, expect, it } from "vitest";
import {
  STATS_RANGE_MAX_DAYS,
  statsDayInputSchema,
  statsDayResultSchema,
  statsRangeInputSchema,
  statsRangeResultSchema,
  type StatsDayArgs,
  type StatsRangeArgs,
} from "./index";

// Shapes as `stats_day` / `stats_range` return them (supabase/tests/023_stats.test.sql asserts the same keys).
const dayResult = {
  day: "2027-03-10",
  computed_at: "2027-03-10T21:05:00.123456+00:00",
  timezone: "UTC",
  tables_occupied: 1,
  tables_total: 2,
  currencies: [
    {
      currency: "RON",
      revenue_minor: 15500,
      tips_minor: 600,
      bills: 4,
      covers: 10,
      avg_bill_minor: 3875,
      avg_per_cover_minor: 1550,
      hours: [{ hour: 19, revenue_minor: 6000, tips_minor: 500, bills: 1 }],
      top_items: [{ name: "Beer", quantity: 5 }],
    },
  ],
};

describe("stats schemas", () => {
  it("parses a day result and refuses an extra key (aggregates only)", () => {
    expect(statsDayResultSchema.parse(dayResult)).toEqual(dayResult);
    expect(() =>
      statsDayResultSchema.parse({
        ...dayResult,
        currencies: [{ ...dayResult.currencies[0], order_id: "x" }],
      }),
    ).toThrow();
  });

  it("accepts a day without bills", () => {
    expect(statsDayResultSchema.parse({ ...dayResult, currencies: [] }).currencies).toEqual([]);
  });

  it("parses a range result", () => {
    const figures = {
      revenue_minor: 17500,
      tips_minor: 600,
      bills: 6,
      covers: 14,
      avg_bill_minor: 2917,
      avg_per_cover_minor: 1250,
    };
    const range = {
      from: "2027-03-10",
      to: "2027-03-11",
      computed_at: "2027-03-11T10:00:00+00:00",
      timezone: "UTC",
      currencies: [
        {
          currency: "RON",
          totals: figures,
          days: [{ day: "2027-03-10", ...figures }],
          top_items: [],
        },
      ],
    };
    expect(statsRangeResultSchema.parse(range)).toEqual(range);
  });

  it("validates the inputs like the database", () => {
    expect(statsDayInputSchema.safeParse({ day: "2027-03-10" }).success).toBe(true);
    expect(statsDayInputSchema.safeParse({ day: "2027-02-30" }).success).toBe(false);
    expect(statsDayInputSchema.safeParse({ day: "10/03/2027" }).success).toBe(false);
    expect(statsRangeInputSchema.safeParse({ from: "2027-03-01", to: "2027-03-31" }).success).toBe(
      true,
    );
    expect(STATS_RANGE_MAX_DAYS).toBe(31);
    expect(statsRangeInputSchema.safeParse({ from: "2027-03-01", to: "2027-04-01" }).success).toBe(
      false,
    );
    expect(statsRangeInputSchema.safeParse({ from: "2027-03-05", to: "2027-03-01" }).success).toBe(
      false,
    );
  });

  it("keeps the RPC argument names of the generated types", () => {
    const day: StatsDayArgs = { p_tenant_id: "t", p_day: "2027-03-10" };
    const range: StatsRangeArgs = { p_tenant_id: "t", p_from: "2027-03-10", p_to: "2027-03-11" };
    expect(Object.keys(day)).toEqual(["p_tenant_id", "p_day"]);
    expect(Object.keys(range)).toEqual(["p_tenant_id", "p_from", "p_to"]);
  });
});
