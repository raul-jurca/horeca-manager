import { describe, expect, it } from "vitest";
import { isKnownCurrency, normalizeCurrencyInput, previewMoney } from "./currency-preview";

const NBSP = "\u00a0";
const ron = {
  symbol_position: "suffix",
  symbol_space: true,
  decimal_separator: ",",
  thousands_separator: ".",
} as const;

describe("previewMoney", () => {
  it("uses the current separators and the ISO code as the symbol", () => {
    expect(previewMoney(ron, "EUR")).toEqual([
      `0,00${NBSP}EUR`,
      `12,50${NBSP}EUR`,
      `1.234.567,89${NBSP}EUR`,
    ]);
  });
  it("follows a prefix format without a space", () => {
    expect(
      previewMoney(
        {
          ...ron,
          symbol_position: "prefix",
          symbol_space: false,
          decimal_separator: ".",
          thousands_separator: ",",
        },
        "USD",
      ),
    ).toEqual(["USD0.00", "USD12.50", "USD1,234,567.89"]);
  });
  it("supports an empty thousands separator and a non-breaking space", () => {
    expect(previewMoney({ ...ron, thousands_separator: "" }, "EUR")[2]).toBe(
      `1234567,89${NBSP}EUR`,
    );
    expect(previewMoney({ ...ron, thousands_separator: NBSP }, "EUR")[2]).toBe(
      `1${NBSP}234${NBSP}567,89${NBSP}EUR`,
    );
  });
  it("takes the decimals from the new currency", () => {
    expect(previewMoney(ron, "JPY")).toEqual([
      `0${NBSP}JPY`,
      `13${NBSP}JPY`,
      `1.234.568${NBSP}JPY`,
    ]);
    expect(previewMoney(ron, "KWD")[1]).toBe(`12,500${NBSP}KWD`);
  });
});

describe("currency input", () => {
  it("normalises case and spaces", () => {
    expect(normalizeCurrencyInput(" eur ")).toBe("EUR");
  });
  it("knows ISO codes only", () => {
    expect(isKnownCurrency("EUR")).toBe(true);
    expect(isKnownCurrency("ZZZ")).toBe(false);
    expect(isKnownCurrency("")).toBe(false);
  });
});
