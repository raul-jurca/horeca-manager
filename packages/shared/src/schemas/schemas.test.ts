import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DECIMAL_SEPARATORS, SYMBOL_POSITIONS, THOUSANDS_SEPARATORS } from "../constants";
import {
  DEFAULT_MONEY_FORMAT,
  currencyCodeSchema,
  tenantMoneyFormatSchema,
  areaSchema,
  demoSignInSchema,
  signInSchema,
  diningTableSchema,
  mapElementSchema,
  menuCategorySchema,
  menuItemInputSchema,
  menuItemSchema,
  tenantMemberSchema,
  tenantPublicSchema,
  tenantRoleSchema,
  tenantSlugSchema,
  timezoneSchema,
} from "./index";

const id = "10000000-0000-0000-0000-000000000001";
const ts = "2026-01-01T10:00:00.123456+00:00";
const base = { id, tenant_id: id, created_at: ts, updated_at: ts };

describe("tenantSlugSchema (parity with DB checks)", () => {
  it.each(["ab", "bistro", "barul-vechi", "a1", "a-b--c", "x".repeat(63), "123"])(
    "accepts %s",
    (s) => {
      expect(tenantSlugSchema.safeParse(s).success).toBe(true);
    },
  );
  it.each([
    ["a", "too short"],
    ["x".repeat(64), "too long"],
    ["-ab", "leading hyphen"],
    ["ab-", "trailing hyphen"],
    ["Bad", "uppercase"],
    ["a_b", "underscore"],
    ["a.b", "dot"],
    ["ab cd", "space"],
    ["", "empty"],
    ["xn--abc", "punycode"],
    ["ab--cd", "double hyphen at 3-4"],
    ["www", "reserved"],
    ["dashboard", "reserved"],
    ["api", "reserved"],
    ["admin", "reserved"],
    ["app", "reserved"],
    ["bistro\n", "trailing newline"],
  ])("rejects %j (%s)", (s) => {
    expect(tenantSlugSchema.safeParse(s).success).toBe(false);
  });
});

describe("timezoneSchema", () => {
  it("accepts IANA zones", () => {
    expect(timezoneSchema.safeParse("Europe/Bucharest").success).toBe(true);
    expect(timezoneSchema.safeParse("UTC").success).toBe(true);
  });
  it("rejects unknown zones", () => {
    expect(timezoneSchema.safeParse("Mars/Olympus").success).toBe(false);
    expect(timezoneSchema.safeParse("").success).toBe(false);
  });
});

describe("tenant schemas", () => {
  it("parses public tenant fields", () => {
    expect(
      tenantPublicSchema.safeParse({
        id,
        slug: "bistro",
        name: "Bistro Central",
        timezone: "Europe/Bucharest",
      }).success,
    ).toBe(true);
  });
  it("rejects a bad slug in a tenant", () => {
    expect(
      tenantPublicSchema.safeParse({ id, slug: "www", name: "x", timezone: "UTC" }).success,
    ).toBe(false);
  });
  it("validates roles", () => {
    for (const r of ["owner", "manager", "waiter", "host"])
      expect(tenantRoleSchema.safeParse(r).success).toBe(true);
    expect(tenantRoleSchema.safeParse("admin").success).toBe(false);
  });
  it("parses a member and rejects an unknown role", () => {
    const member = {
      ...base,
      user_id: id,
      role: "waiter",
      display_name: "Ioana Marin",
      active: true,
      last_seen_at: null,
    };
    expect(tenantMemberSchema.safeParse(member).success).toBe(true);
    expect(tenantMemberSchema.safeParse({ ...member, role: "root" }).success).toBe(false);
  });
  it("requires a display name of 1 to 60 characters", () => {
    const member = {
      ...base,
      user_id: id,
      role: "waiter",
      display_name: "Ioana Marin",
      active: true,
      last_seen_at: null,
    };
    expect(tenantMemberSchema.safeParse({ ...member, display_name: undefined }).success).toBe(
      false,
    );
    expect(tenantMemberSchema.safeParse({ ...member, display_name: "   " }).success).toBe(false);
    expect(tenantMemberSchema.safeParse({ ...member, display_name: "x".repeat(60) }).success).toBe(
      true,
    );
    expect(tenantMemberSchema.safeParse({ ...member, display_name: "x".repeat(61) }).success).toBe(
      false,
    );
  });
});

