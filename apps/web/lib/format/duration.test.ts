import { describe, expect, it } from "vitest";
import { formatElapsed } from "./duration";

describe("formatElapsed", () => {
  it("shows under a minute as <1 min, and clamps negatives", () => {
    expect(formatElapsed(10_000)).toBe("<1 min");
    expect(formatElapsed(59_999)).toBe("<1 min");
    expect(formatElapsed(-5)).toBe("<1 min");
  });
  it("formats minutes", () => {
    expect(formatElapsed(60_000)).toBe("1 min");
    expect(formatElapsed(12 * 60_000)).toBe("12 min");
    expect(formatElapsed(59 * 60_000)).toBe("59 min");
  });
  it("formats hours with two-digit minutes", () => {
    expect(formatElapsed(60 * 60_000)).toBe("1 h 00 min");
    expect(formatElapsed(65 * 60_000)).toBe("1 h 05 min");
    expect(formatElapsed(135 * 60_000)).toBe("2 h 15 min");
  });
});
