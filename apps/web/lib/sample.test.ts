import { describe, expect, it } from "vitest";
import { isReservedSubdomain } from "./sample";

describe("isReservedSubdomain", () => {
  it("flags reserved names", () => {
    expect(isReservedSubdomain("www")).toBe(true);
    expect(isReservedSubdomain("bistro")).toBe(false);
  });
});
