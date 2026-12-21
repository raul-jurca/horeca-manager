import { describe, expect, it } from "vitest";
import { formatMoney } from "./money";

const norm = (s: string) => s.replace(/\s/g, " ");

describe("formatMoney", () => {
  it("formats RON minor units with two decimals", () => {
    expect(norm(formatMoney(1850, "RON"))).toBe("18,50 lei");
  });
  it("formats zero", () => {
    expect(norm(formatMoney(0, "RON"))).toBe("0,00 lei");
  });
  it("groups thousands", () => {
    expect(norm(formatMoney(123456789, "RON"))).toContain("1.234.567,89");
  });
  it("uses a non-breaking space before lei", () => {
    expect(formatMoney(4200, "RON")).toBe("42,00\u00a0lei");
  });
  it("supports other currencies", () => {
    expect(norm(formatMoney(500, "EUR"))).toBe("5,00 EUR");
  });
});
