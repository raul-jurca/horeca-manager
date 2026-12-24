import { DEFAULT_MONEY_FORMAT, type TenantMoneyFormat } from "@repo/shared";
import { describe, expect, it } from "vitest";
import { currencyDecimals, formatMoney, parseMoneyInput, plainDecimal } from "./money";

const NBSP = "\u00a0" as const;
const RO = DEFAULT_MONEY_FORMAT;
const eur = (over: Partial<TenantMoneyFormat> = {}): TenantMoneyFormat => ({
  currency: "EUR",
  currency_symbol: "€",
  symbol_position: "prefix",
  symbol_space: true,
  decimal_separator: ".",
  thousands_separator: ",",
  ...over,
});

/** The implementation this replaced, kept here as the reference for the golden test. */
function oldFormatMoney(minor: number, currency: string, locale = "ro-RO"): string {
  const text = new Intl.NumberFormat(locale, { style: "currency", currency }).format(minor / 100);
  return currency === "RON" ? text.replace(/\s?RON$/, "\u00a0lei") : text;
}

describe("formatMoney", () => {
  it.each([0, 4200, 123450, 1234500, -4200, 5, -5, 99, 100, 100000, 123456789])(
    "the default format equals the old ro-RO output for %i",
    (minor) => {
      expect(formatMoney(minor, RO)).toBe(oldFormatMoney(minor, "RON"));
    },
  );

  it("shows the spec's examples", () => {
    expect(formatMoney(0, RO)).toBe(`0,00${NBSP}lei`);
    expect(formatMoney(4200, RO)).toBe(`42,00${NBSP}lei`);
    expect(formatMoney(123450, RO)).toBe(`1.234,50${NBSP}lei`);
    expect(formatMoney(1234500, RO)).toBe(`12.345,00${NBSP}lei`);
    expect(formatMoney(-4200, RO)).toBe(`-42,00${NBSP}lei`);
  });

  it("puts a prefix symbol before the number, with or without a space", () => {
    expect(formatMoney(123450, eur())).toBe(`€${NBSP}1,234.50`);
    expect(formatMoney(123450, eur({ symbol_space: false }))).toBe("€1,234.50");
    expect(formatMoney(-123450, eur())).toBe(`-€${NBSP}1,234.50`);
  });

  it("supports a suffix without a space", () => {
    expect(formatMoney(4200, { ...RO, symbol_space: false })).toBe("42,00lei");
  });

  it("supports a non-breaking space and no thousands separator", () => {
    expect(formatMoney(123456789, { ...RO, thousands_separator: NBSP })).toBe(
      `1${NBSP}234${NBSP}567,89${NBSP}lei`,
    );
    expect(formatMoney(123456789, { ...RO, thousands_separator: "" })).toBe(`1234567,89${NBSP}lei`);
  });

  it("formats small and boundary amounts", () => {
    expect(formatMoney(1, RO)).toBe(`0,01${NBSP}lei`);
    expect(formatMoney(99999, RO)).toBe(`999,99${NBSP}lei`);
    expect(formatMoney(100000, RO)).toBe(`1.000,00${NBSP}lei`);
    expect(formatMoney(2147483647, RO)).toBe(`21.474.836,47${NBSP}lei`);
  });

  it("never shows a minus for zero", () => {
    expect(formatMoney(-0, RO)).toBe(`0,00${NBSP}lei`);
  });

  it("uses no decimals for a 0-decimal currency", () => {
    const jpy = eur({ currency: "JPY", currency_symbol: "¥", symbol_space: false });
    expect(formatMoney(1234, jpy)).toBe("¥1,234");
    expect(formatMoney(0, jpy)).toBe("¥0");
    expect(formatMoney(-50, jpy)).toBe("-¥50");
  });

  it("uses three decimals for a 3-decimal currency", () => {
    const kwd = eur({ currency: "KWD", currency_symbol: "KD" });
    expect(formatMoney(1234567, kwd)).toBe(`KD${NBSP}1,234.567`);
  });

  describe("another currency than the tenant's", () => {
    it("keeps the tenant's separators and position, with the ISO code as symbol", () => {
      expect(formatMoney(4200, eur(), "RON")).toBe(`RON${NBSP}42.00`);
      expect(formatMoney(4200, { ...RO, currency: "EUR", currency_symbol: "EUR" }, "RON")).toBe(
        `42,00${NBSP}RON`,
      );
    });
    it("uses that currency's decimals", () => {
      expect(formatMoney(1234, RO, "JPY")).toBe(`1.234${NBSP}JPY`);
      expect(formatMoney(1234, eur({ currency: "JPY" }), "EUR")).toBe(`EUR${NBSP}12.34`);
    });
    it("is the tenant's own format when the currency is the same", () => {
      expect(formatMoney(4200, RO, "RON")).toBe(formatMoney(4200, RO));
    });
  });
});

