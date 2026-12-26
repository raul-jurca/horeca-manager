import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/public", () => ({ createPublicClient: () => ({ rpc: m.rpc }) }));

import {
  getPublicQueue,
  getQueueAreas,
  getQueueEtaInputs,
  getQueueLive,
  getQueueScreen,
  getQueueStatus,
} from "./public-loaders";

const TOKEN = "0123456789abcdef0123456789abcdef";
const AREA = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1";
const NOW = "2027-01-10T18:00:00+00:00";
const inputs = {
  server_now: NOW,
  avg_turn_minutes: 60,
  tables: [{ capacity: 4, area_id: AREA, free_at: null }],
  entries: [{ party: 2, area_id: null, position: 1 }],
};
const status = { groups: 1, accepting: true, max_party: 8, open_now: true };
const live = (over: Record<string, unknown> = {}) => ({
  status: "waiting",
  queue_position: 1,
  groups_ahead: 0,
  party: 2,
  name: "Ana",
  joined_at: NOW,
  table_label: null,
  restaurant_name: "Bistro",
  restaurant_phone: null,
  ...over,
});

function rpcs(map: Record<string, { data?: unknown; error?: unknown }>) {
  m.rpc.mockImplementation(async (fn: string) => {
    const r = map[fn];
    return r
      ? { data: r.data ?? null, error: r.error ?? null }
      : { data: null, error: { message: "boom" } };
  });
}
beforeEach(() => vi.clearAllMocks());

describe("public reads", () => {
  it("getQueueStatus parses the row and passes only the slug", async () => {
    rpcs({ queue_status: { data: [status] } });
    expect(await getQueueStatus("bistro")).toEqual({ ok: true, data: status });
    expect(m.rpc).toHaveBeenCalledWith("queue_status", { p_slug: "bistro" });
  });

  it("returns the plan error as a value", async () => {
    rpcs({ queue_status: { error: { message: "feature_not_in_plan", details: "queue" } } });
    const res = await getQueueStatus("bistro");
    expect(res).toMatchObject({ ok: false, error: { code: "feature_not_in_plan" } });
  });

  it("rejects a bad slug without calling the database", async () => {
    expect(await getQueueStatus("Bad Slug")).toMatchObject({ ok: false });
    expect(await getQueueAreas("../x")).toMatchObject({ ok: false });
    expect(await getQueueEtaInputs("")).toMatchObject({ ok: false });
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("reports an unexpected row as internal", async () => {
    rpcs({ queue_status: { data: [{ groups: "many" }] } });
    expect(await getQueueStatus("bistro")).toMatchObject({
      ok: false,
      error: { code: "internal" },
    });
  });
});

describe("getPublicQueue", () => {
  it("bundles status, areas, inputs and the server's estimates", async () => {
    rpcs({
      queue_status: { data: [status] },
      queue_areas: { data: [{ id: AREA, name: "Terrace" }] },
      queue_eta_inputs: { data: [inputs] },
    });
    const res = await getPublicQueue("bistro");
    expect(res).toMatchObject({ ok: true });
    if (res.ok) {
      expect(res.data.areas).toEqual([{ id: AREA, name: "Terrace" }]);
      expect(res.data.estimates).toEqual([{ position: 1, eta_minutes: 0 }]);
      expect(res.data.inputs.server_now).toBe(NOW);
    }
  });

  it("returns the first error", async () => {
    rpcs({
      queue_status: { data: [status] },
      queue_areas: { error: { message: "queue_closed", details: "hours" } },
      queue_eta_inputs: { data: [inputs] },
    });
    expect(await getPublicQueue("bistro")).toMatchObject({
      ok: false,
      error: { code: "queue_closed" },
    });
  });
});

describe("getQueueLive", () => {
  it("returns the entry and its estimate while waiting", async () => {
    rpcs({ queue_live: { data: [live()] }, queue_eta_inputs: { data: [inputs] } });
    const res = await getQueueLive("bistro", TOKEN);
    expect(res?.live.name).toBe("Ana");
    expect(res?.estimate).toEqual({ position: 1, eta_minutes: 0 });
    expect(m.rpc).toHaveBeenCalledWith("queue_live", { p_slug: "bistro", p_token: TOKEN });
  });

  it("for a deactivated restaurant reads queue_live alone, even while waiting (spec 009 amendment 3, AC 11)", async () => {
    rpcs({
      queue_live: { data: [live({ restaurant_phone: "+40 21 555 0100" })] },
      queue_eta_inputs: { error: { message: "tenant_deactivated", details: "" } },
    });
    const res = await getQueueLive("bistro", TOKEN, { closed: true });
    expect(res).toMatchObject({ inputs: null, estimate: null });
    expect(res?.live.restaurant_phone).toBe("+40 21 555 0100");
    expect(m.rpc.mock.calls.map((c) => c[0])).toEqual(["queue_live"]);
  });

  it("does not read the estimate for a called or closed entry", async () => {
    rpcs({
      queue_live: { data: [live({ status: "called", queue_position: null, table_label: "7" })] },
    });
    const res = await getQueueLive("bistro", TOKEN);
    expect(res).toMatchObject({ inputs: null, estimate: null });
    expect(m.rpc).toHaveBeenCalledTimes(1);
  });

  it("still shows the entry after a downgrade, without an estimate", async () => {
    rpcs({
      queue_live: { data: [live()] },
      queue_eta_inputs: { error: { message: "feature_not_in_plan", details: "queue" } },
    });
    expect(await getQueueLive("bistro", TOKEN)).toMatchObject({ estimate: null, inputs: null });
  });

  it("is null for a malformed token or slug without calling the database", async () => {
    expect(await getQueueLive("bistro", "nope")).toBeNull();
    expect(await getQueueLive("Bad Slug", TOKEN)).toBeNull();
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("is null for not_found (unknown token, other tenant's token)", async () => {
    rpcs({ queue_live: { error: { message: "not_found", details: "" } } });
    expect(await getQueueLive("bistro", TOKEN)).toBeNull();
  });

  it("throws on an infrastructure error, which is not a 404", async () => {
    rpcs({ queue_live: { error: { message: "connection reset" } } });
    await expect(getQueueLive("bistro", TOKEN)).rejects.toThrow();
  });
});

describe("getQueueScreen", () => {
  it("returns the rows with an estimate per waiting group", async () => {
    rpcs({
      queue_screen: {
        data: [
          { kind: "waiting", first_name: "Ana", party: 2, table_label: null, queue_position: 1 },
        ],
      },
      queue_eta_inputs: { data: [inputs] },
    });
    const res = await getQueueScreen("bistro");
    expect(res).toMatchObject({ ok: true });
    if (res.ok) expect(res.data.estimates).toHaveLength(1);
  });

  it("needs the feature", async () => {
    rpcs({
      queue_screen: { error: { message: "feature_not_in_plan", details: "queue" } },
      queue_eta_inputs: { error: { message: "feature_not_in_plan", details: "queue" } },
    });
    expect(await getQueueScreen("bistro")).toMatchObject({
      ok: false,
      error: { code: "feature_not_in_plan" },
    });
  });
});
