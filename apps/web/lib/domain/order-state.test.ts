import type { LineStatus } from "@repo/shared";
import { describe, expect, it } from "vitest";
import {
  deriveOrderState,
  filterCounts,
  itemSummary,
  matchesFilter,
  matchesOrderSearch,
  sortOrdersDefault,
  waitingSince,
  type OrderState,
} from "./order-state";

const st = (...statuses: LineStatus[]) => statuses.map((status) => ({ status }));
const state = (lines: ReturnType<typeof st>, bill: string | null = null) =>
  deriveOrderState({ bill_requested_at: bill, lines });
const BILL = "2026-12-25T10:00:00Z";

describe("deriveOrderState", () => {
  it.each<[string, LineStatus[], string | null, OrderState]>([
    ["a ready line", ["ready", "served"], null, "ready"],
    ["a preparing line", ["preparing", "served"], null, "preparing"],
    ["a sent line", ["sent", "served", "draft"], null, "sent"],
    ["all served", ["served", "served"], null, "served"],
    ["served and a voided one", ["served", "voided"], null, "served"],
    ["all voided", ["voided", "voided"], null, "no_items"],
    ["no lines", [], null, "not_sent"],
    ["only drafts", ["draft"], null, "not_sent"],
    ["drafts and served", ["draft", "served"], null, "not_sent"],
    ["drafts and voided", ["draft", "voided"], null, "not_sent"],
  ])("%s -> %s", (_name, lines, bill, expected) => {
    expect(state(st(...lines), bill)).toBe(expected);
  });

  it("bill requested beats preparing, sent, served and not sent", () => {
    expect(state(st("preparing"), BILL)).toBe("bill_requested");
    expect(state(st("sent"), BILL)).toBe("bill_requested");
    expect(state(st("served"), BILL)).toBe("bill_requested");
    expect(state(st(), BILL)).toBe("bill_requested");
    expect(state(st("voided"), BILL)).toBe("bill_requested");
  });

  it("ready beats bill requested", () => {
    expect(state(st("ready", "preparing"), BILL)).toBe("ready");
  });

  it("preparing beats sent", () => {
    expect(state(st("sent", "preparing"))).toBe("preparing");
  });

  it("sent beats served", () => {
    expect(state(st("served", "sent"))).toBe("sent");
  });
});

describe("itemSummary", () => {
  const l = (
    id: string,
    name: string,
    quantity: number,
    created: string,
    status: LineStatus = "sent",
  ) => ({
    id,
    name,
    quantity,
    status,
    created_at: `2026-12-25T10:0${created}:00Z`,
  });

  it("shows the first two lines in the order added, then 'N more'", () => {
    const s = itemSummary([
      l("c", "Cola", 1, "3"),
      l("a", "Soup", 2, "1"),
      l("b", "Beer", 3, "2"),
      l("d", "Tea", 1, "4"),
    ]);
    expect(s).toEqual({
      first: [
        { quantity: 2, name: "Soup" },
        { quantity: 3, name: "Beer" },
      ],
      more: 2,
    });
  });

  it("skips voided lines, keeps drafts", () => {
    const s = itemSummary([
      l("a", "Soup", 1, "1", "voided"),
      l("b", "Beer", 1, "2", "draft"),
      l("c", "Cola", 1, "3"),
    ]);
    expect(s.first.map((x) => x.name)).toEqual(["Beer", "Cola"]);
    expect(s.more).toBe(0);
  });

  it("handles none and one", () => {
    expect(itemSummary([])).toEqual({ first: [], more: 0 });
    expect(itemSummary([l("a", "Soup", 1, "1", "voided")])).toEqual({ first: [], more: 0 });
    expect(itemSummary([l("a", "Soup", 1, "1")])).toEqual({
      first: [{ quantity: 1, name: "Soup" }],
      more: 0,
    });
  });

  it("breaks a tie on creation time by id", () => {
    const s = itemSummary([l("b", "B", 1, "1"), l("a", "A", 1, "1")]);
    expect(s.first.map((x) => x.name)).toEqual(["A", "B"]);
  });
});

describe("waitingSince", () => {
  it("is the oldest sent_at of an unserved sent line", () => {
    expect(
      waitingSince([
        { status: "served", sent_at: "2026-12-25T09:00:00Z" },
        { status: "preparing", sent_at: "2026-12-25T10:05:00Z" },
        { status: "sent", sent_at: "2026-12-25T10:01:00Z" },
        { status: "ready", sent_at: "2026-12-25T10:03:00Z" },
        { status: "draft", sent_at: null },
        { status: "voided", sent_at: "2026-12-25T08:00:00Z" },
      ]),
    ).toBe("2026-12-25T10:01:00Z");
  });
  it("is null when nothing is waiting", () => {
    expect(waitingSince([])).toBeNull();
    expect(waitingSince([{ status: "served", sent_at: "2026-12-25T09:00:00Z" }])).toBeNull();
    expect(waitingSince([{ status: "sent", sent_at: null }])).toBeNull();
  });
});

