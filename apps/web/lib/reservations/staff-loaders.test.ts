import { beforeEach, describe, expect, it, vi } from "vitest";

const T = "11111111-1111-4111-8111-111111111111";
const TABLE = "22222222-2222-4222-8222-222222222222";
const R1 = "33333333-3333-4333-8333-333333333333";

const h = vi.hoisted(() => {
  const results: Record<string, { data: unknown; error: unknown }> = {};
  const calls: { table: string; ops: [string, ...unknown[]][] }[] = [];
  const from = (table: string) => {
    const call = { table, ops: [] as [string, ...unknown[]][] };
    calls.push(call);
    const chain: Record<string, unknown> = {};
    for (const op of ["select", "eq", "in", "gte", "lt", "lte", "gt", "not", "order", "limit"]) {
      chain[op] = (...a: unknown[]) => {
        call.ops.push([op, ...a]);
        return chain;
      };
    }
    chain.then = (resolve: (v: unknown) => unknown) =>
      resolve(results[table] ?? { data: [], error: null });
    return chain;
  };
  return {
    results,
    calls,
    from,
    rpc: vi.fn(),
    requireFeature: vi.fn(),
    getMembership: vi.fn(),
    getTenantBySlug: vi.fn(),
  };
});

vi.mock("server-only", () => ({}));
vi.mock("@/lib/plans/require-feature", () => ({ requireFeature: h.requireFeature }));
vi.mock("@/lib/tenant/get-membership", () => ({ getMembership: h.getMembership }));
vi.mock("@/lib/tenant/get-tenant", () => ({ getTenantBySlug: h.getTenantBySlug }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ from: h.from, rpc: h.rpc }),
}));

import { getFreeTables, getReservedBadges, getStaffDay } from "./staff-loaders";

const settings = {
  tenant_id: T,
  duration: 120,
  min_lead: 60,
  horizon_days: 14,
  max_party: 8,
  auto_confirm_max: 6,
  accepting: true,
  created_at: "2027-01-01T00:00:00+00:00",
  updated_at: "2027-01-01T00:00:00+00:00",
};
const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString();

beforeEach(() => {
  vi.clearAllMocks();
  h.calls.length = 0;
  for (const k of Object.keys(h.results)) delete h.results[k];
  h.getTenantBySlug.mockResolvedValue({ id: T, slug: "bistro", timezone: "Europe/Bucharest" });
  h.requireFeature.mockResolvedValue({
    tenant: { id: T, slug: "bistro", timezone: "Europe/Bucharest" },
    role: "host",
  });
  h.getMembership.mockResolvedValue({ role: "waiter", features: ["pos", "reservations"] });
  h.rpc.mockResolvedValue({ data: settings, error: null });
});

describe("getStaffDay: tables (spec 006 AC 17)", () => {
  it("keeps archived tables out of the pickers and returns their labels for history", async () => {
    h.results.dining_tables = {
      error: null,
      data: [
        { id: TABLE, label: "T1", seats: 4, archived_at: null },
        { id: R1, label: "Old 9", seats: 2, archived_at: "2027-01-02T10:00:00+00:00" },
      ],
    };
    const day = await getStaffDay("bistro");
    expect(day.tables).toEqual([{ id: TABLE, label: "T1", seats: 4 }]);
    expect(day.archivedTables).toEqual([{ id: R1, label: "Old 9" }]);
  });

  it("reads the tables of the route tenant only", async () => {
    await getStaffDay("bistro");
    const call = h.calls.find((c) => c.table === "dining_tables")!;
    expect(call.ops).toContainEqual(["eq", "tenant_id", T]);
  });
});

