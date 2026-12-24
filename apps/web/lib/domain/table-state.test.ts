import { LINE_STATUSES, ORDER_STATUSES } from "@repo/shared";
import { describe, expect, it } from "vitest";
import {
  deriveTableState,
  TABLE_STATE_LABELS,
  TABLE_STATE_TOKENS,
  type TableStateOrder,
} from "./table-state";

const order = (over: Partial<TableStateOrder> = {}, lines: string[] = []): TableStateOrder => ({
  status: "open",
  bill_requested_at: null,
  lines: lines.map((status) => ({ status })) as TableStateOrder["lines"],
  ...over,
});
const BILL = "2026-12-24T18:00:00Z";

describe("deriveTableState", () => {
  it("is free without an order", () => {
    expect(deriveTableState(null)).toBe("free");
    expect(deriveTableState(undefined)).toBe("free");
  });

  it("is seated for an open order, with or without lines", () => {
    expect(deriveTableState(order())).toBe("seated");
    expect(deriveTableState(order({}, ["draft", "sent", "preparing", "served"]))).toBe("seated");
  });

  it("is bill when bill_requested_at is set", () => {
    expect(deriveTableState(order({ bill_requested_at: BILL }, ["served"]))).toBe("bill");
  });

  it("is attention when any line is ready", () => {
    expect(deriveTableState(order({}, ["sent", "ready"]))).toBe("attention");
  });

  it("gives attention precedence over bill", () => {
    expect(deriveTableState(order({ bill_requested_at: BILL }, ["ready"]))).toBe("attention");
  });

  it("ignores voided and non-ready statuses for attention", () => {
    for (const status of LINE_STATUSES.filter((s) => s !== "ready")) {
      expect(deriveTableState(order({}, [status]))).toBe("seated");
    }
  });

  it.each(ORDER_STATUSES.filter((s) => s !== "open"))("is free for a %s order", (status) => {
    expect(deriveTableState(order({ status, bill_requested_at: BILL }, ["ready"]))).toBe("free");
  });
});

describe("labels and tokens", () => {
  it("maps every state", () => {
    expect(TABLE_STATE_LABELS).toEqual({
      free: "Free",
      seated: "Seated",
      bill: "Bill",
      attention: "Attention",
    });
    expect(TABLE_STATE_TOKENS).toEqual({
      free: "table-free",
      seated: "table-seated",
      bill: "table-bill",
      attention: "table-attention",
    });
  });
});