describe("tenant money format (parity with the tenants checks)", () => {
  const sql = readFileSync(
    new URL(
      "../../../../supabase/migrations/20261227000000_split_payments_money_format.sql",
      import.meta.url,
    ),
    "utf8",
  );
  it("the default is what the columns default to", () => {
    expect(tenantMoneyFormatSchema.safeParse(DEFAULT_MONEY_FORMAT).success).toBe(true);
    expect(sql).toContain("currency text not null default 'RON'");
    expect(sql).toContain("currency_symbol text not null default 'lei'");
    expect(sql).toContain("symbol_position text not null default 'suffix'");
    expect(sql).toContain("symbol_space boolean not null default true");
    expect(sql).toContain("decimal_separator text not null default ','");
    expect(sql).toContain("thousands_separator text not null default '.'");
  });
  it("the lists match the checks", () => {
    expect(sql).toContain(`symbol_position in ('prefix', 'suffix')`);
    expect(sql).toContain(`decimal_separator in (',', '.')`);
    expect(sql).toContain(`thousands_separator in ('.', ',', E'\\u00a0', '')`);
    expect([...SYMBOL_POSITIONS]).toEqual(["prefix", "suffix"]);
    expect([...DECIMAL_SEPARATORS]).toEqual([",", "."]);
    expect([...THOUSANDS_SEPARATORS]).toEqual([".", ",", "\u00a0", ""]);
  });
  it("currency: three upper-case letters", () => {
    expect(currencyCodeSchema.safeParse("EUR").success).toBe(true);
    for (const c of ["eur", "EU", "EURO", "E1R", ""])
      expect(currencyCodeSchema.safeParse(c).success).toBe(false);
  });
  const ok = DEFAULT_MONEY_FORMAT;
  it("symbol: 1 to 8 characters, not blank", () => {
    expect(tenantMoneyFormatSchema.safeParse({ ...ok, currency_symbol: "€" }).success).toBe(true);
    expect(tenantMoneyFormatSchema.safeParse({ ...ok, currency_symbol: "12345678" }).success).toBe(
      true,
    );
    for (const currency_symbol of ["", "   ", "123456789"])
      expect(tenantMoneyFormatSchema.safeParse({ ...ok, currency_symbol }).success).toBe(false);
  });
  it("separators: allowed values, and they differ", () => {
    expect(
      tenantMoneyFormatSchema.safeParse({ ...ok, decimal_separator: ".", thousands_separator: "," })
        .success,
    ).toBe(true);
    expect(
      tenantMoneyFormatSchema.safeParse({ ...ok, decimal_separator: ".", thousands_separator: "" })
        .success,
    ).toBe(true);
    expect(
      tenantMoneyFormatSchema.safeParse({ ...ok, thousands_separator: "\u00a0" }).success,
    ).toBe(true);
    expect(tenantMoneyFormatSchema.safeParse({ ...ok, thousands_separator: " " }).success).toBe(
      false,
    );
    expect(tenantMoneyFormatSchema.safeParse({ ...ok, decimal_separator: ";" }).success).toBe(
      false,
    );
    expect(tenantMoneyFormatSchema.safeParse({ ...ok, thousands_separator: "," }).success).toBe(
      false,
    );
    expect(tenantMoneyFormatSchema.safeParse({ ...ok, symbol_position: "middle" }).success).toBe(
      false,
    );
  });
});

