import { beforeEach, describe, expect, it, vi } from "vitest";
import { QUEUE_ERROR_CODES } from "@repo/shared";

const m = vi.hoisted(() => ({
  requireMember: vi.fn(),
  rpc: vi.fn(),
  after: vi.fn(),
  deliver: vi.fn(),
  getStaffQueue: vi.fn(),
  getQueueFreeTables: vi.fn(),
  getQueueSettings: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ unstable_rethrow: vi.fn() }));
vi.mock("next/server", () => ({ after: m.after }));
vi.mock("@/lib/auth/require-member", () => ({ requireMember: m.requireMember }));
vi.mock("@/lib/notifications/deliver", () => ({ deliver: m.deliver }));
vi.mock("@/lib/queue/staff-loaders", () => ({
  getStaffQueue: m.getStaffQueue,
  getQueueFreeTables: m.getQueueFreeTables,
  getQueueSettings: m.getQueueSettings,
}));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ rpc: m.rpc }) }));

import {
  addWalkIn,
  callEntry,
  getQueueFreeTablesAction,
  getQueueSettingsAction,
  getStaffQueueAction,
  markNoShow,
  moveEntry,
  removeEntry,
  seatEntry,
  updateQueueSettings,
} from "./actions";

const TENANT = "11111111-1111-4111-8111-111111111111";
const OTHER_TENANT = "99999999-9999-4999-8999-999999999999";
const ENTRY = "22222222-2222-4222-8222-222222222222";
const TABLE = "33333333-3333-4333-8333-333333333333";
const AREA = "55555555-5555-4555-8555-555555555555";
const NOTIF = "44444444-4444-4444-8444-444444444444";
const TOKEN = "0123456789abcdef0123456789abcdef";
const STAFF = ["owner", "manager", "host", "waiter"];
const ts = "2027-01-10T18:00:00+00:00";

const writeRow = (over: Record<string, unknown> = {}) => ({
  id: ENTRY,
  status: "called",
  table_id: TABLE,
  notification_ids: [NOTIF],
  ...over,
});

type Case = {
  name: string;
  run: (slug: string, input: unknown) => Promise<{ ok: boolean }>;
  fn: string;
  input: Record<string, unknown>;
  bad: Record<string, unknown>;
  args: Record<string, unknown>;
  row?: Record<string, unknown>;
};
const cases: Case[] = [
  {
    name: "callEntry",
    run: callEntry,
    fn: "queue_call",
    input: { id: ENTRY, table_id: TABLE },
    bad: { id: "nope" },
    args: { p_entry_id: ENTRY, p_table_id: TABLE },
  },
  {
    name: "seatEntry",
    run: seatEntry,
    fn: "queue_seat",
    input: { id: ENTRY, table_id: TABLE },
    bad: { id: ENTRY },
    args: { p_entry_id: ENTRY, p_table_id: TABLE },
    row: writeRow({ status: "seated", notification_ids: [] }),
  },
  {
    name: "markNoShow",
    run: markNoShow,
    fn: "queue_no_show",
    input: { id: ENTRY, confirmed: true },
    bad: { id: ENTRY, confirmed: "yes" },
    args: { p_entry_id: ENTRY, p_confirmed: true },
    row: writeRow({ status: "no_show", notification_ids: [] }),
  },
  {
    name: "removeEntry",
    run: removeEntry,
    fn: "queue_remove",
    input: { id: ENTRY, reason: "Left at the door" },
    bad: { id: ENTRY, reason: "  " },
    args: { p_entry_id: ENTRY, p_reason: "Left at the door" },
    row: writeRow({ status: "removed", table_id: null, notification_ids: [] }),
  },
  {
    name: "moveEntry",
    run: moveEntry,
    fn: "queue_move",
    input: { id: ENTRY, direction: "up" },
    bad: { id: ENTRY, direction: "sideways" },
    args: { p_entry_id: ENTRY, p_direction: "up" },
    row: writeRow({ status: "waiting", table_id: null, notification_ids: [] }),
  },
  {
    name: "addWalkIn",
    run: addWalkIn,
    fn: "queue_add_walk_in",
    input: { name: " Ana ", party: 2, phone: "0721 234 567", area_id: AREA },
    bad: { name: "", party: 2 },
    args: { p_name: "Ana", p_party: 2, p_phone: "0721 234 567", p_area_id: AREA },
    row: { id: ENTRY, status: "waiting", token: TOKEN },
  },
];

