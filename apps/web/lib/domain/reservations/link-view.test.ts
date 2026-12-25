import { describe, expect, it } from "vitest";
import { formatWhen, linkView } from "./link-view";

const now = Date.parse("2026-12-27T10:00:00Z");
const future = "2026-12-27T12:00:00Z";
const past = "2026-12-27T08:00:00Z";

describe("linkView", () => {
  it("lets a future booked booking be calendared and cancelled", () => {
    expect(linkView({ status: "booked", starts_at: future }, now)).toEqual({
      variant: "booked",
      canCancel: true,
      canAddToCalendar: true,
      started: false,
    });
  });
  it("tells the guest to call once a booking has started", () => {
    expect(linkView({ status: "booked", starts_at: past }, now)).toMatchObject({
      canCancel: false,
      canAddToCalendar: false,
      started: true,
    });
  });
  it("shows a future request as requested, and may be cancelled", () => {
    expect(linkView({ status: "requested", starts_at: future }, now)).toMatchObject({
      variant: "requested",
      canCancel: true,
      canAddToCalendar: false,
    });
  });
  it("shows a request past its start as not confirmed", () => {
    expect(linkView({ status: "requested", starts_at: past }, now)).toMatchObject({
      variant: "not_confirmed",
      canCancel: false,
    });
  });
  it.each(["cancelled", "declined", "no_show", "seated"] as const)(
    "%s has no actions",
    (status) => {
      const v = linkView({ status, starts_at: future }, now);
      expect(v.variant).toBe(status);
      expect(v.canCancel || v.canAddToCalendar).toBe(false);
    },
  );
});

describe("formatWhen", () => {
  it("formats in the restaurant's zone", () => {
    expect(formatWhen("2026-12-18T18:30:00Z", "Europe/Bucharest")).toBe("Friday, 18 Dec · 20:30");
  });
});
