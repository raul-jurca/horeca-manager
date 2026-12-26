import { afterEach, describe, expect, it, vi } from "vitest";
import { pollLive, pollScreen, pollStatus, QueuePollError, type RpcClient } from "./poll-fetch";

const TOKEN = "0123456789abcdef0123456789abcdef";
const AREA = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1";
const SERVER_NOW = "2027-01-10T18:00:00+00:00";

const inputs = (over: Record<string, unknown> = {}) => ({
  server_now: SERVER_NOW,
  avg_turn_minutes: 60,
  tables: [{ capacity: 4, area_id: AREA, free_at: null }],
  entries: [
    { party: 2, area_id: null, position: 1 },
    { party: 2, area_id: null, position: 2 },
  ],
  ...over,
});
const live = (over: Record<string, unknown> = {}) => ({
  status: "waiting",
  queue_position: 2,
  groups_ahead: 1,
  party: 2,
  name: "Ana",
  joined_at: SERVER_NOW,
  table_label: null,
  restaurant_name: "Bistro",
  restaurant_phone: null,
  ...over,
});

type Reply = { data?: unknown; error?: { message: string; details?: string } | null };
function client(replies: Record<string, Reply | (() => Reply)>): RpcClient & {
  rpc: ReturnType<typeof vi.fn>;
} {
  const rpc = vi.fn(async (fn: string) => {
    const r = replies[fn];
    const v = typeof r === "function" ? r() : r;
    return { data: v?.data ?? null, error: v?.error ?? null };
  });
  return { rpc } as never;
}

afterEach(() => vi.useRealTimers());

describe("pollLive", () => {
  it("returns the entry and its estimate from the inputs of the same poll", async () => {
    const c = client({
      queue_live: { data: [live()] },
      queue_eta_inputs: { data: [inputs()] },
    });
    const snap = await pollLive(c, "bistro", TOKEN);
    expect(snap.live.queue_position).toBe(2);
    // one table of 4, free now: group 1 takes it now, group 2 waits one turn (60 min)
    expect(snap.estimate).toEqual({ position: 2, eta_minutes: 60 });
    expect(snap.serverNow).toBe(SERVER_NOW);
    expect(c.rpc).toHaveBeenCalledWith("queue_live", { p_slug: "bistro", p_token: TOKEN });
    expect(c.rpc).toHaveBeenCalledWith("queue_eta_inputs", { p_slug: "bistro" });
  });

  it("reads only queue_live for a deactivated restaurant: no inputs, no estimate (spec 009 amendment 3, AC 11)", async () => {
    const c = client({
      queue_live: { data: [live({ restaurant_phone: "+40 21 555 0100" })] },
      queue_eta_inputs: { error: { message: "tenant_deactivated", details: "" } },
    });
    const snap = await pollLive(c, "bistro", TOKEN, false);
    expect(snap).toMatchObject({ estimate: null, serverNow: null });
    expect(snap.live.restaurant_phone).toBe("+40 21 555 0100");
    expect(c.rpc).toHaveBeenCalledTimes(1);
    expect(c.rpc).toHaveBeenCalledWith("queue_live", { p_slug: "bistro", p_token: TOKEN });
  });

  it("is not affected by a wrong device clock", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("1999-01-01T00:00:00Z"));
    const c = client({
      queue_live: { data: [live()] },
      queue_eta_inputs: { data: [inputs()] },
    });
    const a = await pollLive(c, "bistro", TOKEN);
    vi.setSystemTime(new Date("2090-01-01T00:00:00Z"));
    const b = await pollLive(c, "bistro", TOKEN);
    expect(b.estimate).toEqual(a.estimate);
  });

  it("does not ask for estimates once the entry is called", async () => {
    const c = client({
      queue_live: { data: [live({ status: "called", queue_position: null, table_label: "12" })] },
    });
    const snap = await pollLive(c, "bistro", TOKEN);
    expect(snap.estimate).toBeNull();
    expect(c.rpc).toHaveBeenCalledTimes(1);
  });

  it("keeps working without an estimate after a plan downgrade", async () => {
    const c = client({
      queue_live: { data: [live()] },
      queue_eta_inputs: { error: { message: "feature_not_in_plan", details: "queue" } },
    });
    const snap = await pollLive(c, "bistro", TOKEN);
    expect(snap.live.status).toBe("waiting");
    expect(snap.estimate).toBeNull();
  });

  it("throws a QueuePollError for not_found, a network error and an unreadable row", async () => {
    await expect(
      pollLive(client({ queue_live: { error: { message: "not_found" } } }), "bistro", TOKEN),
    ).rejects.toMatchObject({ error: { code: "not_found" } });
    const down = { rpc: vi.fn().mockRejectedValue(new Error("offline")) } as never;
    await expect(pollLive(down, "bistro", TOKEN)).rejects.toBeInstanceOf(QueuePollError);
    await expect(
      pollLive(client({ queue_live: { data: [{ status: "bogus" }] } }), "bistro", TOKEN),
    ).rejects.toMatchObject({ error: { code: "internal" } });
  });

  it("turns an unreadable server_now into a poll error", async () => {
    const c = client({
      queue_live: { data: [live()] },
      queue_eta_inputs: { data: [inputs()] },
    });
    c.rpc.mockImplementation(async (fn: string) =>
      fn === "queue_live"
        ? { data: [live()], error: null }
        : { data: [inputs({ server_now: "2027-13-45T99:00:00+00:00" })], error: null },
    );
    await expect(pollLive(c, "bistro", TOKEN)).rejects.toBeInstanceOf(QueuePollError);
  });
});

describe("pollScreen and pollStatus", () => {
  it("pollScreen returns the rows and one estimate per waiting group", async () => {
    const rows = [
      { kind: "called", first_name: "Radu", party: 2, table_label: "12", queue_position: null },
      { kind: "waiting", first_name: "Ana", party: 2, table_label: null, queue_position: 1 },
    ];
    const snap = await pollScreen(
      client({ queue_screen: { data: rows }, queue_eta_inputs: { data: [inputs()] } }),
      "bistro",
    );
    expect(snap.rows).toHaveLength(2);
    expect(snap.estimates.map((e) => e.position)).toEqual([1, 2]);
    expect(snap.serverNow).toBe(SERVER_NOW);
  });

  it("pollScreen fails when either call fails (the feature is required)", async () => {
    await expect(
      pollScreen(
        client({
          queue_screen: { error: { message: "feature_not_in_plan", details: "queue" } },
          queue_eta_inputs: { error: { message: "feature_not_in_plan", details: "queue" } },
        }),
        "bistro",
      ),
    ).rejects.toMatchObject({ error: { code: "feature_not_in_plan" } });
  });

  it("pollStatus returns status, inputs and estimates", async () => {
    const snap = await pollStatus(
      client({
        queue_status: { data: [{ groups: 2, accepting: true, max_party: 8, open_now: true }] },
        queue_eta_inputs: { data: [inputs()] },
      }),
      "bistro",
    );
    expect(snap.status.groups).toBe(2);
    expect(snap.estimates).toHaveLength(2);
  });
});
