import { describe, expect, it } from "vitest";
import { moneyFormatSummary } from "./format-summary";

describe("moneyFormatSummary", () => {
  const base = {
    currency: "RON",
    currency_symbol: "lei",
    symbol_position: "suffix",
    symbol_space: true,
    decimal_separator: ",",
    thousands_separator: ".",
  } as const;
  it("shows the default RON format", () => {
    expect(moneyFormatSummary(base)).toBe("1.234,50\u00a0lei");
  });
  it("shows a prefix format", () => {
    expect(
      moneyFormatSummary({
        ...base,
        currency: "EUR",
        currency_symbol: "€",
        symbol_position: "prefix",
        decimal_separator: ".",
        thousands_separator: ",",
      }),
    ).toBe("€\u00a01,234.50");
  });
});
