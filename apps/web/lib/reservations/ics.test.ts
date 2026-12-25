import { describe, expect, it } from "vitest";
import { buildIcs, icsText } from "./ics";

const input = {
  uid: "abc123",
  startsAt: "2027-01-10T18:30:00.000Z",
  endsAt: "2027-01-10T20:30:00.000Z",
  restaurantName: "Bistro",
  restaurantPhone: "+40211234567",
  party: 4,
  stamp: new Date("2027-01-01T00:00:00Z"),
};

describe("buildIcs", () => {
  it("builds a valid event in UTC with CRLF lines", () => {
    const ics = buildIcs(input);
    expect(ics.startsWith("BEGIN:VCALENDAR\r\nVERSION:2.0\r\n")).toBe(true);
    expect(ics.endsWith("END:VEVENT\r\nEND:VCALENDAR\r\n")).toBe(true);
    expect(ics).toContain("DTSTART:20270110T183000Z");
    expect(ics).toContain("DTEND:20270110T203000Z");
    expect(ics).toContain("DTSTAMP:20270101T000000Z");
    expect(ics).toContain("UID:abc123@reservations");
    expect(ics).toContain("SUMMARY:Table at Bistro");
    expect(ics.replace(/\r\n/g, "").includes("\n")).toBe(false);
  });
  it("escapes text values and cannot inject lines", () => {
    const ics = buildIcs({ ...input, restaurantName: "A,B;C\r\nATTENDEE:evil" });
    expect(ics).toContain("SUMMARY:Table at A\\,B\\;C\\nATTENDEE:evil");
    expect(ics.split("\r\n").some((l) => l.startsWith("ATTENDEE"))).toBe(false);
  });
  it("folds lines longer than 75 octets", () => {
    const ics = buildIcs({ ...input, restaurantName: "é".repeat(80) });
    for (const line of ics.split("\r\n"))
      expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
  });
  it("icsText escapes backslash", () => {
    expect(icsText("a\\b")).toBe("a\\\\b");
  });
});
