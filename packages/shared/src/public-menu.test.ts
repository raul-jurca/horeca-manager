import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  ALLERGENS,
  DIETARY,
  allergenSchema,
  dietarySchema,
  menuItemInputSchema,
  menuItemSchema,
  openingHoursSchema,
  tenantProfileSchema,
  tenantPublicSchema,
  timeStringSchema,
  timeToMinutes,
} from "./index";

const id = "10000000-0000-0000-0000-000000000001";
const ts = "2026-01-01T10:00:00.123456+00:00";
const base = { id, tenant_id: id, created_at: ts, updated_at: ts };

const sql = readFileSync(
  new URL("../../../supabase/migrations/20261220000000_public_menu.sql", import.meta.url),
  "utf8",
);
function sqlCodes(constraint: string): string[] {
  const block = sql.slice(sql.indexOf(`add constraint ${constraint}`));
  const list = /array\[([^\]]+)\]/.exec(block)?.[1] ?? "";
  const codes = [...list.matchAll(/'([a-z]+)'/g)].map((m) => m[1]!);
  expect(codes.length).toBeGreaterThan(0);
  return codes;
}

describe("ALLERGENS / DIETARY", () => {
  it("match the SQL check lists, in order", () => {
    expect(ALLERGENS.map((a) => a.code)).toEqual(sqlCodes("menu_items_allergens_valid"));
    expect(DIETARY.map((d) => d.code)).toEqual(sqlCodes("menu_items_dietary_valid"));
  });
  it("has 14 allergens, 3 dietary labels and a label for each", () => {
    expect(ALLERGENS).toHaveLength(14);
    expect(DIETARY).toHaveLength(3);
    for (const x of [...ALLERGENS, ...DIETARY]) expect(x.label.length).toBeGreaterThan(0);
  });
  it("schemas accept known codes only", () => {
    expect(allergenSchema.safeParse("gluten").success).toBe(true);
    expect(allergenSchema.safeParse("kryptonite").success).toBe(false);
    expect(dietarySchema.safeParse("vegan").success).toBe(true);
    expect(dietarySchema.safeParse("keto").success).toBe(false);
  });
});

describe("menu item labels", () => {
  const item = {
    ...base,
    category_id: id,
    name: "Șnițel",
    description: null,
    price_minor: 3800,
    currency: "RON",
    available: true,
    featured: false,
    archived_at: null,
    sort_order: 1,
  };
  it("row requires valid allergens and dietary", () => {
    expect(
      menuItemSchema.safeParse({ ...item, allergens: ["gluten", "eggs"], dietary: ["spicy"] })
        .success,
    ).toBe(true);
    expect(menuItemSchema.safeParse({ ...item, allergens: ["x"], dietary: [] }).success).toBe(
      false,
    );
    expect(menuItemSchema.safeParse({ ...item, allergens: [], dietary: ["x"] }).success).toBe(
      false,
    );
    expect(menuItemSchema.safeParse(item).success).toBe(false);
  });
  it("input defaults both to empty arrays", () => {
    const r = menuItemInputSchema.parse({ category_id: id, name: "Apă", price_minor: 600 });
    expect(r.allergens).toEqual([]);
    expect(r.dietary).toEqual([]);
  });
});

describe("time strings", () => {
  it.each(["00:00", "12:30", "23:59", "18:30:00"])("accepts %s", (t) => {
    expect(timeStringSchema.safeParse(t).success).toBe(true);
  });
  it.each(["24:00", "9:00", "12:60", "noon", ""])("rejects %s", (t) => {
    expect(timeStringSchema.safeParse(t).success).toBe(false);
  });
  it("converts to minutes", () => {
    expect(timeToMinutes("00:00")).toBe(0);
    expect(timeToMinutes("12:30:00")).toBe(750);
    expect(() => timeToMinutes("bad")).toThrow();
  });
});

describe("openingHoursSchema", () => {
  const row = { ...base, weekday: 4, opens_at: "12:00:00", closes_at: "01:00:00" };
  it("accepts a period past midnight", () => {
    expect(openingHoursSchema.safeParse(row).success).toBe(true);
  });
  it("rejects bad weekday, empty period and bad time", () => {
    expect(openingHoursSchema.safeParse({ ...row, weekday: 7 }).success).toBe(false);
    expect(openingHoursSchema.safeParse({ ...row, weekday: -1 }).success).toBe(false);
    expect(openingHoursSchema.safeParse({ ...row, closes_at: "12:00" }).success).toBe(false);
    expect(openingHoursSchema.safeParse({ ...row, opens_at: "noon" }).success).toBe(false);
  });
});

describe("tenantProfileSchema", () => {
  const pub = { id, slug: "bistro", name: "Bistro", timezone: "Europe/Bucharest" };
  const profile = {
    ...pub,
    description: "Desc",
    address: "Strada Lipscani 12",
    phone: "+40 21 555 0101",
    og_image_url: "https://example.com/og.jpg",
  };
  it("keeps tenantPublicSchema working unchanged", () => {
    expect(tenantPublicSchema.safeParse(pub).success).toBe(true);
  });
  it("accepts a full and an empty profile", () => {
    expect(tenantProfileSchema.safeParse(profile).success).toBe(true);
    expect(
      tenantProfileSchema.safeParse({
        ...pub,
        description: null,
        address: null,
        phone: null,
        og_image_url: null,
      }).success,
    ).toBe(true);
  });
  it("mirrors the DB checks", () => {
    expect(
      tenantProfileSchema.safeParse({ ...profile, description: "x".repeat(501) }).success,
    ).toBe(false);
    expect(tenantProfileSchema.safeParse({ ...profile, address: "x".repeat(201) }).success).toBe(
      false,
    );
    expect(tenantProfileSchema.safeParse({ ...profile, phone: "call me" }).success).toBe(false);
    expect(
      tenantProfileSchema.safeParse({ ...profile, og_image_url: "javascript:alert(1)" }).success,
    ).toBe(false);
    expect(
      tenantProfileSchema.safeParse({ ...profile, og_image_url: "http://a.b/" + "x".repeat(500) })
        .success,
    ).toBe(false);
  });
});
