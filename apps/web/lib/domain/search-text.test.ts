import { describe, expect, it } from "vitest";
import { matchesSearch, normaliseSearch } from "./search-text";

describe("normaliseSearch", () => {
  it("drops accents and case", () => {
    expect(normaliseSearch("Piept de RAȚĂ")).toBe("piept de rata");
    expect(normaliseSearch("Café crème")).toBe("cafe creme");
  });
  it("treats comma-below and cedilla Romanian letters alike", () => {
    expect(normaliseSearch("ț ţ ș ş")).toBe("t t s s");
  });
  it("collapses and trims white space", () => {
    expect(normaliseSearch("  a \t b  ")).toBe("a b");
  });
});

describe("matchesSearch", () => {
  it("finds rață with rata", () => {
    expect(matchesSearch(["Piept de rață", "Feluri principale"], "rata")).toBe(true);
  });
  it("matches the category too", () => {
    expect(matchesSearch(["Tiramisu", "Desert"], "DESERT")).toBe(true);
  });
  it("needs every word, in any order", () => {
    expect(matchesSearch(["Paste carbonara", "Paste"], "carbo paste")).toBe(true);
    expect(matchesSearch(["Paste carbonara", "Paste"], "carbo pizza")).toBe(false);
  });
  it("matches everything for a blank query", () => {
    expect(matchesSearch(["x"], "   ")).toBe(true);
  });
  it("does not match an absent word", () => {
    expect(matchesSearch(["Tiramisu", "Desert"], "burrata")).toBe(false);
  });
});
