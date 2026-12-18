import { describe, expect, it } from "vitest";
import { RESERVED_SUBDOMAINS, reservedSubdomainSchema } from "./index";

describe("reserved subdomains", () => {
  it("lists the five reserved names", () => {
    expect(RESERVED_SUBDOMAINS).toHaveLength(5);
  });
  it("validates with zod", () => {
    expect(reservedSubdomainSchema.safeParse("www").success).toBe(true);
    expect(reservedSubdomainSchema.safeParse("bistro").success).toBe(false);
  });
});
