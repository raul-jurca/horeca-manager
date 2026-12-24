import { describe, expect, it } from "vitest";
import { TABLE_STATE_LABELS, TABLE_STATE_TOKENS, type TableState } from "@/lib/domain/table-state";
import type { LineCounts, PosMapTable } from "@/lib/pos/types";
import { TABLE_STATE_CLASSES, formatElapsed, stateOfMapTable } from "./table-view";

const STATES = Object.keys(TABLE_STATE_TOKENS) as TableState[];
const zero: LineCounts = { draft: 0, sent: 0, preparing: 0, ready: 0, served: 0, voided: 0 };

function table(
  order: Partial<NonNullable<PosMapTable["order"]>> | null,
  counts: Partial<LineCounts> = {},
) {
  return {
    order: order && {
      id: "o",
      status: "open" as const,
      guest_count: 2,
      bill_requested_at: null,
      opened_at: "2026-12-24T10:00:00.000Z",
      version: 1,
      lineCounts: { ...zero, ...counts },
      ...order,
    },
  };
}

describe("TABLE_STATE_CLASSES", () => {
  it.each(STATES)("uses the %s token for the outline and the dot", (state) => {
    const token = TABLE_STATE_TOKENS[state];
    expect(TABLE_STATE_CLASSES[state].tile).toContain(`border-${token}`);
    expect(TABLE_STATE_CLASSES[state].dot).toBe(`bg-${token}`);
  });

  it("has a text label for every state (never colour alone)", () => {
    for (const s of STATES) expect(TABLE_STATE_LABELS[s].length).toBeGreaterThan(0);
  });
});

describe("stateOfMapTable", () => {
  it("is free without an order", () => expect(stateOfMapTable(table(null))).toBe("free"));
  it("is seated with an open order", () => expect(stateOfMapTable(table({}))).toBe("seated"));
  it("is bill when the bill was requested", () => {
    expect(stateOfMapTable(table({ bill_requested_at: "2026-12-24T11:00:00Z" }))).toBe("bill");
  });
  it("attention beats bill when a line is ready", () => {
    expect(
      stateOfMapTable(table({ bill_requested_at: "2026-12-24T11:00:00Z" }, { ready: 1 })),
    ).toBe("attention");
  });
});

describe("formatElapsed", () => {
  it("formats minutes and hours", () => {
    expect(formatElapsed(10_000)).toBe("<1 min");
    expect(formatElapsed(12 * 60_000)).toBe("12 min");
    expect(formatElapsed(65 * 60_000)).toBe("1 h 05 min");
    expect(formatElapsed(-5)).toBe("<1 min");
  });
});