describe("floor schemas", () => {
  it("area: valid, blank name, 121-char name", () => {
    const ok = { ...base, name: "Salon", sort_order: 1, grid_width: 20, grid_height: 14 };
    expect(areaSchema.safeParse(ok).success).toBe(true);
    expect(areaSchema.safeParse({ ...ok, name: "   " }).success).toBe(false);
    expect(areaSchema.safeParse({ ...ok, name: "x".repeat(121) }).success).toBe(false);
    expect(areaSchema.safeParse({ ...ok, name: "x".repeat(120) }).success).toBe(true);
  });
  it("area: canvas size 4-200", () => {
    const ok = { ...base, name: "Salon", sort_order: 1, grid_width: 4, grid_height: 200 };
    expect(areaSchema.safeParse(ok).success).toBe(true);
    expect(areaSchema.safeParse({ ...ok, grid_width: 3 }).success).toBe(false);
    expect(areaSchema.safeParse({ ...ok, grid_height: 201 }).success).toBe(false);
  });
  it("dining table: seats, label, positions", () => {
    const ok = {
      ...base,
      area_id: id,
      label: "S1",
      seats: 4,
      pos_x: 0,
      pos_y: 0,
      shape: "square",
      width: 2,
      height: 2,
      archived_at: null,
    };
    expect(diningTableSchema.safeParse(ok).success).toBe(true);
    expect(diningTableSchema.safeParse({ ...ok, seats: 0 }).success).toBe(false);
    expect(diningTableSchema.safeParse({ ...ok, seats: 2.5 }).success).toBe(false);
    expect(diningTableSchema.safeParse({ ...ok, label: "x".repeat(41) }).success).toBe(false);
    expect(diningTableSchema.safeParse({ ...ok, label: "x".repeat(40) }).success).toBe(true);
    expect(diningTableSchema.safeParse({ ...ok, pos_x: 1.5 }).success).toBe(false);
  });
  it("dining table: an archived table may have lost its area", () => {
    const archived = {
      ...base,
      area_id: null,
      label: "S7",
      seats: 4,
      pos_x: 0,
      pos_y: 0,
      shape: "square",
      width: 2,
      height: 2,
      archived_at: "2026-11-25T09:00:00+00:00",
    };
    expect(diningTableSchema.safeParse(archived).success).toBe(true);
  });
  it("dining table: shape and size", () => {
    const ok = {
      ...base,
      area_id: id,
      label: "B1",
      seats: 1,
      pos_x: 0,
      pos_y: 0,
      shape: "stool",
      width: 1,
      height: 1,
      archived_at: null,
    };
    expect(diningTableSchema.safeParse(ok).success).toBe(true);
    expect(diningTableSchema.safeParse({ ...ok, shape: "rectangle", width: 4 }).success).toBe(true);
    expect(diningTableSchema.safeParse({ ...ok, shape: "round" }).success).toBe(false);
    expect(diningTableSchema.safeParse({ ...ok, width: 0 }).success).toBe(false);
    expect(diningTableSchema.safeParse({ ...ok, height: 21 }).success).toBe(false);
  });
  it("map element: kind, bounds, label", () => {
    const ok = {
      ...base,
      area_id: id,
      kind: "bar",
      pos_x: 0,
      pos_y: 0,
      width: 4,
      height: 1,
      label: "Bar",
    };
    expect(mapElementSchema.safeParse(ok).success).toBe(true);
    expect(mapElementSchema.safeParse({ ...ok, label: null }).success).toBe(true);
    expect(mapElementSchema.safeParse({ ...ok, kind: "door" }).success).toBe(false);
    expect(mapElementSchema.safeParse({ ...ok, pos_x: -1 }).success).toBe(false);
    expect(mapElementSchema.safeParse({ ...ok, width: 201 }).success).toBe(false);
    expect(mapElementSchema.safeParse({ ...ok, label: "" }).success).toBe(false);
    expect(mapElementSchema.safeParse({ ...ok, label: "x".repeat(41) }).success).toBe(false);
  });
});

