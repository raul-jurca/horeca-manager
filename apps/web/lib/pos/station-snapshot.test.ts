import { beforeEach, describe, expect, it, vi } from "vitest";

const T = "11111111-1111-4111-8111-111111111111";
const O1 = "44444444-4444-4444-8444-444444444444";
const O2 = "55555555-5555-4555-8555-555555555555";
const U1 = "66666666-6666-4666-8666-666666666666";
const U2 = "77777777-7777-4777-8777-777777777777";
const ts = "2026-12-24T10:00:00+00:00";

const h = vi.hoisted(() => {
  const calls: Array<{ table: string; op: string; args: unknown[] }> = [];
  const results: Record<string, Array<{ data: unknown; error: unknown }>> = {};
  const from = (table: string) => {
    const chain: Record<string, unknown> = {};
    for (const op of ["select", "eq", "not", "order", "is", "gte", "in"]) {
      chain[op] = (...args: unknown[]) => {
        calls.push({ table, op, args });
        return chain;
      };
    }
    chain.then = (resolve: (v: unknown) => unknown) => resolve(results[table]?.shift());
    return chain;
  };
  return { calls, results, from, requireMember: vi.fn() };
});

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({
  forbidden: () => {
    throw new Error("FORBIDDEN");
  },
}));
vi.mock("@/lib/auth/require-member", () => ({ requireMember: h.requireMember }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ from: h.from }) }));

import { getStationSnapshot } from "./get-station-snapshot";

const row = (id: string, o: Record<string, unknown> = {}, order: Record<string, unknown> = {}) => ({
  id,
  order_id: O1,
  send_batch: 1,
  station: "kitchen",
  name: "Pizza",
  quantity: 2,
  note: null,
  status: "sent",
  sent_at: ts,
  ready_at: null,
  bumped_at: null,
  void_reason: null,
  orders: {
    id: O1,
    number: 58,
    status: "open",
    opened_by: U1,
    dining_tables: { label: "T4" },
    ...order,
  },
  ...o,
});
const ok = (data: unknown) => ({ data, error: null });
const L = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

beforeEach(() => {
  h.calls.length = 0;
  for (const k of Object.keys(h.results)) delete h.results[k];
  h.requireMember.mockResolvedValue({
    tenant: { id: T, slug: "bistro", timezone: "Europe/Bucharest" },
    role: "host",
    features: ["kds"],
  });
});

describe("getStationSnapshot", () => {
  it("builds tickets with order number, table, opener short name and lines", async () => {
    h.results.order_lines = [
      ok([row(L(1)), row(L(2), { status: "preparing" })]),
      ok([
        row(
          L(3),
          { bumped_at: ts, status: "ready", order_id: O2 },
          { id: O2, number: 59, opened_by: U2, dining_tables: null },
        ),
      ]),
    ];
    h.results.tenant_members = [
      ok([
        { user_id: U1, display_name: "Andrei Popa" },
        // U2 is no longer a member
      ]),
    ];
    const snap = await getStationSnapshot("bistro", "kitchen");
    expect(snap).toMatchObject({ tenantId: T, station: "kitchen", timeZone: "Europe/Bucharest" });
    expect(Number.isNaN(Date.parse(snap.serverTime))).toBe(false);
    expect(snap.tickets).toHaveLength(2);
    const [a, b] = snap.tickets;
    expect(a).toMatchObject({
      number: 58,
      tableLabel: "T4",
      openerName: "Andrei P.",
      bumpedAt: null,
    });
    expect(a?.lines.map((l) => l.id)).toEqual([L(1), L(2)]);
    expect(b).toMatchObject({ number: 59, tableLabel: "—", openerName: "—", bumpedAt: ts });
  });

  it("does not send user ids or prices to the client", async () => {
    h.results.order_lines = [ok([row(L(1))]), ok([])];
    h.results.tenant_members = [ok([{ user_id: U1, display_name: "Andrei Popa" }])];
    const snap = await getStationSnapshot("bistro", "kitchen");
    const json = JSON.stringify(snap);
    expect(json).not.toContain(U1);
    expect(json).not.toContain("price");
    expect(snap.tickets[0]?.lines[0]).not.toHaveProperty("orders");
  });

  it("is a 403 when the plan has no kds, before any query", async () => {
    h.requireMember.mockResolvedValue({
      tenant: { id: T, slug: "bistro", timezone: "Europe/Bucharest" },
      role: "host",
      features: ["pos"],
    });
    await expect(getStationSnapshot("bistro", "bar")).rejects.toThrow("FORBIDDEN");
    expect(h.calls).toEqual([]);
  });

  it("scopes every query to the route tenant and the station, through the user's client", async () => {
    h.results.order_lines = [ok([]), ok([])];
    const snap = await getStationSnapshot("bistro", "bar");
    expect(snap.tickets).toEqual([]);
    expect(h.requireMember).toHaveBeenCalledWith("bistro", undefined, {}); // any member, host included
    const lineCalls = h.calls.filter((c) => c.table === "order_lines");
    expect(lineCalls.filter((c) => c.op === "eq" && c.args[0] === "tenant_id")).toHaveLength(2);
    expect(lineCalls.filter((c) => c.op === "eq" && c.args[1] === "bar")).toHaveLength(2);
    expect(lineCalls.some((c) => c.op === "eq" && c.args[0] === "orders.status")).toBe(true);
    expect(h.calls.some((c) => c.table === "tenant_members")).toBe(false); // no openers, no query
  });

  it("reads unbumped lines of open orders and lines bumped in the last 48 hours", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-24T12:00:00Z"));
    try {
      h.results.order_lines = [ok([]), ok([])];
      await getStationSnapshot("bistro", "kitchen");
    } finally {
      vi.useRealTimers();
    }
    const ops = h.calls.filter((c) => c.table === "order_lines");
    expect(ops.filter((c) => c.op === "is").map((c) => c.args)).toEqual([["bumped_at", null]]);
    expect(ops.filter((c) => c.op === "gte").map((c) => c.args)).toEqual([
      ["bumped_at", "2026-12-22T12:00:00.000Z"],
    ]);
    expect(ops.filter((c) => c.op === "not")).toHaveLength(2); // sent lines only
  });

  it("queries members of the tenant only", async () => {
    h.results.order_lines = [ok([row(L(1))]), ok([])];
    h.results.tenant_members = [ok([])];
    const snap = await getStationSnapshot("bistro", "kitchen");
    expect(h.calls.filter((c) => c.table === "tenant_members" && c.op === "eq")[0]?.args).toEqual([
      "tenant_id",
      T,
    ]);
    expect(snap.tickets[0]?.openerName).toBe("—");
  });

  it("does not duplicate a line returned by both queries", async () => {
    h.results.order_lines = [ok([row(L(1))]), ok([row(L(1))])];
    h.results.tenant_members = [ok([])];
    const snap = await getStationSnapshot("bistro", "kitchen");
    expect(snap.tickets[0]?.lines).toHaveLength(1);
  });

  it("rejects an unknown station before any query", async () => {
    await expect(getStationSnapshot("bistro", "patio")).rejects.toThrow();
    expect(h.calls).toEqual([]);
  });

  it("throws on a database error and on a row that does not match the schema", async () => {
    h.results.order_lines = [{ data: null, error: { message: "boom" } }, ok([])];
    await expect(getStationSnapshot("bistro", "kitchen")).rejects.toThrow("boom");
    h.results.order_lines = [ok([{ id: "x" }]), ok([])];
    await expect(getStationSnapshot("bistro", "kitchen")).rejects.toThrow();
  });
});
