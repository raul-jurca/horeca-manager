import { describe, expect, it } from "vitest";
import { DEFAULT_MONEY_FORMAT } from "@repo/shared";
import { priceText } from "./Price";

const norm = (s: string) => s.replace(/\s/g, " ");

describe("priceText", () => {
  it("writes the tenant symbol after the number", () => {
    expect(norm(priceText(4200, "RON", DEFAULT_MONEY_FORMAT))).toBe("42,00 lei");
  });
  it("shows the ISO code for another currency", () => {
    expect(norm(priceText(500, "EUR", DEFAULT_MONEY_FORMAT))).toBe("5,00 EUR");
  });
});