describe("menu schemas", () => {
  it("category", () => {
    const ok = { ...base, name: "Ciorbe", sort_order: 1, station: "kitchen" };
    expect(menuCategorySchema.safeParse(ok).success).toBe(true);
    expect(menuCategorySchema.safeParse({ ...ok, station: "bar" }).success).toBe(true);
    expect(menuCategorySchema.safeParse({ ...ok, station: "patio" }).success).toBe(false);
    expect(menuCategorySchema.safeParse({ ...ok, name: "" }).success).toBe(false);
  });
  const item = {
    ...base,
    category_id: id,
    name: "Ciorbă de burtă",
    description: null,
    price_minor: 2800,
    currency: "RON",
    available: true,
    featured: false,
    archived_at: null,
    sort_order: 1,
    allergens: [],
    dietary: [],
  };
  it("item: valid and each rejection", () => {
    expect(menuItemSchema.safeParse(item).success).toBe(true);
    expect(menuItemSchema.safeParse({ ...item, description: "d".repeat(1000) }).success).toBe(true);
    expect(menuItemSchema.safeParse({ ...item, description: "d".repeat(1001) }).success).toBe(
      false,
    );
    expect(menuItemSchema.safeParse({ ...item, price_minor: -1 }).success).toBe(false);
    expect(menuItemSchema.safeParse({ ...item, price_minor: 0 }).success).toBe(true);
    expect(menuItemSchema.safeParse({ ...item, price_minor: 10.5 }).success).toBe(false);
    expect(menuItemSchema.safeParse({ ...item, currency: "ron" }).success).toBe(false);
    expect(menuItemSchema.safeParse({ ...item, currency: "RONN" }).success).toBe(false);
    expect(menuItemSchema.safeParse({ ...item, name: "x".repeat(121) }).success).toBe(false);
  });
  it("item input applies DB defaults and strips tenant_id", () => {
    const r = menuItemInputSchema.parse({
      category_id: id,
      name: "Apă",
      price_minor: 600,
      tenant_id: id,
    });
    expect(r).toEqual({
      category_id: id,
      name: "Apă",
      description: null,
      price_minor: 600,
      currency: "RON",
      available: true,
      sort_order: 0,
      allergens: [],
      dietary: [],
    });
  });
});

describe("auth schemas", () => {
  const ok = { email: "w@bistro.demo", password: "x", tenant: "bistro" };

  it("accepts a valid sign-in, with or without next", () => {
    expect(signInSchema.safeParse(ok).success).toBe(true);
    expect(signInSchema.safeParse({ ...ok, next: "/pos" }).success).toBe(true);
  });

  it.each([
    ["bad email", { ...ok, email: "nope" }],
    ["empty password", { ...ok, password: "" }],
    ["long password", { ...ok, password: "x".repeat(201) }],
    ["reserved tenant", { ...ok, tenant: "www" }],
    ["invalid tenant", { ...ok, tenant: "Bad Slug" }],
    ["missing tenant", { email: ok.email, password: ok.password }],
  ])("rejects sign-in with %s", (_n, input) => {
    expect(signInSchema.safeParse(input).success).toBe(false);
  });

  it("accepts a 200-char password", () => {
    expect(signInSchema.safeParse({ ...ok, password: "x".repeat(200) }).success).toBe(true);
  });

  it("validates demo sign-in", () => {
    expect(demoSignInSchema.safeParse({ tenant: "bistro", role: "waiter" }).success).toBe(true);
    expect(demoSignInSchema.safeParse({ tenant: "bistro", role: "owner" }).success).toBe(false);
    for (const role of ["manager", "kitchen", "host"]) {
      expect(demoSignInSchema.safeParse({ tenant: "bistro", role }).success).toBe(true);
    }
    expect(demoSignInSchema.safeParse({ tenant: "bistro", role: "staff" }).success).toBe(false);
    expect(demoSignInSchema.safeParse({ tenant: "x", role: "waiter" }).success).toBe(false);
  });

  it("strips unknown keys such as an email on demo sign-in", () => {
    const r = demoSignInSchema.parse({ tenant: "bistro", role: "waiter", email: "a@b.c" });
    expect(r).toEqual({ tenant: "bistro", role: "waiter" });
  });
});
