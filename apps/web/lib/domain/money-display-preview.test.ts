import { describe, expect, it } from "vitest";
import { previewMoneyDisplay } from "./money-display-preview";

const base = {
  symbol: "lei",
  position: "suffix",
  space: true,
  decimal_separator: ",",
  thousands_separator: ".",
} as const;

describe("previewMoneyDisplay", () => {
  it("writes 0,50, 42,00 and 1.234,50 in the proposed format", () => {
    expect(previewMoneyDisplay(base, "RON")).toEqual([
      { minor: 50, text: "0,50\u00a0lei" },
      { minor: 4200, text: "42,00\u00a0lei" },
      { minor: 123450, text: "1.234,50\u00a0lei" },
    ]);
  });

  it("prefix, no space, dot decimals, comma thousands", () => {
    const lines = previewMoneyDisplay(
      {
        symbol: "€",
        position: "prefix",
        space: false,
        decimal_separator: ".",
        thousands_separator: ",",
      },
      "EUR",
    );
    expect(lines.map((l) => l.text)).toEqual(["€0.50", "€42.00", "€1,234.50"]);
  });

  it("prefix with a space", () => {
    const lines = previewMoneyDisplay({ ...base, symbol: "€", position: "prefix" }, "EUR");
    expect(lines[1]!.text.replace(/\s/g, " ")).toBe("€ 42,00");
  });

  it("no thousands separator", () => {
    const lines = previewMoneyDisplay({ ...base, thousands_separator: "" }, "RON");
    expect(lines[2]!.text.replace(/\s/g, " ")).toBe("1234,50 lei");
  });

  it("a currency without decimals rounds the samples", () => {
    const lines = previewMoneyDisplay({ ...base, symbol: "¥" }, "JPY");
    expect(lines.map((l) => l.minor)).toEqual([1, 42, 1235]);
  });
});
