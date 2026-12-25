import type { QueueFreeTable } from "@repo/shared";
import { describe, expect, it } from "vitest";
import type { QueueEtaInputs } from "./eta";
import {
  defaultTableId,
  moveOptions,
  orderTablesForEntry,
  parseBounded,
  parseParty,
  previewWalkIn,
  roleMayEditQueueSettings,
  waitedMinutes,
} from "./staff-view";

const table = (id: string, area: string, over: Partial<QueueFreeTable> = {}): QueueFreeTable => ({
  table_id: id,
  label: id,
  seats: 4,
  area_id: area,
  reserved_at: null,
  ...over,
});

describe("roles", () => {
  it("lets only owner and manager edit the settings", () => {
    expect(roleMayEditQueueSettings("owner")).toBe(true);
    expect(roleMayEditQueueSettings("manager")).toBe(true);
    expect(roleMayEditQueueSettings("host")).toBe(false);
    expect(roleMayEditQueueSettings("waiter")).toBe(false);
  });
});

describe("orderTablesForEntry", () => {
  const tables = [table("T1", "salon"), table("T2", "terrace"), table("T3", "salon")];
  it("puts the preferred area first and keeps the server order inside each group", () => {
    expect(orderTablesForEntry(tables, "terrace").map((t) => t.table_id)).toEqual([
      "T2",
      "T1",
      "T3",
    ]);
    expect(orderTablesForEntry(tables, "salon").map((t) => t.table_id)).toEqual(["T1", "T3", "T2"]);
  });
  it("keeps the order for Anywhere and does not mutate the input", () => {
    expect(orderTablesForEntry(tables, null).map((t) => t.table_id)).toEqual(["T1", "T2", "T3"]);
    expect(tables.map((t) => t.table_id)).toEqual(["T1", "T2", "T3"]);
  });
});

describe("defaultTableId", () => {
  const ordered = [
    table("T1", "a", { reserved_at: "2027-01-10T20:30:00Z" }),
    table("T2", "a"),
    table("T3", "a"),
  ];
  it("prefers the table chosen at the call", () => {
    expect(defaultTableId(ordered, "T3")).toBe("T3");
  });
  it("ignores a called table that is no longer offered", () => {
    expect(defaultTableId(ordered, "GONE")).toBe("T2");
  });
  it("skips a table reserved soon, falls back to it when all are reserved, null when none", () => {
    expect(defaultTableId(ordered, null)).toBe("T2");
    expect(defaultTableId([ordered[0]!], null)).toBe("T1");
    expect(defaultTableId([], null)).toBeNull();
  });
});

describe("waitedMinutes", () => {
  it("counts whole minutes and never goes negative", () => {
    const joined = "2027-01-10T18:00:00Z";
    expect(waitedMinutes(joined, Date.parse("2027-01-10T18:16:59Z"))).toBe(16);
    expect(waitedMinutes(joined, Date.parse("2027-01-10T17:00:00Z"))).toBe(0);
    expect(waitedMinutes("nope", Date.now())).toBe(0);
  });
});

describe("previewWalkIn", () => {
  const NOW = "2027-01-10T18:00:00Z";
  const inputs: QueueEtaInputs = {
    server_now: NOW,
    avg_turn_minutes: 60,
    tables: [{ capacity: 4, area_id: null, free_at: null }],
    entries: [{ party: 2, area_id: null, position: 1 }],
  };
  it("gives the next position and the estimate behind the groups already waiting", () => {
    expect(previewWalkIn(inputs, 2, null, Date.parse(NOW))).toEqual({
      position: 2,
      eta_minutes: 60,
    });
  });
  it("is position 1 on an empty queue, free now", () => {
    expect(previewWalkIn({ ...inputs, entries: [] }, 2, null, Date.parse(NOW))).toEqual({
      position: 1,
      eta_minutes: 0,
    });
  });
  it("says null (ask the staff) when no table can fit the party", () => {
    expect(previewWalkIn(inputs, 12, null, Date.parse(NOW))?.eta_minutes).toBeNull();
  });
  it("is null for an unreadable instant", () => {
    expect(previewWalkIn(inputs, 2, null, Number.NaN)).toBeNull();
  });
});

describe("moveOptions", () => {
  it("allows up unless first and down unless last, only for waiting groups", () => {
    expect(moveOptions("waiting", 1, 3)).toEqual({ up: false, down: true });
    expect(moveOptions("waiting", 2, 3)).toEqual({ up: true, down: true });
    expect(moveOptions("waiting", 3, 3)).toEqual({ up: true, down: false });
    expect(moveOptions("called", null, 3)).toEqual({ up: false, down: false });
  });
});

describe("parsers", () => {
  it("parseParty accepts whole numbers within the limit", () => {
    expect(parseParty(" 4 ", 8)).toBe(4);
    expect(parseParty("9", 8)).toBeNull();
    expect(parseParty("0", 8)).toBeNull();
    expect(parseParty("2.5", 8)).toBeNull();
    expect(parseParty("", 8)).toBeNull();
  });
  it("parseBounded checks the range", () => {
    expect(parseBounded("60", 5, 240)).toBe(60);
    expect(parseBounded("4", 5, 240)).toBeNull();
    expect(parseBounded("-5", 5, 240)).toBeNull();
  });
});
