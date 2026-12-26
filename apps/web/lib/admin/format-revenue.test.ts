import { describe, expect, it } from "vitest";
import { formatRevenue } from "./format-revenue";

describe("formatRevenue", () => {
  it("prints the ISO code after the amount, with the currency's decimals", () => {
    expect(formatRevenue(123450, "RON")).toBe("1,234.50\u00a0RON");
    expect(formatRevenue(5, "EUR")).toBe("0.05\u00a0EUR");
    expect(formatRevenue(1200, "JPY")).toBe("1,200\u00a0JPY");
    expect(formatRevenue(0, "RON")).toBe("0.00\u00a0RON");
  });
});
