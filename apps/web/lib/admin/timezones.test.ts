import { describe, expect, it } from "vitest";
import { timezoneSchema } from "@repo/shared";
import { DEFAULT_TIMEZONE, adminTimezones } from "./timezones";

describe("adminTimezones", () => {
  const zones = adminTimezones();
  it("holds the default, UTC and common zones", () => {
    expect(zones).toContain(DEFAULT_TIMEZONE);
    expect(zones).toContain("UTC");
    expect(zones).toContain("America/New_York");
  });
  it("has only Region/City names or UTC, each one the input schema accepts", () => {
    for (const z of zones) {
      expect(z === "UTC" || /^[A-Za-z]+\/./.test(z)).toBe(true);
      expect(z.startsWith("Etc/")).toBe(false);
      expect(timezoneSchema.safeParse(z).success).toBe(true);
    }
  });
  it("has no duplicates", () => {
    expect(new Set(zones).size).toBe(zones.length);
  });
});
