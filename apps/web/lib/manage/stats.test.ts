import { beforeEach, describe, expect, it, vi } from "vitest";

const TENANT = {
  id: "11111111-1111-4111-8111-111111111111",
  slug: "bistro",
  timezone: "Europe/Bucharest",
  format: { currency: "RON" },
};
const TS = "2027-01-15T20:30:00.123456+00:00";

const m = vi.hoisted(() => ({
  requireManagePage: vi.fn(),
  redirectToManageUnlock: vi.fn(),
  rpc: vi.fn(),
  hours: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth/require-manage", () => ({
  requireManagePage: m.requireManagePage,
  redirectToManageUnlock: m.redirectToManageUnlock,
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ rpc: (n: string, a: unknown) => m.rpc(n, a) }),
}));
vi.mock("@/lib/tenant/get-opening-hours", () => ({ getOpeningHours: m.hours }));

import { loadStatsDay, loadStatsRange } from "./stats";

const gateWith = (features: string[]) => ({ tenant: TENANT, features });
const FULL = ["menu_admin", "stats_basic", "stats_full"];
// Fri 2027-01-15 22:30 local (20:30Z, UTC+2)
const NOW = new Date("2027-01-15T20:30:00Z");

const figures = {
  revenue_minor: 10000,
  tips_minor: 500,
  bills: 2,
  covers: 4,
  avg_bill_minor: 5000,
  avg_per_cover_minor: 2500,
};
const dayResult = (day: string, currencies: unknown[] = []) => ({
  day,
  computed_at: TS,
  timezone: "Europe/Bucharest",
  tables_occupied: 3,
  tables_total: 18,
  currencies,
});

beforeEach(() => {
  vi.resetAllMocks();
  m.requireManagePage.mockResolvedValue(gateWith(FULL));
  m.hours.mockResolvedValue([]);
  m.redirectToManageUnlock.mockImplementation(() => {
    throw new Error("NEXT_REDIRECT");
  });
});

