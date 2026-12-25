import { ACTION_GROUPS, encodeActivityCursor, toActivityFeedArgs } from "@repo/shared";
import { describe, expect, it } from "vitest";
import { activityQuery, defaultActivityForm, parseActivityQuery } from "./filters";

const BUC = "Europe/Bucharest";
const NOW = new Date("2026-12-25T10:00:00Z");
const TABLE = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const STAFF = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const parse = (p: Record<string, string | string[] | undefined>) => parseActivityQuery(p, BUC, NOW);

describe("parseActivityQuery", () => {
  it("defaults to the last 7 days in the restaurant's zone, all groups, no filters", () => {
    const r = parse({});
    expect(r.form).toMatchObject({ from: "2026-12-19", to: "2026-12-25", groups: ACTION_GROUPS });
    expect(r.input.filters).toEqual({
      from: "2026-12-18T22:00:00.000Z",
      to: "2026-12-25T22:00:00.000Z",
    });
    expect(r.invalid).toBe(false);
    expect(r.filtered).toBe(false);
  });

  it("turns the days into instants: to is inclusive, so it ends at the start of the next day", () => {
    const r = parse({ from: "2026-12-01", to: "2026-12-01" });
    expect(r.input.filters).toMatchObject({
      from: "2026-11-30T22:00:00.000Z",
      to: "2026-12-01T22:00:00.000Z",
    });
    expect(r.filtered).toBe(true);
  });

  it("reads table, order number, staff and groups", () => {
    const r = parse({
      table: TABLE,
      order: "58",
      staff: STAFF,
      g: ["orders", "payments", "orders"],
    });
    expect(r.input.filters).toMatchObject({
      table_id: TABLE,
      order_number: 58,
      staff_id: STAFF,
      groups: ["orders", "payments"],
    });
    expect(r.filtered).toBe(true);
  });

  it("treats every group, or none, as no group filter", () => {
    expect(parse({ g: [...ACTION_GROUPS] }).input.filters.groups).toBeUndefined();
    expect(parse({ g: [...ACTION_GROUPS] }).filtered).toBe(false);
    expect(parse({}).input.filters.groups).toBeUndefined();
  });

  it.each([
    ["a date that does not exist", { from: "2026-02-30" }],
    ["a date in the wrong format", { to: "25/12/2026" }],
    ["a range that ends before it starts", { from: "2026-12-10", to: "2026-12-01" }],
    ["a range over 12 months", { from: "2025-01-01", to: "2026-12-25" }],
    ["an unknown group", { g: "orders,lines" }],
    ["an order number that is not a number", { order: "58a" }],
    ["order number zero", { order: "0" }],
    ["an order number past int4", { order: "99999999999" }],
    ["a table that is not an id", { table: "T4" }],
    ["a staff that is not an id", { staff: "' or 1=1" }],
    ["a cursor that is not ours", { cursor: "bm90LWpzb24" }],
    ["a cursor with bad characters", { cursor: "a b+c/" }],
  ])("resets everything on %s", (_name, params) => {
    const r = parse({ table: TABLE, ...params });
    expect(r.invalid).toBe(true);
    expect(r.form).toEqual(defaultActivityForm(BUC, NOW));
    expect(r.input.filters.table_id).toBeUndefined();
    expect(r.input.cursor).toBeUndefined();
    expect(r.filtered).toBe(false);
  });

  it("round-trips the cursor through the URL", () => {
    const cursor = {
      t: "2026-12-24T19:32:00.123456+00:00",
      s: "activity" as const,
      id: "0000000000000000042",
    };
    const token = encodeActivityCursor(cursor);
    const r = parse({ cursor: token });
    expect(r.invalid).toBe(false);
    expect(r.input.cursor).toEqual(cursor);
    const args = toActivityFeedArgs("t", r.input);
    expect(args).toMatchObject({
      p_cursor_at: cursor.t,
      p_cursor_source: "activity",
      p_cursor_id: cursor.id,
    });
  });
});

describe("activityQuery", () => {
  it("is empty for the defaults and carries what differs", () => {
    expect(activityQuery(defaultActivityForm(BUC, NOW), BUC, NOW)).toBe("");
    const form = { ...parse({ table: TABLE, order: "5", g: ["orders", "lines"] }).form };
    const q = activityQuery(form, BUC, NOW);
    expect(q).toBe(`?table=${TABLE}&order=5&g=orders&g=lines`);
  });

  it("a Load more link parses back to the same filters and the cursor", () => {
    const first = parse({ from: "2026-12-01", to: "2026-12-20", staff: STAFF, g: ["payments"] });
    const cursor = { t: "2026-12-10T10:00:00.000000+00:00", s: "queue" as const, id: "abc" };
    const url = new URLSearchParams(activityQuery(first.form, BUC, NOW, cursor));
    const again = parse({
      from: url.get("from") ?? undefined,
      to: url.get("to") ?? undefined,
      staff: url.get("staff") ?? undefined,
      g: url.getAll("g"),
      cursor: url.get("cursor") ?? undefined,
    });
    expect(again.invalid).toBe(false);
    expect(again.input.filters).toEqual(first.input.filters);
    expect(again.input.cursor).toEqual(cursor);
  });
});
