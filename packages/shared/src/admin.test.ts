import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ADMIN_ERROR_CODES, ISO_4217_CODES } from "./constants";
import {
  adminTenantRowSchema,
  isoCurrencyCodeSchema,
  setTenantCurrencyInputSchema,
  setTenantCurrencyResultSchema,
} from "./schemas";

const sql = readFileSync(
  new URL("../../../supabase/migrations/20261229000000_platform_admin.sql", import.meta.url),
  "utf8",
);
const tenantId = "10000000-0000-0000-0000-000000000093";

describe("set_tenant_currency input", () => {
  it("accepts a tenant id and an ISO code", () => {
    expect(
      setTenantCurrencyInputSchema.safeParse({ tenant_id: tenantId, currency: "EUR" }).success,
    ).toBe(true);
  });
  it.each(["eur", "EU", "EURO", "ZZZ", "XAU", "", "E1R"])("rejects %j", (currency) => {
    expect(setTenantCurrencyInputSchema.safeParse({ tenant_id: tenantId, currency }).success).toBe(
      false,
    );
  });
  it("rejects a bad tenant id", () => {
    expect(
      setTenantCurrencyInputSchema.safeParse({ tenant_id: "bistro", currency: "EUR" }).success,
    ).toBe(false);
  });
  it("the list has no duplicates and includes RON, EUR, USD, JPY", () => {
    expect(new Set(ISO_4217_CODES).size).toBe(ISO_4217_CODES.length);
    for (const c of ["RON", "EUR", "USD", "JPY"])
      expect(isoCurrencyCodeSchema.safeParse(c).success).toBe(true);
  });
  it("the list matches the migration's allow-list", () => {
    const m = /select unnest\(string_to_array\(\s*([\s\S]*?), ' '\)\);/.exec(sql);
    expect(m).not.toBeNull();
    const fromSql = [...m![1]!.matchAll(/'([A-Z ]+?)\s?'/g)]
      .map((x) => x[1]!)
      .join(" ")
      .split(/\s+/)
      .filter(Boolean);
    expect([...ISO_4217_CODES].sort()).toEqual(fromSql.sort());
  });
});

describe("admin error codes (parity with private.admin_raise)", () => {
  it("each code and SQLSTATE appears in the migration", () => {
    for (const [message, state] of Object.entries(ADMIN_ERROR_CODES))
      expect(sql).toContain(`when '${message}' then '${state}'`);
  });
});

describe("admin tenant row", () => {
  const row = {
    id: tenantId,
    name: "E2E Format",
    slug: "e2e-format",
    timezone: "Europe/Bucharest",
    plan_code: "full",
    is_demo: false,
    created_at: "2026-12-29T10:00:00.123456+00:00",
    currency: "RON",
    currency_symbol: "lei",
    symbol_position: "suffix",
    symbol_space: true,
    decimal_separator: ",",
    thousands_separator: ".",
  };
  it("parses a row", () => {
    expect(adminTenantRowSchema.safeParse(row).success).toBe(true);
  });
  it("rejects a bad plan, currency or position", () => {
    expect(adminTenantRowSchema.safeParse({ ...row, plan_code: "gold" }).success).toBe(false);
    expect(adminTenantRowSchema.safeParse({ ...row, currency: "ron" }).success).toBe(false);
    expect(adminTenantRowSchema.safeParse({ ...row, symbol_position: "middle" }).success).toBe(
      false,
    );
  });
  it("the result of set_tenant_currency is a money format", () => {
    expect(
      setTenantCurrencyResultSchema.safeParse({
        currency: "EUR",
        currency_symbol: "EUR",
        symbol_position: "suffix",
        symbol_space: true,
        decimal_separator: ",",
        thousands_separator: ".",
      }).success,
    ).toBe(true);
  });
});
