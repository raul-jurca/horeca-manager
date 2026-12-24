// @vitest-environment jsdom
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { OpenStatusLine, formatChange } from "./OpenStatus";

const TZ = "Europe/Bucharest";
// Sunday 2026-12-20 10:00 in Bucharest (UTC+2).
const now = new Date("2026-12-20T08:00:00Z");

const text = (open: boolean, changesAt: Date | null) =>
  render(<OpenStatusLine open={open} changesAt={changesAt} now={now} timezone={TZ} />).container
    .textContent;

describe("formatChange", () => {
  it("uses only the time for a change later today (tenant time zone)", () => {
    expect(formatChange(new Date("2026-12-20T20:30:00Z"), now, TZ)).toBe("at 22:30");
  });
  it("names the weekday for another day", () => {
    expect(formatChange(new Date("2026-12-21T09:00:00Z"), now, TZ)).toBe("Monday at 11:00");
  });
  it("uses the tenant's date, not UTC, around midnight", () => {
    // 22:30 UTC is already Monday 00:30 in Bucharest.
    expect(formatChange(new Date("2026-12-20T22:30:00Z"), now, TZ)).toBe("Monday at 00:30");
  });
});

describe("OpenStatusLine", () => {
  it("says Open now with the closing time", () => {
    expect(text(true, new Date("2026-12-20T20:00:00Z"))).toBe("Open now" + "Closes at 22:00");
  });
  it("says Closed with the next opening", () => {
    expect(text(false, new Date("2026-12-21T09:00:00Z"))).toBe("Closed" + "Opens Monday at 11:00");
  });
  it("shows only the state when there is no change time", () => {
    expect(text(true, null)).toBe("Open now");
    expect(text(false, null)).toBe("Closed");
  });
});
