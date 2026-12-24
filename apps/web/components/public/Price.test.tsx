import { describe, expect, it } from "vitest";
import { priceText } from "./Price";

const norm = (s: string) => s.replace(/\s/g, " ");

describe("priceText", () => {
  it("writes RON as lei after the number", () => {
    expect(norm(priceText(4200, "RON"))).toBe("42,00 lei");
  });
  it("keeps other currency codes", () => {
    expect(norm(priceText(500, "EUR"))).toBe("5,00 EUR");
  });
});
