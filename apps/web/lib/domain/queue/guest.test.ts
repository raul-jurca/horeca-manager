import { afterEach, describe, expect, it, vi } from "vitest";
import type { QueueScreenRow } from "@repo/shared";
import { queueError } from "@/lib/queue/errors";
import type { QueueEtaInputs } from "./eta";
import {
  describeJoinError,
  estimateForNewParty,
  firstInvalidField,
  formatClock,
  liveKind,
  runsPastClosing,
  screenLists,
  validateJoin,
} from "./guest";

const NOW = "2026-12-25T18:00:00.000Z";
const inputs = (over: Partial<QueueEtaInputs> = {}): QueueEtaInputs => ({
  server_now: NOW,
  avg_turn_minutes: 60,
  tables: [{ capacity: 4, area_id: null, free_at: null }],
  entries: [],
  ...over,
});

describe("estimateForNewParty", () => {
  it("is 0 minutes when a table is free and nobody waits", () => {
    expect(estimateForNewParty(inputs(), 2, null)).toEqual({ minutes: 0 });
  });

  it("queues the new party behind the waiting groups", () => {
    const waiting = inputs({ entries: [{ party: 2, area_id: null, position: 1 }] });
    expect(estimateForNewParty(waiting, 2, null)).toEqual({ minutes: 60 });
  });

  it("answers null minutes when no table can ever fit the party", () => {
    expect(estimateForNewParty(inputs(), 9, null)).toEqual({ minutes: null });
  });

  it("honours the area preference", () => {
    const two = inputs({
      tables: [
        { capacity: 4, area_id: "a1", free_at: "2026-12-25T18:30:00.000Z" },
        { capacity: 4, area_id: "a2", free_at: null },
      ],
    });
    expect(estimateForNewParty(two, 2, "a2")).toEqual({ minutes: 0 });
    expect(estimateForNewParty(two, 2, "a1")).toEqual({ minutes: 30 });
  });

  it("is null for unreadable inputs", () => {
    expect(estimateForNewParty(inputs({ server_now: "nope" }), 2, null)).toBeNull();
  });

  describe("device clock", () => {
    afterEach(() => vi.useRealTimers());
    it("has no effect", () => {
      const waiting = inputs({
        tables: [{ capacity: 4, area_id: null, free_at: "2026-12-25T18:40:00.000Z" }],
      });
      vi.useFakeTimers({ now: new Date("2001-01-01T00:00:00Z") });
      const a = estimateForNewParty(waiting, 2, null);
      vi.setSystemTime(new Date("2099-01-01T00:00:00Z"));
      expect(estimateForNewParty(waiting, 2, null)).toEqual(a);
      expect(a).toEqual({ minutes: 40 });
    });
  });
});

describe("runsPastClosing", () => {
  it("compares server time plus the wait with the closing instant", () => {
    expect(runsPastClosing(NOW, 30, "2026-12-25T18:20:00.000Z")).toBe(true);
    expect(runsPastClosing(NOW, 20, "2026-12-25T18:20:00.000Z")).toBe(false);
  });
  it("is false without a closing time, without a wait or with bad input", () => {
    expect(runsPastClosing(NOW, 30, null)).toBe(false);
    expect(runsPastClosing(NOW, null, "2026-12-25T18:20:00.000Z")).toBe(false);
    expect(runsPastClosing("x", 30, "y")).toBe(false);
  });
});

describe("validateJoin", () => {
  const ok = { name: "  Radu ", party: 2, phone: "", areaId: null };
  it("accepts a trimmed name and no phone", () => {
    expect(validateJoin(ok, 8)).toEqual({
      ok: true,
      input: { name: "Radu", party: 2, phone: null, area_id: null },
    });
  });
  it("accepts a phone with spaces and a leading +", () => {
    const r = validateJoin({ ...ok, phone: "+40 712 345 678" }, 8);
    expect(r.ok && r.input.phone).toBe("+40 712 345 678");
  });
  it("flags an empty or too long name, a party over max_party and a bad phone", () => {
    const r = validateJoin({ name: "", party: 9, phone: "call me", areaId: null }, 8);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(Object.keys(r.errors).sort()).toEqual(["name", "party", "phone"]);
      expect(firstInvalidField(r.errors)).toBe("name");
    }
    expect(validateJoin({ ...ok, name: "x".repeat(31) }, 8).ok).toBe(false);
  });
});

describe("describeJoinError", () => {
  it("points an invalid field at the field", () => {
    expect(describeJoinError(queueError("invalid_input", "phone"))).toMatchObject({
      field: "phone",
      message: expect.stringContaining("phone"),
    });
  });
  it("keeps the precise refusal for closed hours, not accepting, full and the limits", () => {
    expect(describeJoinError(queueError("queue_closed", "hours"))).toEqual({
      field: null,
      message: "The restaurant is closed, so the queue is closed too.",
    });
    expect(describeJoinError(queueError("queue_closed", "not_accepting")).message).toMatch(
      /not accepting/,
    );
    expect(describeJoinError(queueError("queue_full")).message).toBe(
      "The queue is full, please ask at the door.",
    );
    expect(describeJoinError(queueError("limit_reached", "rate")).message).toMatch(/last hour/);
  });
  it("marks the phone field when the phone is already queued", () => {
    expect(describeJoinError(queueError("limit_reached", "phone"))).toMatchObject({
      field: "phone",
      message: "This phone number is already in the queue.",
    });
  });
  it("says a generic text for an invalid input without a field", () => {
    expect(describeJoinError(queueError("invalid_input"))).toEqual({
      field: null,
      message: "Some of the values are not valid.",
    });
  });
});

const row = (over: Partial<QueueScreenRow>): QueueScreenRow => ({
  kind: "waiting",
  first_name: "Ana",
  party: 2,
  table_label: null,
  queue_position: 1,
  ...over,
});

describe("screenLists", () => {
  it("splits called from waiting and shows at most five waiting groups in order", () => {
    const rows = [
      row({
        kind: "called",
        first_name: "Radu",
        party: 2,
        table_label: "12",
        queue_position: null,
      }),
      ...[7, 3, 1, 2, 6, 5, 4].map((p) => row({ first_name: `G${p}`, queue_position: p })),
    ];
    const { called, next } = screenLists(rows, [
      { position: 1, eta_minutes: 5 },
      { position: 2, eta_minutes: null },
    ]);
    expect(called).toEqual([{ name: "Radu", party: 2, table: "12" }]);
    expect(next.map((n) => n.position)).toEqual([1, 2, 3, 4, 5]);
    expect(next[0]).toMatchObject({ name: "G1", minutes: 5 });
    expect(next[1]).toMatchObject({ minutes: null });
  });
  it("has empty lists for no rows", () => {
    expect(screenLists([], [])).toEqual({ called: [], next: [] });
  });
});

describe("liveKind and formatClock", () => {
  it("groups statuses", () => {
    expect(liveKind("waiting")).toBe("waiting");
    expect(liveKind("called")).toBe("called");
    for (const s of ["seated", "no_show", "left", "removed", "expired"]) {
      expect(liveKind(s)).toBe("final");
    }
  });
  it("formats the time in the restaurant's zone", () => {
    expect(formatClock("2026-12-25T17:30:00.000Z", "Europe/Bucharest")).toBe("19:30");
    expect(formatClock("bad", "Europe/Bucharest")).toBe("");
    expect(formatClock(NOW, "Not/AZone")).toBe("");
  });
});
