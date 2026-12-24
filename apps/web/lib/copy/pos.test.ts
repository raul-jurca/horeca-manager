import { describe, expect, it } from "vitest";
import { formatStaffDateTime, stationSummaryText, ticketByline } from "./pos";

describe("station copy", () => {
  it("renders the summary line", () => {
    expect(stationSummaryText({ ticketCount: 6, oldestWaitingMinutes: 14 })).toBe(
      "6 tickets · oldest waiting 14 min",
    );
    expect(stationSummaryText({ ticketCount: 4, oldestWaitingMinutes: null })).toBe(
      "4 tickets · nothing waiting",
    );
    expect(stationSummaryText({ ticketCount: 1, oldestWaitingMinutes: 0 })).toBe(
      "1 ticket · oldest waiting 0 min",
    );
  });

  it("renders the ticket byline", () => {
    expect(ticketByline(58, "Andrei P.")).toBe("#58 · Andrei P.");
    expect(ticketByline(7, "—")).toBe("#7 · —");
  });

  it("formats dates en-GB, 24 hour, in the tenant's zone", () => {
    expect(formatStaffDateTime("2026-12-24T12:05:00Z", "Europe/Bucharest")).toBe(
      "24/12/2026, 14:05",
    );
    expect(formatStaffDateTime("2026-12-24T22:05:00Z", "Europe/Bucharest")).toBe(
      "25/12/2026, 00:05",
    );
  });
});
