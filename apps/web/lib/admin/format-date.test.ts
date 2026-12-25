import { describe, expect, it } from "vitest";
import { formatAdminDate, formatAdminDateTime } from "./format-date";

describe("format-date", () => {
  it("prints dates in UTC", () => {
    expect(formatAdminDate("2027-01-12T23:30:00+00:00")).toBe("12 Jan 2027");
    expect(formatAdminDate("2027-01-12T23:30:00-05:00")).toBe("13 Jan 2027");
  });
  it("prints date and time with the zone", () => {
    expect(formatAdminDateTime("2027-01-12T14:05:00Z")).toBe("12 Jan 2027, 14:05 UTC");
  });
});
