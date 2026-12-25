import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ requireFeature: vi.fn(), rpc: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/plans/require-feature", () => ({ requireFeature: m.requireFeature }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ rpc: m.rpc }) }));

import { getQueueFreeTables, getQueueSettings, getStaffQueue } from "./staff-loaders";

const TENANT = "11111111-1111-4111-8111-111111111111";
const E1 = "22222222-2222-4222-8222-222222222221";
const E2 = "22222222-2222-4222-8222-222222222222";
const E3 = "22222222-2222-4222-8222-222222222223";
const TABLE = "33333333-3333-4333-8333-333333333333";
const NOW = "2027-01-10T18:00:00+00:00";

const row = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  name: "Ana",
  party: 2,
  phone: "+40721234567",
  area_id: null,
  source: "door",
  status: "waiting",
  rank: 1,
  sort_key: 1,
  table_id: null,
  table_label: null,
  joined_at: NOW,
  called_at: null,
  ...over,
});
const inputs = {
  server_now: NOW,
  avg_turn_minutes: 60,
  tables: [{ capacity: 4, area_id: null, free_at: null }],
  entries: [
    { party: 2, area_id: null, position: 1 },
    { party: 2, area_id: null, position: 2 },
  ],
};

beforeEach(() => {
  vi.clearAllMocks();
  m.requireFeature.mockResolvedValue({
    tenant: { id: TENANT, slug: "bistro", timezone: "Europe/Bucharest" },
    role: "host",
  });
});

describe("getStaffQueue", () => {
  it("gates on the queue feature and the four staff roles, then lists with estimates", async () => {
    m.rpc.mockImplementation(async (fn: string) =>
      fn === "queue_staff_list"
        ? {
            data: [
              row(E1, {
                status: "called",
                rank: null,
                called_at: NOW,
                table_id: TABLE,
                table_label: "12",
                party: 3,
              }),
              row(E2, { rank: 1 }),
              row(E3, { rank: 2, party: 4 }),
            ],
            error: null,
          }
        : { data: [inputs], error: null },
    );
    const snap = await getStaffQueue("bistro");
    expect(m.requireFeature).toHaveBeenCalledWith("bistro", "queue", [
      "owner",
      "manager",
      "host",
      "waiter",
    ]);
    expect(m.rpc).toHaveBeenCalledWith("queue_staff_list", { p_tenant_id: TENANT });
    expect(m.rpc).toHaveBeenCalledWith("queue_eta_inputs", { p_slug: "bistro" });
    expect(snap.role).toBe("host");
    // the screen needs these for "Called 19:42" and for the walk-in preview
    expect(snap.timezone).toBe("Europe/Bucharest");
    expect(snap.etaInputs).toEqual(inputs);
    expect(snap.groups).toBe(3);
    expect(snap.people).toBe(9);
    // called entry: no estimate; rank 1 takes the free table now, rank 2 waits one turn
    expect(snap.entries.map((e) => e.eta_minutes)).toEqual([null, 0, 60]);
    expect(snap.nextWaitMinutes).toBe(0);
  });

  it("has no wait when nobody is waiting", async () => {
    m.rpc.mockImplementation(async (fn: string) =>
      fn === "queue_staff_list"
        ? { data: [], error: null }
        : { data: [{ ...inputs, entries: [] }], error: null },
    );
    const snap = await getStaffQueue("bistro");
    expect(snap).toMatchObject({ groups: 0, people: 0, nextWaitMinutes: null });
  });

  it("throws on a database error, like the reservations snapshot", async () => {
    m.rpc.mockResolvedValue({ data: null, error: { message: "boom" } });
    await expect(getStaffQueue("bistro")).rejects.toThrow(/Failed to load/);
  });

  it("lets the framework's 403 through for a wrong role or plan", async () => {
    m.requireFeature.mockRejectedValue(new Error("NEXT_HTTP_ERROR_FALLBACK;403"));
    await expect(getStaffQueue("bistro")).rejects.toThrow("403");
    expect(m.rpc).not.toHaveBeenCalled();
  });
});

describe("getQueueFreeTables", () => {
  it("passes the party and the tenant of the route", async () => {
    m.rpc.mockResolvedValue({
      data: [{ table_id: TABLE, label: "12", seats: 4, area_id: TABLE, reserved_at: null }],
      error: null,
    });
    const res = await getQueueFreeTables("bistro", { party: 3, tenant_id: "evil" });
    expect(res).toMatchObject({ ok: true });
    expect(m.rpc).toHaveBeenCalledWith("queue_free_tables", { p_tenant_id: TENANT, p_party: 3 });
  });
  it("rejects a bad party without calling the database", async () => {
    expect(await getQueueFreeTables("bistro", { party: 0 })).toMatchObject({
      ok: false,
      error: { code: "invalid_input", detail: "party" },
    });
    expect(m.rpc).not.toHaveBeenCalled();
  });
  it("maps a database error", async () => {
    m.rpc.mockResolvedValue({ data: null, error: { message: "forbidden", details: "" } });
    expect(await getQueueFreeTables("bistro", { party: 2 })).toMatchObject({
      ok: false,
      error: { code: "forbidden" },
    });
  });
});

describe("getQueueSettings", () => {
  it("returns the settings", async () => {
    m.rpc.mockResolvedValue({
      data: {
        tenant_id: TENANT,
        accepting: true,
        max_waiting: 30,
        max_party: 8,
        avg_turn_minutes: 60,
        call_timeout_minutes: 10,
        created_at: NOW,
        updated_at: NOW,
      },
      error: null,
    });
    expect(await getQueueSettings("bistro")).toMatchObject({ ok: true });
    expect(m.rpc).toHaveBeenCalledWith("queue_get_settings", { p_tenant_id: TENANT });
  });
});