describe("currencyDecimals", () => {
  it("reads the decimals from Intl", () => {
    expect(currencyDecimals("RON")).toBe(2);
    expect(currencyDecimals("JPY")).toBe(0);
    expect(currencyDecimals("KWD")).toBe(3);
  });
  it("falls back to two for a code Intl rejects", () => {
    expect(currencyDecimals("not a code")).toBe(2);
  });
});

describe("plainDecimal", () => {
  it("writes a dot decimal", () => {
    expect(plainDecimal(1234, "EUR")).toBe("12.34");
    expect(plainDecimal(5, "EUR")).toBe("0.05");
    expect(plainDecimal(0, "EUR")).toBe("0.00");
    expect(plainDecimal(1200, "JPY")).toBe("1200");
    expect(plainDecimal(-250, "EUR")).toBe("-2.50");
  });
});

describe("parseMoneyInput", () => {
  const ok = (minor: number) => ({ ok: true, minor });
  const bad = { ok: false };

  it.each([
    ["14,00", 1400],
    ["14", 1400],
    ["14,5", 1450],
    ["1.234,5", 123450],
    ["1.234", 123400],
    ["1.234.567,89", 123456789],
    ["0", 0],
    ["0,05", 5],
    ["  14,00  ", 1400],
    ["007", 700],
  ])("parses %j with the default format", (text, minor) => {
    expect(parseMoneyInput(text, RO, "RON")).toEqual(ok(minor));
  });

  it.each([
    "",
    " ",
    "abc",
    "14,",
    ",5",
    "14,005",
    "14.00",
    "14,0,0",
    "-14",
    "+14",
    "1e3",
    "1.23",
    "1.2345",
    "12.34,00",
    "1,2,3",
    "14 lei",
    "NaN",
    "99999999999999999999",
  ])("rejects %j", (text) => {
    expect(parseMoneyInput(text, RO, "RON")).toEqual(bad);
  });

  it("follows the tenant's separators", () => {
    const f = eur();
    expect(parseMoneyInput("1,234.5", f, "EUR")).toEqual(ok(123450));
    expect(parseMoneyInput("14.00", f, "EUR")).toEqual(ok(1400));
    expect(parseMoneyInput("14,00", f, "EUR")).toEqual(bad);
  });

  it("accepts no grouping when the tenant has no thousands separator", () => {
    const f = { ...RO, thousands_separator: "" as const };
    expect(parseMoneyInput("1234,5", f, "RON")).toEqual(ok(123450));
    expect(parseMoneyInput("1.234", f, "RON")).toEqual(bad);
  });

  it("accepts a space for a non-breaking-space thousands separator", () => {
    const f = { ...RO, thousands_separator: NBSP };
    expect(parseMoneyInput(`1${NBSP}234,50`, f, "RON")).toEqual(ok(123450));
    expect(parseMoneyInput("1 234,50", f, "RON")).toEqual(ok(123450));
  });

  it("uses the currency's decimals", () => {
    expect(parseMoneyInput("1.234", RO, "JPY")).toEqual(ok(1234));
    expect(parseMoneyInput("14,5", RO, "JPY")).toEqual(bad);
    expect(parseMoneyInput("14,500", RO, "KWD")).toEqual(ok(14500));
    expect(parseMoneyInput("14,5", RO, "KWD")).toEqual(ok(14500));
  });
});
