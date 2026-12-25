import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ActivityRow } from "@repo/shared";
import { makeActivityRow } from "@/lib/domain/activity/fixtures";

const TENANT = {
  id: "11111111-1111-4111-8111-111111111111",
  slug: "bistro",
  timezone: "Europe/Bucharest",
  format: { currency: "RON" },
};
const TABLE = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const OLD_TABLE = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const ANA = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const GONE = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
const NOW = new Date("2026-12-25T10:00:00Z");

const m = vi.hoisted(() => ({
  requireManagePage: vi.fn(),
  redirectToManageUnlock: vi.fn(),
  rpc: vi.fn(),
  tables: vi.fn(),
  notFound: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ notFound: m.notFound }));
vi.mock("@/lib/auth/require-manage", () => ({
  requireManagePage: m.requireManagePage,
  redirectToManageUnlock: m.redirectToManageUnlock,
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    rpc: (n: string, a: unknown) => m.rpc(n, a),
    from: () => ({ select: () => ({ eq: () => m.tables() }) }),
  }),
}));

import { loadActivityFeed, loadOrderTimeline, staffOptions, tableOptions } from "./activity";

const gateWith = (features: string[]) => ({ tenant: TENANT, features });
const FULL = ["menu_admin", "pos", "reservations", "queue"];
const actor = (
  user_id: string,
  name: string | null,
  active = true,
  role: string | null = "waiter",
) => ({
  user_id,
  name,
  role,
  active,
});
const TS = "2026-12-24T19:32:00.123456+00:00";
const feedOf = (rows: ActivityRow[], next: unknown = null) => ({ rows, next });