function member(over: Record<string, unknown> = {}) {
  m.requireMember.mockResolvedValue({
    tenant: { id: TENANT, slug: "bistro", is_demo: false, timezone: "Europe/Bucharest" },
    user: { id: "u", email: null },
    role: "waiter",
    planCode: "full",
    features: ["pos", "queue"],
    ...over,
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  process.env.NEXT_PUBLIC_SITE_URL = "https://site.test";
  member();
});

describe.each(cases)("$name", (c) => {
  const reply = () => c.row ?? writeRow();

  it("calls the function with the route tenant and hides the notification ids", async () => {
    m.rpc.mockResolvedValue({ data: reply(), error: null });
    const res = await c.run("bistro", c.input);
    expect(res).toMatchObject({ ok: true });
    expect(JSON.stringify(res)).not.toContain(NOTIF);
    expect(m.requireMember).toHaveBeenCalledWith("bistro", STAFF, {});
    expect(m.rpc).toHaveBeenCalledWith(c.fn, { p_tenant_id: TENANT, ...c.args });
  });

  it("ignores a tenant_id sent by the client", async () => {
    m.rpc.mockResolvedValue({ data: reply(), error: null });
    await c.run("bistro", { ...c.input, tenant_id: OTHER_TENANT, p_tenant_id: OTHER_TENANT });
    expect(JSON.stringify(m.rpc.mock.calls[0])).not.toContain(OTHER_TENANT);
  });

  it("rejects invalid input before the session check or the database", async () => {
    await expect(c.run("bistro", c.bad)).resolves.toMatchObject({
      ok: false,
      error: { code: "invalid_input" },
    });
    await expect(c.run("Not A Slug", c.input)).resolves.toMatchObject({
      ok: false,
      error: { code: "invalid_input" },
    });
    expect(m.requireMember).not.toHaveBeenCalled();
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("does not call the database when requireMember refuses (kitchen, outsider, signed out)", async () => {
    m.requireMember.mockRejectedValue(new Error("NEXT_HTTP_ERROR_FALLBACK;403"));
    await expect(c.run("bistro", c.input)).rejects.toThrow("403");
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("answers feature_not_in_plan as a value when the plan lacks queue", async () => {
    member({ features: ["pos"] });
    expect(await c.run("bistro", c.input)).toMatchObject({
      ok: false,
      error: { code: "feature_not_in_plan", detail: "queue" },
    });
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it.each(Object.keys(QUEUE_ERROR_CODES))("maps database error %s", async (code) => {
    m.rpc.mockResolvedValue({ data: null, error: { message: code, details: "x" } });
    expect(await c.run("bistro", c.input)).toMatchObject({ ok: false, error: { code } });
  });

  it("turns an unexpected error into internal without leaking its text", async () => {
    m.rpc.mockResolvedValue({ data: null, error: { message: "connection refused to 10.0.0.1" } });
    const res = await c.run("bistro", c.input);
    expect(JSON.stringify(res)).not.toContain("10.0.0.1");
    expect(res).toMatchObject({ error: { code: "internal" } });
  });

  it("reports an unreadable row as internal", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    m.rpc.mockResolvedValue({ data: { id: "nope" }, error: null });
    expect(await c.run("bistro", c.input)).toMatchObject({
      ok: false,
      error: { code: "internal" },
    });
  });
});

describe("callEntry delivery", () => {
  it("hands the push row to deliver through after(), not before the response", async () => {
    m.rpc.mockResolvedValue({ data: writeRow(), error: null });
    expect(await callEntry("bistro", { id: ENTRY })).toMatchObject({
      ok: true,
      data: { id: ENTRY, status: "called", table_id: TABLE },
    });
    expect(m.after).toHaveBeenCalledTimes(1);
    expect(m.deliver).not.toHaveBeenCalled();
    await m.after.mock.calls[0]![0]();
    expect(m.deliver).toHaveBeenCalledWith([NOTIF]);
  });

  it("does not require a table, and sends none", async () => {
    m.rpc.mockResolvedValue({
      data: writeRow({ table_id: null, notification_ids: [] }),
      error: null,
    });
    await callEntry("bistro", { id: ENTRY });
    expect(m.rpc).toHaveBeenCalledWith("queue_call", { p_tenant_id: TENANT, p_entry_id: ENTRY });
    expect(m.after).not.toHaveBeenCalled();
  });

  it("does not deliver when the write failed", async () => {
    m.rpc.mockResolvedValue({
      data: null,
      error: { message: "invalid_transition", details: "called" },
    });
    await callEntry("bistro", { id: ENTRY });
    expect(m.after).not.toHaveBeenCalled();
  });

  it("allows every staff role (the database decides nothing narrower for a call)", async () => {
    m.rpc.mockResolvedValue({ data: writeRow(), error: null });
    for (const role of ["owner", "manager", "host", "waiter"]) {
      member({ role });
      expect(await callEntry("bistro", { id: ENTRY })).toMatchObject({ ok: true });
    }
  });
});

describe("seatEntry", () => {
  it("returns the table id so the UI can navigate", async () => {
    m.rpc.mockResolvedValue({
      data: writeRow({ status: "seated", notification_ids: [] }),
      error: null,
    });
    expect(await seatEntry("bistro", { id: ENTRY, table_id: TABLE })).toEqual({
      ok: true,
      data: { id: ENTRY, status: "seated", table_id: TABLE },
    });
  });
  it("maps table_occupied with the table label", async () => {
    m.rpc.mockResolvedValue({ data: null, error: { message: "table_occupied", details: "12" } });
    expect(await seatEntry("bistro", { id: ENTRY, table_id: TABLE })).toMatchObject({
      ok: false,
      error: { code: "table_occupied", message: "Table 12 is still occupied", detail: "12" },
    });
  });
  it("maps table_unavailable with its reason", async () => {
    m.rpc.mockResolvedValue({
      data: null,
      error: { message: "table_unavailable", details: "capacity" },
    });
    expect(await seatEntry("bistro", { id: ENTRY, table_id: TABLE })).toMatchObject({
      error: { code: "table_unavailable", detail: "capacity" },
    });
  });
  it("is internal when the function returned no table", async () => {
    m.rpc.mockResolvedValue({
      data: writeRow({ status: "seated", table_id: null, notification_ids: [] }),
      error: null,
    });
    expect(await seatEntry("bistro", { id: ENTRY, table_id: TABLE })).toMatchObject({
      ok: false,
      error: { code: "internal" },
    });
  });
});

describe("markNoShow", () => {
  it("defaults confirmed to false and maps too_early", async () => {
    m.rpc.mockResolvedValue({ data: null, error: { message: "too_early", details: "" } });
    expect(await markNoShow("bistro", { id: ENTRY })).toMatchObject({
      ok: false,
      error: { code: "too_early" },
    });
    expect(m.rpc).toHaveBeenCalledWith("queue_no_show", {
      p_tenant_id: TENANT,
      p_entry_id: ENTRY,
      p_confirmed: false,
    });
  });
});

describe("addWalkIn", () => {
  it("returns the tracking link built from the token, never the token itself or a hash", async () => {
    m.rpc.mockResolvedValue({ data: { id: ENTRY, status: "waiting", token: TOKEN }, error: null });
    expect(await addWalkIn("bistro", { name: "Ana", party: 2 })).toEqual({
      ok: true,
      data: { id: ENTRY, link: `https://site.test/r/bistro/queue/${TOKEN}` },
    });
    expect(m.rpc).toHaveBeenCalledWith("queue_add_walk_in", {
      p_tenant_id: TENANT,
      p_name: "Ana",
      p_party: 2,
      p_phone: null,
      p_area_id: null,
    });
  });
  it("uses the route's slug, not anything from the input", async () => {
    m.rpc.mockResolvedValue({ data: { id: ENTRY, status: "waiting", token: TOKEN }, error: null });
    const res = await addWalkIn("bistro", { name: "Ana", party: 2, slug: "other" });
    expect(JSON.stringify(res)).not.toContain("other");
  });
  it("has no link (not an error) when the site url is missing in production", async () => {
    vi.stubEnv("NODE_ENV", "production");
    delete process.env.NEXT_PUBLIC_SITE_URL;
    m.rpc.mockResolvedValue({ data: { id: ENTRY, status: "waiting", token: TOKEN }, error: null });
    expect(await addWalkIn("bistro", { name: "Ana", party: 2 })).toEqual({
      ok: true,
      data: { id: ENTRY, link: null },
    });
    vi.unstubAllEnvs();
  });
  it("maps the limits (phone, queue_closed is not applied to walk-ins by the database)", async () => {
    m.rpc.mockResolvedValue({ data: null, error: { message: "limit_reached", details: "phone" } });
    expect(await addWalkIn("bistro", { name: "Ana", party: 2 })).toMatchObject({
      error: { code: "limit_reached", detail: "phone" },
    });
  });
});

describe("updateQueueSettings (owner and manager)", () => {
  const input = {
    accepting: false,
    max_waiting: 20,
    max_party: 6,
    avg_turn_minutes: 45,
    call_timeout_minutes: 8,
  };
  const row = { tenant_id: TENANT, ...input, created_at: ts, updated_at: ts };

  it("allows only owner and manager at the session check", async () => {
    m.rpc.mockResolvedValue({ data: row, error: null });
    expect(await updateQueueSettings("bistro", input)).toEqual({ ok: true, data: row });
    expect(m.requireMember).toHaveBeenCalledWith("bistro", ["owner", "manager"], {});
    expect(m.rpc).toHaveBeenCalledWith("queue_update_settings", {
      p_tenant_id: TENANT,
      p_accepting: false,
      p_max_waiting: 20,
      p_max_party: 6,
      p_avg_turn_minutes: 45,
      p_call_timeout_minutes: 8,
    });
  });
  it("does not call the database for a host or waiter (requireMember throws a 403)", async () => {
    m.requireMember.mockRejectedValue(new Error("NEXT_HTTP_ERROR_FALLBACK;403"));
    await expect(updateQueueSettings("bistro", input)).rejects.toThrow("403");
    expect(m.rpc).not.toHaveBeenCalled();
  });
  it("rejects out-of-range values with the same bounds as the columns", async () => {
    for (const bad of [
      { ...input, max_waiting: 0 },
      { ...input, max_waiting: 201 },
      { ...input, max_party: 51 },
      { ...input, avg_turn_minutes: 4 },
      { ...input, avg_turn_minutes: 241 },
      { ...input, call_timeout_minutes: 0 },
      { ...input, call_timeout_minutes: 121 },
      { ...input, accepting: "yes" },
    ]) {
      expect(await updateQueueSettings("bistro", bad)).toMatchObject({
        ok: false,
        error: { code: "invalid_input" },
      });
    }
    expect(m.rpc).not.toHaveBeenCalled();
  });
  it("maps a database refusal", async () => {
    m.rpc.mockResolvedValue({ data: null, error: { message: "forbidden", details: "" } });
    expect(await updateQueueSettings("bistro", input)).toMatchObject({
      ok: false,
      error: { code: "forbidden" },
    });
  });
});

describe("moveEntry", () => {
  it("maps invalid_transition for an entry that is no longer waiting", async () => {
    m.rpc.mockResolvedValue({
      data: null,
      error: { message: "invalid_transition", details: "called" },
    });
    expect(await moveEntry("bistro", { id: ENTRY, direction: "down" })).toMatchObject({
      error: { code: "invalid_transition", detail: "called" },
    });
  });
});

describe("reads for client refetch", () => {
  it("delegate to the loaders with the route slug", async () => {
    m.getStaffQueue.mockResolvedValue({ tenantId: TENANT });
    m.getQueueFreeTables.mockResolvedValue({ ok: true, data: [] });
    m.getQueueSettings.mockResolvedValue({ ok: true, data: {} });
    await getStaffQueueAction("bistro");
    await getQueueFreeTablesAction("bistro", { party: 2 });
    await getQueueSettingsAction("bistro");
    expect(m.getStaffQueue).toHaveBeenCalledWith("bistro");
    expect(m.getQueueFreeTables).toHaveBeenCalledWith("bistro", { party: 2 });
    expect(m.getQueueSettings).toHaveBeenCalledWith("bistro");
  });
});
