import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  HOURS_MAX_ROWS,
  MANAGE_ERROR_CODES,
  MAX_PRICE_MINOR,
  PHONE_COUNTRIES,
  COUNTRY_CODES,
  deleteItemResultSchema,
  hoursRowInputSchema,
  menuItemSchema,
  moneyDisplayInputSchema,
  profileInputSchema,
  replaceHoursInputSchema,
  setItemFeaturedSchema,
  upsertCategoryInputSchema,
  upsertItemInputSchema,
} from "./index";

const migrationsDir = new URL("../../../supabase/migrations/", import.meta.url);
const sql = readdirSync(migrationsDir)
  .filter((f) => f >= "20270107000000" && f.endsWith(".sql"))
  .sort()
  .map((f) => readFileSync(new URL(f, migrationsDir), "utf8"))
  .join("\n");
const id = "11111111-0000-0000-0000-000000000001";

describe("settings and menu: parity with the migrations", () => {
  it("the error codes of 006b exist", () => {
    expect(MANAGE_ERROR_CODES.hours_overlap).toBe("MG001");
    expect(MANAGE_ERROR_CODES.category_not_empty).toBe("MG002");
    expect(MANAGE_ERROR_CODES.timezone_blocked).toBe("MG008");
  });
  it("the price ceiling and the hours row cap match the SQL", () => {
    expect(sql).toContain(`price_minor <= ${MAX_PRICE_MINOR}`);
    expect(sql).toContain(`jsonb_array_length(p_rows) > ${HOURS_MAX_ROWS}`);
    expect(sql).toContain(`p_price_minor not between 0 and ${MAX_PRICE_MINOR}`);
  });
  it("the countries are the 16 of the phone table", () => {
    expect([...COUNTRY_CODES].sort()).toEqual(Object.keys(PHONE_COUNTRIES).sort());
    expect(COUNTRY_CODES).toHaveLength(16);
  });
  it("the definers of the part exist with the names of the plan", () => {
    for (const fn of [
      "manage_update_profile",
      "manage_get_profile",
      "manage_set_item_featured",
      "set_tenant_money_display",
      "manage_replace_hours",
      "manage_upsert_category",
      "manage_move_category",
      "manage_delete_category",
      "manage_upsert_item",
      "manage_move_item",
      "manage_delete_item",
    ]) {
      expect(sql).toContain(`create function public.${fn}(`);
    }
  });
});

describe("profileInputSchema", () => {
  it("trims, and turns blank optional fields into null", () => {
    const v = profileInputSchema.parse({
      name: "  Bistro ",
      description: " ",
      address: "",
      phone: "",
    });
    expect(v).toMatchObject({ name: "Bistro", description: null, address: null, phone: null });
  });
  it("refuses a long name, a bad phone, an unknown country and a bidi override", () => {
    expect(profileInputSchema.safeParse({ name: "x".repeat(121) }).success).toBe(false);
    expect(profileInputSchema.safeParse({ name: "x", phone: "call me" }).success).toBe(false);
    expect(profileInputSchema.safeParse({ name: "x", country: "XX" }).success).toBe(false);
    expect(profileInputSchema.safeParse({ name: "x\u202ey" }).success).toBe(false);
    expect(profileInputSchema.safeParse({ name: "x", timezone: "Mars/Olympus" }).success).toBe(
      false,
    );
    expect(
      profileInputSchema.safeParse({ name: "x", country: "FR", timezone: "Europe/Paris" }).success,
    ).toBe(true);
  });
});

describe("moneyDisplayInputSchema", () => {
  const ok = {
    symbol: "€",
    position: "prefix",
    space: true,
    decimal_separator: ",",
    thousands_separator: ".",
  };
  it("accepts the editor's choices", () => {
    expect(moneyDisplayInputSchema.safeParse(ok).success).toBe(true);
    expect(moneyDisplayInputSchema.safeParse({ ...ok, thousands_separator: "" }).success).toBe(
      true,
    );
    expect(
      moneyDisplayInputSchema.safeParse({ ...ok, thousands_separator: "\u00a0" }).success,
    ).toBe(true);
  });
  it("refuses equal separators, a long symbol and unknown values", () => {
    expect(moneyDisplayInputSchema.safeParse({ ...ok, thousands_separator: "," }).success).toBe(
      false,
    );
    expect(moneyDisplayInputSchema.safeParse({ ...ok, symbol: "123456789" }).success).toBe(false);
    expect(moneyDisplayInputSchema.safeParse({ ...ok, symbol: "  " }).success).toBe(false);
    expect(moneyDisplayInputSchema.safeParse({ ...ok, position: "left" }).success).toBe(false);
    expect(moneyDisplayInputSchema.safeParse({ ...ok, decimal_separator: ";" }).success).toBe(
      false,
    );
  });
});