function route(over: { feed?: unknown; staff?: unknown } = {}) {
  m.rpc.mockImplementation(async (name: string) => {
    if (name === "manage_activity_actors")
      return over.staff ?? { data: { actors: [actor(ANA, "Ana Pop")] }, error: null };
    return over.feed ?? { data: feedOf([makeActivityRow()]), error: null };
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  m.requireManagePage.mockResolvedValue(gateWith(FULL));
  m.tables.mockResolvedValue({
    data: [
      { id: TABLE, label: "T4", archived_at: null },
      { id: OLD_TABLE, label: "T4", archived_at: "2026-11-01T00:00:00+00:00" },
    ],
    error: null,
  });
  m.redirectToManageUnlock.mockImplementation(() => {
    throw new Error("NEXT_REDIRECT");
  });
  m.notFound.mockImplementation(() => {
    throw new Error("NEXT_NOT_FOUND");
  });
  route();
});

const feedCall = () => m.rpc.mock.calls.find((c) => c[0] === "manage_activity_feed")?.[1];

describe("loadActivityFeed", () => {
  it("asks the feed for the last 7 days of the route's tenant and shapes the page", async () => {
    const r = await loadActivityFeed("bistro", {}, { now: NOW });
    expect(feedCall()).toEqual({
      p_tenant_id: TENANT.id,
      p_from: "2026-12-18T22:00:00.000Z",
      p_to: "2026-12-25T22:00:00.000Z",
    });
    expect(r).toMatchObject({
      ok: true,
      data: {
        reset: false,
        filtered: false,
        paged: false,
        next: null,
        hasBookings: true,
        hasQueue: true,
      },
    });
    expect(m.requireManagePage).toHaveBeenCalledWith("bistro", "menu_admin", {
      next: "/manage/activity",
    });
  });

  it("passes parsed filters and the cursor as typed arguments", async () => {
    const cursor = Buffer.from(JSON.stringify({ t: TS, s: "queue", id: "q1" })).toString(
      "base64url",
    );
    await loadActivityFeed(
      "bistro",
      { table: TABLE, order: "58", staff: ANA, g: ["orders", "lines"], cursor },
      { now: NOW },
    );
    expect(feedCall()).toMatchObject({
      p_table_id: TABLE,
      p_order_number: 58,
      p_actor_user_id: ANA,
      p_groups: ["orders", "lines"],
      p_cursor_at: TS,
      p_cursor_source: "queue",
      p_cursor_id: "q1",
    });
  });

  it("never sends a client tenant id", async () => {
    await loadActivityFeed("bistro", { tenant_id: "x", p_tenant_id: "y" }, { now: NOW });
    expect(feedCall().p_tenant_id).toBe(TENANT.id);
    expect(JSON.stringify(feedCall())).not.toContain('"x"');
  });

  it("resets a bad URL to the defaults without calling the database with it", async () => {
    const r = await loadActivityFeed("bistro", { from: "nope", table: TABLE }, { now: NOW });
    expect(r).toMatchObject({ ok: true, data: { reset: true, filtered: false } });
    expect(feedCall().p_table_id).toBeUndefined();
  });

  it("resets and asks again when the database answers MG015", async () => {
    let n = 0;
    m.rpc.mockImplementation(async (name: string) => {
      if (name === "manage_activity_actors") return { data: { actors: [] }, error: null };
      n += 1;
      return n === 1 ? { data: null, error: { code: "MG015" } } : { data: feedOf([]), error: null };
    });
    const r = await loadActivityFeed("bistro", { table: TABLE }, { now: NOW });
    expect(r).toMatchObject({ ok: true, data: { reset: true, rows: [] } });
    expect(n).toBe(2);
  });

  it("says not_in_plan from the member's features and from PL001", async () => {
    m.requireManagePage.mockResolvedValue(gateWith(["menu_admin"]));
    expect(await loadActivityFeed("bistro", {}, { now: NOW })).toMatchObject({
      ok: false,
      error: "not_in_plan",
      plan: "service",
    });
    expect(m.rpc).not.toHaveBeenCalled();

    m.requireManagePage.mockResolvedValue(gateWith(FULL));
    route({ feed: { data: null, error: { code: "PL001" } } });
    expect(await loadActivityFeed("bistro", {}, { now: NOW })).toMatchObject({
      ok: false,
      error: "not_in_plan",
    });
  });

  it("sends MG017 to the unlock form, coming back to the same filters", async () => {
    route({ feed: { data: null, error: { code: "MG017" } } });
    await expect(
      loadActivityFeed("bistro", { order: "58", g: ["orders"] }, { now: NOW }),
    ).rejects.toThrow("NEXT_REDIRECT");
    expect(m.redirectToManageUnlock).toHaveBeenCalledWith(
      "bistro",
      "/manage/activity?order=58&g=orders",
    );
  });

  it("maps 42501 and other errors, and an answer of the wrong shape", async () => {
    route({ feed: { data: null, error: { code: "42501" } } });
    expect(await loadActivityFeed("bistro", {}, { now: NOW })).toEqual({
      ok: false,
      error: "forbidden",
    });
    route({ feed: { data: null, error: { code: "XX000" } } });
    expect(await loadActivityFeed("bistro", {}, { now: NOW })).toEqual({
      ok: false,
      error: "unavailable",
    });
    route({ feed: { data: { rows: [{ nope: 1 }], next: null }, error: null } });
    expect(await loadActivityFeed("bistro", {}, { now: NOW })).toEqual({
      ok: false,
      error: "unavailable",
    });
  });

  it("loads the actors in parallel with the feed and lists tables with archived ones marked", async () => {
    route({
      staff: {
        data: {
          actors: [
            actor(ANA, "Ana Pop"),
            actor(GONE, "Dan Rus", false),
            actor("ffffffff-ffff-4fff-8fff-ffffffffffff", null, false, null),
          ],
        },
        error: null,
      },
    });
    const r = await loadActivityFeed("bistro", {}, { now: NOW });
    if (!r.ok) throw new Error("expected ok");
    expect(m.rpc).toHaveBeenCalledWith("manage_activity_actors", { p_tenant_id: TENANT.id });
    expect(r.data.options.tables).toEqual([
      { id: TABLE, label: "T4", archived: false },
      { id: OLD_TABLE, label: "T4", archived: true },
    ]);
    expect(r.data.options.staff.map((s) => s.label)).toEqual([
      "Ana Pop (Waiter)",
      "Dan Rus (former staff)",
      "Former staff",
    ]);
  });

  it("sends MG017 from the actors list to the unlock form too, and maps its other errors", async () => {
    route({ staff: { data: null, error: { code: "MG017" } } });
    await expect(loadActivityFeed("bistro", {}, { now: NOW })).rejects.toThrow("NEXT_REDIRECT");
    route({ staff: { data: null, error: { code: "42501" } } });
    expect(await loadActivityFeed("bistro", {}, { now: NOW })).toEqual({
      ok: false,
      error: "forbidden",
    });
    route({ staff: { data: { actors: [{ nope: 1 }] }, error: null } });
    expect(await loadActivityFeed("bistro", {}, { now: NOW })).toEqual({
      ok: false,
      error: "unavailable",
    });
  });
});

describe("filter option helpers", () => {
  it("keeps a selected staff id nobody knows, as Former staff", () => {
    expect(staffOptions([], GONE)).toEqual([{ id: GONE, label: "Former staff" }]);
  });
  it("sorts tables naturally, archived last", () => {
    const t = (id: string, label: string, archived_at: string | null) => ({
      id,
      label,
      archived_at,
    });
    expect(
      tableOptions([
        t("1", "T10", null),
        t("2", "T2", null),
        t("3", "A1", "2026-01-01T00:00:00+00:00"),
      ]).map((x) => x.label),
    ).toEqual(["T2", "T10", "A1"]);
  });
});

describe("loadOrderTimeline", () => {
  const ORDER = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const result = (rows: ActivityRow[] = [makeActivityRow()], truncated = false) => ({
    order: {
      id: ORDER,
      number: 58,
      status: "closed",
      table_id: TABLE,
      table_label: "T4",
      opened_at: TS,
      closed_at: TS,
    },
    rows,
    truncated,
  });

  it("loads the timeline of the route's tenant", async () => {
    m.rpc.mockResolvedValue({ data: result([], true), error: null });
    const r = await loadOrderTimeline("bistro", ORDER);
    expect(m.rpc).toHaveBeenCalledWith("manage_order_timeline", {
      p_tenant_id: TENANT.id,
      p_order_id: ORDER,
    });
    expect(r).toMatchObject({ ok: true, data: { truncated: true, timezone: "Europe/Bucharest" } });
    expect(m.requireManagePage).toHaveBeenCalledWith("bistro", "menu_admin", {
      next: `/manage/activity/orders/${ORDER}`,
    });
  });

  it("is a 404 for MG016 and for an id that is not a uuid, without calling the database", async () => {
    m.rpc.mockResolvedValue({ data: null, error: { code: "MG016" } });
    await expect(loadOrderTimeline("bistro", ORDER)).rejects.toThrow("NEXT_NOT_FOUND");
    m.rpc.mockClear();
    await expect(loadOrderTimeline("bistro", "58")).rejects.toThrow("NEXT_NOT_FOUND");
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("maps plan, unlock and failure", async () => {
    m.requireManagePage.mockResolvedValue(gateWith(["menu_admin"]));
    expect(await loadOrderTimeline("bistro", ORDER)).toMatchObject({ error: "not_in_plan" });
    m.requireManagePage.mockResolvedValue(gateWith(FULL));
    m.rpc.mockResolvedValue({ data: null, error: { code: "MG017" } });
    await expect(loadOrderTimeline("bistro", ORDER)).rejects.toThrow("NEXT_REDIRECT");
    m.rpc.mockResolvedValue({ data: null, error: { code: "42501" } });
    expect(await loadOrderTimeline("bistro", ORDER)).toEqual({ ok: false, error: "forbidden" });
    m.rpc.mockResolvedValue({ data: { order: 1 }, error: null });
    expect(await loadOrderTimeline("bistro", ORDER)).toEqual({ ok: false, error: "unavailable" });
  });
});
