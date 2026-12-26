import { describe, expect, it } from "vitest";
import type { GuestRequestLive } from "@repo/shared";
import { clockIn, guestRequestViews, isIdle } from "./view";

const NOW = Date.parse("2027-01-16T18:00:00Z");
let n = 0;
const req = (over: Partial<GuestRequestLive>): GuestRequestLive => ({
  id: `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`,
  kind: "call",
  status: "open",
  extras: [],
  payment: null,
  separate: null,
  created_at: "2027-01-16T17:58:00Z",
  done_at: null,
  ...over,
});

describe("guestRequestViews (spec 008 AC 9)", () => {
  it("is idle for every kind with no request", () => {
    const v = guestRequestViews([], NOW);
    for (const kind of ["call", "bill", "extras"] as const) {
      expect(v[kind]).toEqual({ open: null, taken: null, doneAt: null });
      expect(isIdle(kind, v[kind])).toBe(true);
    }
  });

  it("sorts the open and the taken request of a kind", () => {
    const open = req({ kind: "bill", payment: "card", separate: false });
    const taken = req({ kind: "call", status: "taken" });
    const v = guestRequestViews([open, taken], NOW);
    expect(v.bill.open).toBe(open);
    expect(v.call.taken).toBe(taken);
    expect(isIdle("bill", v.bill)).toBe(false);
    expect(isIdle("call", v.call)).toBe(false);
    expect(isIdle("extras", v.extras)).toBe(true);
  });

  it("lets a taken extras request sit next to a new open one, and a taken one does not block a new one", () => {
    const taken = req({ kind: "extras", status: "taken", extras: ["water"] });
    const open = req({ kind: "extras", extras: ["napkins"] });
    const v = guestRequestViews([taken, open], NOW);
    expect(v.extras.taken).toBe(taken);
    expect(v.extras.open).toBe(open);
    expect(isIdle("extras", guestRequestViews([taken], NOW).extras)).toBe(true);
    expect(isIdle("extras", v.extras)).toBe(false);
  });

  it("shows 'Done at' for 10 minutes only", () => {
    const at = (min: number) => new Date(NOW - min * 60_000).toISOString();
    expect(guestRequestViews([req({ status: "done", done_at: at(9) })], NOW).call.doneAt).toBe(
      at(9),
    );
    expect(
      guestRequestViews([req({ status: "done", done_at: at(10) })], NOW).call.doneAt,
    ).toBeNull();
    expect(
      guestRequestViews([req({ status: "done", done_at: at(30) })], NOW).call.doneAt,
    ).toBeNull();
  });

  it("keeps the latest of several done requests", () => {
    const early = new Date(NOW - 8 * 60_000).toISOString();
    const late = new Date(NOW - 2 * 60_000).toISOString();
    const v = guestRequestViews(
      [req({ status: "done", done_at: late }), req({ status: "done", done_at: early })],
      NOW,
    );
    expect(v.call.doneAt).toBe(late);
  });
});

describe("clockIn", () => {
  it("is the time in the restaurant's zone (Europe/Bucharest, winter and summer)", () => {
    expect(clockIn("2027-01-16T18:41:00Z", "Europe/Bucharest")).toBe("20:41");
    expect(clockIn("2027-07-16T18:41:00Z", "Europe/Bucharest")).toBe("21:41");
  });
  it("handles midnight", () => {
    expect(clockIn("2027-01-16T22:05:00Z", "Europe/Bucharest")).toBe("00:05");
  });
});