describe("getStaffDay", () => {
  it("accepts the defaults record the database answers for a restaurant with no settings row (#247)", async () => {
    // reservation_get_settings answers a defaults record when no row exists; it carries timestamps like a stored row.
    h.rpc.mockResolvedValue({
      data: {
        ...settings,
        created_at: "2027-02-01T10:00:00+00:00",
        updated_at: "2027-02-01T10:00:00+00:00",
      },
      error: null,
    });
    const day = await getStaffDay("bistro");
    expect(day.settings).toMatchObject({
      duration: 120,
      min_lead: 60,
      horizon_days: 14,
      max_party: 8,
    });
  });

  it("refuses a settings record without timestamps, which the database no longer sends (#247)", async () => {
    h.rpc.mockResolvedValue({
      data: { ...settings, created_at: null, updated_at: null },
      error: null,
    });
    await expect(getStaffDay("bistro")).rejects.toThrow();
  });

  it("gates on the feature and the four staff roles", async () => {
    await getStaffDay("bistro");
    expect(h.requireFeature).toHaveBeenCalledWith("bistro", "reservations", [
      "owner",
      "manager",
      "host",
      "waiter",
    ]);
  });

  it("lists only unsent messages, shows stale queued rows as failed, oldest first", async () => {
    h.results.notifications = {
      error: null,
      data: [
        {
          id: "a1a1a1a1-a1a1-41a1-81a1-a1a1a1a1a1a1",
          reservation_id: R1,
          channel: "email",
          template: "reservation_confirmed",
          status: "queued",
          attempts: 1,
          last_error: null,
          redacted_at: null,
          created_at: ago(6),
          updated_at: ago(6),
        },
        {
          id: "b1b1b1b1-b1b1-41b1-81b1-b1b1b1b1b1b1",
          reservation_id: R1,
          channel: "phone",
          template: "reservation_cancelled",
          status: "queued",
          attempts: 1,
          last_error: null,
          redacted_at: null,
          created_at: ago(1),
          updated_at: ago(1),
        },
        {
          id: "c1c1c1c1-c1c1-41c1-81c1-c1c1c1c1c1c1",
          reservation_id: R1,
          channel: "email",
          template: "reservation_declined",
          status: "held",
          attempts: 1,
          last_error: null,
          redacted_at: "2027-01-11T00:00:00Z",
          created_at: ago(1000),
          updated_at: ago(1000),
        },
      ],
    };
    h.results.reservations = { error: null, data: [] };
    const snap = await getStaffDay("bistro");
    expect(snap.messages.map((x) => x.status)).toEqual(["failed", "queued", "held"]);
    // a redacted row is flagged, so the list says "Address erased" (spec 007 AC 4)
    expect(snap.messages.map((x) => x.redacted_at !== null)).toEqual([false, false, true]);
    const outbox = h.calls.find((c) => c.table === "notifications")!;
    expect(outbox.ops).toContainEqual(["in", "status", ["queued", "sending", "held", "failed"]]);
    expect(outbox.ops).toContainEqual(["order", "created_at"]);
    expect(outbox.ops).toContainEqual(["eq", "tenant_id", T]);
  });

  it("selects explicit columns on reservations, never * or the token hash", async () => {
    await getStaffDay("bistro");
    for (const c of h.calls.filter((c) => c.table === "reservations")) {
      const cols = String(c.ops.find((o) => o[0] === "select")?.[1]);
      expect(cols).not.toContain("*");
      expect(cols).not.toContain("manage_token_hash");
    }
  });

  it("limits To confirm to requests that have not started", async () => {
    await getStaffDay("bistro");
    const toConfirm = h.calls
      .filter((c) => c.table === "reservations")
      .find((c) => c.ops.some((o) => o[0] === "eq" && o[1] === "status" && o[2] === "requested"))!;
    expect(toConfirm.ops.some((o) => o[0] === "gte" && o[1] === "starts_at")).toBe(true);
  });

  it("bounds the day in the tenant's time zone and falls back to today for a bad day", async () => {
    const snap = await getStaffDay("bistro", "2027-01-10");
    expect(snap.day).toBe("2027-01-10");
    const day = h.calls.find((c) => c.table === "reservations")!;
    expect(day.ops).toContainEqual(["gte", "starts_at", "2027-01-09T22:00:00.000Z"]);
    expect(day.ops).toContainEqual(["lt", "starts_at", "2027-01-10T22:00:00.000Z"]);
    const bad = await getStaffDay("bistro", "2027-02-30");
    expect(bad.day).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(bad.day).not.toBe("2027-02-30");
  });
});

describe("getReservedBadges", () => {
  const rows = (start: string, end: string) => ({
    error: null,
    data: [{ table_id: TABLE, starts_at: start, ends_at: end }],
  });
  const soon = () =>
    rows(
      new Date(Date.now() + 30 * 60_000).toISOString(),
      new Date(Date.now() + 150 * 60_000).toISOString(),
    );

  it("returns the table with its start", async () => {
    const r = soon();
    h.results.reservations = r;
    expect(await getReservedBadges("bistro")).toEqual([
      { tableId: TABLE, startsAt: r.data[0]!.starts_at },
    ]);
  });

  it("returns nothing, not an error, without the feature (Service plan)", async () => {
    h.getMembership.mockResolvedValue({ role: "waiter", features: ["pos"] });
    h.results.reservations = soon();
    expect(await getReservedBadges("bistro")).toEqual([]);
    expect(h.rpc).not.toHaveBeenCalled();
    expect(h.calls.filter((c) => c.table === "reservations")).toHaveLength(0);
  });

  it("returns nothing for a signed-out visitor, a non-member and the kitchen role", async () => {
    h.results.reservations = soon();
    h.getMembership.mockResolvedValue(null);
    expect(await getReservedBadges("bistro")).toEqual([]);
    h.getMembership.mockResolvedValue({ role: "kitchen", features: ["pos", "reservations"] });
    expect(await getReservedBadges("bistro")).toEqual([]);
  });

  it("returns nothing when a read fails", async () => {
    h.rpc.mockResolvedValue({ data: null, error: { message: "x" } });
    expect(await getReservedBadges("bistro")).toEqual([]);
    h.rpc.mockResolvedValue({ data: settings, error: null });
    h.results.reservations = { data: null, error: { message: "x" } };
    expect(await getReservedBadges("bistro")).toEqual([]);
  });

  it("asks only for booked bookings of the tenant that still hold a table", async () => {
    h.results.reservations = { error: null, data: [] };
    await getReservedBadges("bistro");
    const c = h.calls.find((x) => x.table === "reservations")!;
    expect(c.ops).toContainEqual(["eq", "status", "booked"]);
    expect(c.ops).toContainEqual(["eq", "tenant_id", T]);
  });
});

describe("getFreeTables", () => {
  it("validates the query and calls the function with the route tenant", async () => {
    h.rpc.mockResolvedValue({ data: [{ table_id: TABLE, label: "4", seats: 4 }], error: null });
    const ok = await getFreeTables("bistro", { starts_at: "2027-01-10T18:00:00+00:00", party: 3 });
    expect(ok).toEqual({ ok: true, data: [{ table_id: TABLE, label: "4", seats: 4 }] });
    expect(h.rpc).toHaveBeenCalledWith("reservation_free_tables", {
      p_tenant_id: T,
      p_starts_at: "2027-01-10T18:00:00+00:00",
      p_party: 3,
    });
    expect(await getFreeTables("bistro", { starts_at: "x", party: 3 })).toMatchObject({
      ok: false,
    });
  });
});
