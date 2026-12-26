import { describe, expect, it } from "vitest";
import {
  GUEST_REQUEST_ERROR_CODES,
  RESERVED_SUBDOMAINS,
  TABLE_CODE_TOKEN_PATTERN,
  reservedSubdomainSchema,
} from "./index";

describe("reserved subdomains", () => {
  it("lists the five reserved names", () => {
    expect(RESERVED_SUBDOMAINS).toHaveLength(5);
  });
  it("validates with zod", () => {
    expect(reservedSubdomainSchema.safeParse("www").success).toBe(true);
    expect(reservedSubdomainSchema.safeParse("bistro").success).toBe(false);
  });
});

describe("guest requests (spec 008)", () => {
  it("maps GR001 to GR007 in order", () => {
    const gr = Object.values(GUEST_REQUEST_ERROR_CODES).filter((c) => c.startsWith("GR"));
    expect(gr).toEqual(["GR001", "GR002", "GR003", "GR004", "GR005", "GR006", "GR007"]);
  });
  it("accepts only 22 base64url characters as a table code", () => {
    expect(TABLE_CODE_TOKEN_PATTERN.test("A".repeat(22))).toBe(true);
    expect(TABLE_CODE_TOKEN_PATTERN.test("a-_Z0".padEnd(22, "9"))).toBe(true);
    expect(TABLE_CODE_TOKEN_PATTERN.test("A".repeat(21))).toBe(false);
    expect(TABLE_CODE_TOKEN_PATTERN.test("A".repeat(21) + "=")).toBe(false);
  });
});