describe("loadStatsDay", () => {
  it("defaults to today in the tenant zone and asks the database for it", async () => {
    // 23:30Z is already Saturday in Bucharest
    const now = new Date("2027-01-15T23:30:00Z");
    m.rpc.mockResolvedValue({ data: dayResult("2027-01-16"), error: null });
    const r = await loadStatsDay("bistro", undefined, { now });
    expect(m.rpc).toHaveBeenCalledWith("stats_day", {
      p_tenant_id: TENANT.id,
      p_day: "2027-01-16",
    });
    expect(r).toMatchObject({ ok: true, data: { day: "2027-01-16", isToday: true, nowHour: 1 } });
  });

  it("today is the service day: 01:30 after a Friday opening is still Friday", async () => {
    m.hours.mockResolvedValue([{ weekday: 4, opens_at: "18:00", closes_at: "02:00" }]);
    m.rpc.mockResolvedValue({ data: dayResult("2027-01-15"), error: null });
    await loadStatsDay("bistro", "", { now: new Date("2027-01-15T23:30:00Z") });
    expect(m.rpc).toHaveBeenCalledWith("stats_day", {
      p_tenant_id: TENANT.id,
      p_day: "2027-01-15",
    });
  });

  it("shapes one block per currency, hour buckets without gaps, never summing", async () => {
    const block = (currency: string, hours: unknown[]) => ({
      currency,
      ...figures,
      hours,
      top_items: [{ name: "Pizza", quantity: 3 }],
    });
    m.rpc.mockResolvedValue({
      data: dayResult("2027-01-15", [
        block("RON", [
          { hour: 20, revenue_minor: 6000, tips_minor: 300, bills: 1 },
          { hour: 22, revenue_minor: 4000, tips_minor: 200, bills: 1 },
        ]),
        block("EUR", []),
      ]),
      error: null,
    });
    const r = await loadStatsDay("bistro", "2027-01-15", { now: NOW });
    if (!r.ok) throw new Error("expected ok");
    expect(r.data.blocks.map((b) => b.currency)).toEqual(["RON", "EUR"]);
    expect(r.data.blocks[0]!.hours.map((h) => [h.hour, h.inProgress])).toEqual([
      [20, false],
      [21, false],
      [22, true],
    ]);
    expect(r.data.blocks[1]!.hours).toEqual([
      { hour: 22, revenue_minor: 0, tips_minor: 0, bills: 0, inProgress: true },
    ]);
    expect(r.data).toMatchObject({ tablesOccupied: 3, tablesTotal: 18, isToday: true });
  });

  it("a past day has no hour in progress", async () => {
    m.rpc.mockResolvedValue({ data: dayResult("2027-01-10"), error: null });
    const r = await loadStatsDay("bistro", "2027-01-10", { now: NOW });
    expect(r).toMatchObject({ ok: true, data: { isToday: false, nowHour: null, blocks: [] } });
  });

  it("refuses a day that is not a date without calling the database", async () => {
    for (const bad of ["2027-02-30", "yesterday", "2027-1-5"]) {
      expect(await loadStatsDay("bistro", bad, { now: NOW })).toEqual({
        ok: false,
        error: "invalid_input",
      });
    }
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("Menu plan (no stats_basic): not_in_plan before any query", async () => {
    m.requireManagePage.mockResolvedValue(gateWith(["menu_admin"]));
    expect(await loadStatsDay("bistro")).toEqual({
      ok: false,
      error: "not_in_plan",
      feature: "stats_basic",
      plan: "service",
    });
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("maps database errors: PL001, 22023, 42501, other", async () => {
    const cases: [string, string][] = [
      ["PL001", "not_in_plan"],
      ["22023", "invalid_input"],
      ["42501", "forbidden"],
      ["XX000", "unavailable"],
    ];
    for (const [code, error] of cases) {
      m.rpc.mockResolvedValue({ data: null, error: { code, details: "stats_basic" } });
      expect(await loadStatsDay("bistro", "2027-01-15", { now: NOW })).toMatchObject({
        ok: false,
        error,
      });
    }
  });

  it("MG017 redirects to the unlock form, coming back to next", async () => {
    m.rpc.mockResolvedValue({ data: null, error: { code: "MG017" } });
    await expect(
      loadStatsDay("bistro", "2027-01-15", { now: NOW, next: "/manage?day=2027-01-15" }),
    ).rejects.toThrow("NEXT_REDIRECT");
    expect(m.redirectToManageUnlock).toHaveBeenCalledWith("bistro", "/manage?day=2027-01-15");
  });

  it("a malformed answer is unavailable; unreadable hours too", async () => {
    m.rpc.mockResolvedValue({ data: { day: "2027-01-15" }, error: null });
    expect(await loadStatsDay("bistro", "2027-01-15", { now: NOW })).toEqual({
      ok: false,
      error: "unavailable",
    });
    m.hours.mockRejectedValue(new Error("down"));
    expect(await loadStatsDay("bistro", undefined, { now: NOW })).toEqual({
      ok: false,
      error: "unavailable",
    });
  });
});

describe("loadStatsRange", () => {
  const rangeResult = (from: string, to: string, currencies: unknown[]) => ({
    from,
    to,
    computed_at: TS,
    timezone: "Europe/Bucharest",
    currencies,
  });

  it("week: last 7 days ending today, empty days filled, next link null on today", async () => {
    m.rpc.mockResolvedValue({
      data: rangeResult("2027-01-09", "2027-01-15", [
        {
          currency: "RON",
          totals: figures,
          days: [{ day: "2027-01-12", ...figures }],
          top_items: [],
        },
      ]),
      error: null,
    });
    const r = await loadStatsRange("bistro", "week", undefined, { now: NOW });
    expect(m.rpc).toHaveBeenCalledWith("stats_range", {
      p_tenant_id: TENANT.id,
      p_from: "2027-01-09",
      p_to: "2027-01-15",
    });
    if (!r.ok) throw new Error("expected ok");
    expect(r.data.blocks[0]!.days).toHaveLength(7);
    expect(r.data.blocks[0]!.days.map((d) => d.bills)).toEqual([0, 0, 0, 2, 0, 0, 0]);
    expect(r.data).toMatchObject({
      prevAnchor: "2027-01-08",
      nextAnchor: null,
      today: "2027-01-15",
    });
  });

  it("month on an earlier anchor: 30 days, next clamped to today", async () => {
    m.rpc.mockResolvedValue({ data: rangeResult("2026-12-17", "2027-01-15", []), error: null });
    const r = await loadStatsRange("bistro", "month", "2027-01-05", { now: NOW });
    expect(m.rpc).toHaveBeenCalledWith("stats_range", {
      p_tenant_id: TENANT.id,
      p_from: "2026-12-07",
      p_to: "2027-01-05",
    });
    expect(r).toMatchObject({
      ok: true,
      data: { nextAnchor: "2027-01-15", prevAnchor: "2026-12-06" },
    });
  });

  it("Service plan (no stats_full): not_in_plan naming the Full plan, no query", async () => {
    m.requireManagePage.mockResolvedValue(gateWith(["menu_admin", "stats_basic"]));
    expect(await loadStatsRange("bistro", "week", undefined, { now: NOW })).toEqual({
      ok: false,
      error: "not_in_plan",
      feature: "stats_full",
      plan: "full",
    });
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("refuses an unknown period or anchor", async () => {
    expect(await loadStatsRange("bistro", "year")).toEqual({ ok: false, error: "invalid_input" });
    expect(await loadStatsRange("bistro", "week", "2027-13-01", { now: NOW })).toEqual({
      ok: false,
      error: "invalid_input",
    });
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("maps PL001 to stats_full and MG017 to the unlock redirect", async () => {
    m.rpc.mockResolvedValue({ data: null, error: { code: "PL001", details: "stats_full" } });
    expect(await loadStatsRange("bistro", "week", undefined, { now: NOW })).toMatchObject({
      error: "not_in_plan",
      feature: "stats_full",
    });
    m.rpc.mockResolvedValue({ data: null, error: { code: "MG017" } });
    await expect(loadStatsRange("bistro", "week", undefined, { now: NOW })).rejects.toThrow(
      "NEXT_REDIRECT",
    );
  });
});