describe("hours input", () => {
  it("takes 15-minute steps, 00:00 as a closing time, and an overnight row", () => {
    expect(
      hoursRowInputSchema.safeParse({ weekday: 4, opens_at: "18:00", closes_at: "02:00" }).success,
    ).toBe(true);
    expect(
      hoursRowInputSchema.safeParse({ weekday: 0, opens_at: "12:00", closes_at: "00:00" }).success,
    ).toBe(true);
  });
  it("refuses 24:00, odd minutes, equal times and weekday 7", () => {
    expect(
      hoursRowInputSchema.safeParse({ weekday: 0, opens_at: "10:00", closes_at: "24:00" }).success,
    ).toBe(false);
    expect(
      hoursRowInputSchema.safeParse({ weekday: 0, opens_at: "10:10", closes_at: "12:00" }).success,
    ).toBe(false);
    expect(
      hoursRowInputSchema.safeParse({ weekday: 0, opens_at: "10:00", closes_at: "10:00" }).success,
    ).toBe(false);
    expect(
      hoursRowInputSchema.safeParse({ weekday: 7, opens_at: "10:00", closes_at: "12:00" }).success,
    ).toBe(false);
  });
  it("an empty week is allowed, and the row count is capped", () => {
    expect(replaceHoursInputSchema.safeParse({ rows: [] }).success).toBe(true);
    const row = { weekday: 0, opens_at: "10:00", closes_at: "11:00" };
    expect(
      replaceHoursInputSchema.safeParse({ rows: Array(HOURS_MAX_ROWS + 1).fill(row) }).success,
    ).toBe(false);
  });
});

describe("setItemFeaturedSchema", () => {
  it("takes an item id and a boolean", () => {
    expect(setItemFeaturedSchema.safeParse({ item_id: id, featured: true }).success).toBe(true);
    expect(setItemFeaturedSchema.safeParse({ item_id: id, featured: null }).success).toBe(false);
    expect(setItemFeaturedSchema.safeParse({ item_id: "x", featured: true }).success).toBe(false);
  });
});

describe("menu input", () => {
  it("a category needs a name and a station", () => {
    expect(
      upsertCategoryInputSchema.safeParse({ category_id: null, name: " ", station: "bar" }).success,
    ).toBe(false);
    expect(
      upsertCategoryInputSchema.safeParse({ category_id: null, name: "Wine", station: "patio" })
        .success,
    ).toBe(false);
    expect(
      upsertCategoryInputSchema.safeParse({ category_id: null, name: "Wine", station: "bar" })
        .success,
    ).toBe(true);
  });
  it("an item: price 0 to the maximum, no currency, labels default to none", () => {
    const base = { item_id: null, category_id: id, name: "Soup" };
    const v = upsertItemInputSchema.parse({ ...base, price_minor: 0 });
    expect(v).toMatchObject({
      allergens: [],
      dietary: [],
      available: null,
      featured: null,
      description: null,
    });
    expect(upsertItemInputSchema.safeParse({ ...base, price_minor: MAX_PRICE_MINOR }).success).toBe(
      true,
    );
    expect(
      upsertItemInputSchema.safeParse({ ...base, price_minor: MAX_PRICE_MINOR + 1 }).success,
    ).toBe(false);
    expect(upsertItemInputSchema.safeParse({ ...base, price_minor: -1 }).success).toBe(false);
    expect(upsertItemInputSchema.safeParse({ ...base, price_minor: 1.5 }).success).toBe(false);
    expect(
      upsertItemInputSchema.safeParse({ ...base, price_minor: 1, allergens: ["kryptonite"] })
        .success,
    ).toBe(false);
  });
  it("the item row carries the star and the archive stamp; delete answers deleted or archived", () => {
    expect(Object.keys(menuItemSchema.shape)).toEqual(
      expect.arrayContaining(["featured", "archived_at"]),
    );
    expect(deleteItemResultSchema.options).toEqual(["deleted", "archived"]);
  });
  it("codes are shared", () => {
    expect(Object.values(MANAGE_ERROR_CODES)).toContain("MG001");
  });
});
