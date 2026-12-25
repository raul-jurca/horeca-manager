import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  FEATURES,
  LOWEST_PLAN_FOR_FEATURE,
  PLAN_CODES,
  PLAN_ERROR_CODES,
  PLAN_LIMITS,
  PLAN_NAMES,
  lowestPlanFor,
  memberContextSchema,
  planIncludes,
  tenantWithPlanSchema,
} from "./index";

const sql = readFileSync(
  new URL("../../../supabase/migrations/20261226000000_plans_and_demo_tenant.sql", import.meta.url),
  "utf8",
);

describe("plans", () => {
  it("lists the plans in the migration, in tier order", () => {
    const rows = [...sql.matchAll(/\('(\w+)', '[A-Z]\w*', \d\)/g)].map((m) => m[1]);
    expect(rows).toEqual([...PLAN_CODES]);
    expect(PLAN_NAMES).toEqual({ menu: "Menu", service: "Service", full: "Full" });
  });

  it("lists the feature keys of the migration check constraint", () => {
    const check = /feature in \(([^)]*)\)/.exec(sql)![1]!;
    const keys = [...check.matchAll(/'(\w+)'/g)].map((m) => m[1]);
    expect(keys).toEqual([...FEATURES]);
  });

  it("maps every feature to the lowest plan that has it, as the migration inserts it", () => {
    const values = /join \(values\s*([\s\S]*?)\) as f\(feature, lowest_plan\)/.exec(sql)![1]!;
    const pairs = [...values.matchAll(/\('(\w+)', '(\w+)'\)/g)].map((m) => [m[1], m[2]]);
    expect(Object.fromEntries(pairs)).toEqual(LOWEST_PLAN_FOR_FEATURE);
  });

  it("answers lowestPlanFor and planIncludes by tier", () => {
    expect(lowestPlanFor("pos")).toBe("service");
    expect(lowestPlanFor("kds")).toBe("service");
    expect(lowestPlanFor("queue")).toBe("full");
    expect(lowestPlanFor("public_page")).toBe("menu");
    expect(planIncludes("menu", "pos")).toBe(false);
    expect(planIncludes("service", "pos")).toBe(true);
    expect(planIncludes("service", "reservations")).toBe(false);
    expect(planIncludes("full", "floor_extras")).toBe(true);
    for (const f of FEATURES) expect(planIncludes("full", f)).toBe(true);
  });

  it("keeps the limits of the approved tiers", () => {
    expect(PLAN_LIMITS).toEqual({
      menu: { max_staff: 3, max_areas: 1 },
      service: { max_staff: 15, max_areas: 3 },
      full: { max_staff: null, max_areas: null },
    });
  });

  it("keeps the limits of the migration", () => {
    expect(sql).toContain("case p.code when 'menu' then 3 when 'service' then 15 end");
    expect(sql).toContain("case p.code when 'menu' then 1 when 'service' then 3 end");
  });

  it("matches the error codes in the migration header", () => {
    const pairs = [...sql.matchAll(/^--\s+(\w+)\s+(PL\d{3})\s/gm)].map((m) => [m[1], m[2]]);
    expect(Object.fromEntries(pairs)).toEqual(PLAN_ERROR_CODES);
  });

  it("parses a member context and a tenant with its plan", () => {
    expect(
      memberContextSchema.parse({
        role: "waiter",
        display_name: "Ana Pop",
        plan_code: "menu",
        features: ["public_page"],
      }),
    ).toBeTruthy();
    expect(
      memberContextSchema.safeParse({ role: "waiter", plan_code: "gold", features: [] }).success,
    ).toBe(false);
    expect(
      memberContextSchema.safeParse({ role: "waiter", plan_code: "menu", features: ["nope"] })
        .success,
    ).toBe(false);
    const t = {
      id: "10000000-0000-0000-0000-000000000001",
      slug: "bistro",
      name: "Bistro",
      timezone: "Europe/Bucharest",
      is_demo: true,
      plan_code: "full",
    };
    expect(tenantWithPlanSchema.parse(t)).toEqual(t);
    expect(tenantWithPlanSchema.safeParse({ ...t, plan_code: "gold" }).success).toBe(false);
    expect(tenantWithPlanSchema.safeParse({ ...t, is_demo: undefined }).success).toBe(false);
  });
});

describe("memberContextSchema roles", () => {
  it("accepts every role of the database enum, kitchen included", () => {
    for (const role of ["owner", "manager", "waiter", "host", "kitchen"]) {
      expect(
        memberContextSchema.safeParse({ role, display_name: "x", plan_code: "full", features: [] })
          .success,
      ).toBe(true);
    }
    expect(
      memberContextSchema.safeParse({
        role: "chef",
        display_name: "x",
        plan_code: "full",
        features: [],
      }).success,
    ).toBe(false);
  });
});