describe("matchesOrderSearch", () => {
  const t = (number: number, tableLabel: string) => ({ number, tableLabel });

  it('"7" finds table 7 but neither order #57 nor table 17', () => {
    expect(matchesOrderSearch("7", t(12, "7"))).toBe(true);
    expect(matchesOrderSearch("7", t(57, "S3"))).toBe(false);
    expect(matchesOrderSearch("7", t(40, "17"))).toBe(false);
    expect(matchesOrderSearch("7", t(7, "S3"))).toBe(true); // order #7 itself
  });

  it('"52" finds order #52 and table 52, with or without #', () => {
    expect(matchesOrderSearch("52", t(52, "S1"))).toBe(true);
    expect(matchesOrderSearch("#52", t(52, "S1"))).toBe(true);
    expect(matchesOrderSearch("52", t(1, "52"))).toBe(true);
    expect(matchesOrderSearch("#52", t(1, "52"))).toBe(true);
    expect(matchesOrderSearch("52", t(520, "S52"))).toBe(false);
    expect(matchesOrderSearch("5", t(52, "52"))).toBe(false);
  });

  it("matches a number typed with leading zeros", () => {
    expect(matchesOrderSearch("007", t(7, "S1"))).toBe(true);
  });

  it("matches text at the start of a table label, ignoring case and the Masa/Table prefix", () => {
    expect(matchesOrderSearch("s1", t(1, "S1"))).toBe(true);
    expect(matchesOrderSearch("S", t(1, "S12"))).toBe(true);
    expect(matchesOrderSearch("12", t(1, "S12"))).toBe(false); // digits: exact only
    expect(matchesOrderSearch("ter", t(1, "Terasa 3"))).toBe(true);
    expect(matchesOrderSearch("asa", t(1, "Terasa 3"))).toBe(false); // start only
    expect(matchesOrderSearch("masa b2", t(1, "Table B2"))).toBe(true);
    expect(matchesOrderSearch("table b", t(1, "Masa B2"))).toBe(true);
    expect(matchesOrderSearch("b2", t(1, "Masa B2"))).toBe(true);
    // not a digits-only query, so the text rule applies to the bare labels
    expect(matchesOrderSearch("masa 7", t(1, "7"))).toBe(true);
    expect(matchesOrderSearch("masa 7", t(1, "17"))).toBe(false);
  });

  it("matches everything for an empty query", () => {
    expect(matchesOrderSearch("", t(1, "S1"))).toBe(true);
    expect(matchesOrderSearch("   ", t(1, "S1"))).toBe(true);
  });

  it("matches a bare prefix word against every table", () => {
    expect(matchesOrderSearch("masa", t(1, "S1"))).toBe(true);
  });
});

describe("sortOrdersDefault", () => {
  const o = (id: string, waiting: string | null, opened: string) => ({
    id,
    waitingSince: waiting,
    openedAt: `2026-12-25T${opened}:00Z`,
  });
  const w = (t: string) => `2026-12-25T${t}:00Z`;

  it("puts waiting orders first, longest wait first, then the rest oldest opened first", () => {
    const sorted = sortOrdersDefault([
      o("idle-late", null, "11:00"),
      o("wait-short", w("11:30"), "10:00"),
      o("idle-early", null, "09:00"),
      o("wait-long", w("10:15"), "10:30"),
    ]);
    expect(sorted.map((x) => x.id)).toEqual(["wait-long", "wait-short", "idle-early", "idle-late"]);
  });

  it("breaks ties by opening time, then id, and does not mutate the input", () => {
    const input = [
      o("b", w("10:00"), "10:00"),
      o("a", w("10:00"), "10:00"),
      o("c", w("10:00"), "09:00"),
    ];
    const copy = [...input];
    expect(sortOrdersDefault(input).map((x) => x.id)).toEqual(["c", "a", "b"]);
    expect(input).toEqual(copy);
  });

  it("handles an empty list", () => {
    expect(sortOrdersDefault([])).toEqual([]);
  });
});

describe("filters", () => {
  const orders = (...states: OrderState[]) => states.map((s) => ({ state: s }));

  it("counts per chip; the counts need not add up to All", () => {
    const counts = filterCounts(
      orders(
        "ready",
        "ready",
        "preparing",
        "bill_requested",
        "served",
        "sent",
        "not_sent",
        "no_items",
      ),
    );
    expect(counts).toEqual({ all: 8, preparing: 1, ready: 2, bill_requested: 1, served: 1 });
  });

  it("is all zero for an empty list", () => {
    expect(filterCounts([])).toEqual({
      all: 0,
      preparing: 0,
      ready: 0,
      bill_requested: 0,
      served: 0,
    });
  });

  it("matches a chip by state", () => {
    expect(matchesFilter("all", "sent")).toBe(true);
    expect(matchesFilter("ready", "ready")).toBe(true);
    expect(matchesFilter("ready", "preparing")).toBe(false);
  });
});
