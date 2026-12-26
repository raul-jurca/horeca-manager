import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ requireMember: vi.fn(), rpc: vi.fn() }));

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ unstable_rethrow: vi.fn() }));
vi.mock("@/lib/auth/require-member", () => ({ requireMember: m.requireMember }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ rpc: m.rpc }) }));

import {
  assignRequest,
  finishRequest,
  getRequestsSnapshotAction,
  getRequestsSummaryAction,
  serveReadyOrder,
  takeRequest,
} from "./actions";

const TENANT = "11111111-1111-4111-8111-111111111111";
const OTHER_TENANT = "99999999-9999-4999-8999-999999999999";
const REQ = "22222222-2222-4222-8222-222222222222";
const WHO = "33333333-3333-4333-8333-333333333333";
const ORDER = "44444444-4444-4444-8444-444444444444";
const ROLES = ["owner", "manager", "waiter"];
const AT = "2026-12-26T10:00:00.123456+00:00";

const row = (over: Record<string, unknown> = {}) => ({
  id: REQ,
  status: "taken",
  version: 2,
  taken_by: WHO,
  assigned_to: null,
  ...over,
});

type Case = {
  name: string;
  run: (slug: string, input: unknown) => Promise<{ ok: boolean }>;
  fn: string;
  input: Record<string, unknown>;
  bad: Record<string, unknown>;
  args: Record<string, unknown>;
  reply: unknown;
};
const cases: Case[] = [
  {
    name: "takeRequest",
    run: takeRequest,
    fn: "requests_take",
    input: { id: REQ },
    bad: { id: "nope" },
    args: { p_request_id: REQ },
    reply: row(),
  },
  {
    name: "assignRequest",
    run: assignRequest,
    fn: "requests_assign",
    input: { id: REQ, assignee: WHO, version: 2 },
    bad: { id: REQ, assignee: WHO },
    args: { p_request_id: REQ, p_assignee: WHO, p_expected_version: 2 },
    reply: row({ assigned_to: WHO }),
  },
  {
    name: "finishRequest",
    run: finishRequest,
    fn: "requests_done",
    input: { id: REQ, version: 3 },
    bad: { id: REQ, version: -1 },
    args: { p_request_id: REQ, p_expected_version: 3 },
    reply: row({ status: "done" }),
  },
  {
    name: "serveReadyOrder",
    run: serveReadyOrder,
    fn: "requests_serve_ready",
    input: { order_id: ORDER },
    bad: { order_id: "nope" },
    args: { p_order_id: ORDER },
    reply: 2,
  },
];

function member(over: Record<string, unknown> = {}) {
  m.requireMember.mockResolvedValue({
    tenant: {
      id: TENANT,
      slug: "bistro",
      timezone: "Europe/Bucharest",
      format: { currency: "RON" },
    },
    user: { id: WHO, email: null },
    role: "waiter",
    planCode: "full",
    features: ["pos", "guest_requests"],
    ...over,
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  member();
});

describe.each(cases)("$name", (c) => {
  it("calls the function with the route tenant, role-checked for owner, manager, waiter only", async () => {
    m.rpc.mockResolvedValue({ data: c.reply, error: null });
    const res = await c.run("bistro", c.input);
    expect(res).toMatchObject({ ok: true });
    expect(m.requireMember).toHaveBeenCalledWith("bistro", ROLES, {});
    expect(m.rpc).toHaveBeenCalledWith(c.fn, { p_tenant_id: TENANT, ...c.args });
  });

  it("ignores a tenant_id sent by the client", async () => {
    m.rpc.mockResolvedValue({ data: c.reply, error: null });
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

  it("does not call the database when requireMember refuses (host, kitchen, outsider, signed out)", async () => {
    m.requireMember.mockRejectedValue(new Error("NEXT_HTTP_ERROR_FALLBACK;403"));
    await expect(c.run("bistro", c.input)).rejects.toThrow("403");
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("answers feature_not_in_plan as a value when the plan lacks guest_requests", async () => {
    member({ features: ["pos"] });
    expect(await c.run("bistro", c.input)).toMatchObject({
      ok: false,
      error: { code: "feature_not_in_plan", detail: "guest_requests" },
    });
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it.each([
    "stale_version",
    "invalid_transition",
    "not_found",
    "invalid_assignee",
    "order_not_open",
    "forbidden",
  ])("maps database error %s", async (code) => {
    m.rpc.mockResolvedValue({ data: null, error: { message: code, details: "" } });
    expect(await c.run("bistro", c.input)).toMatchObject({ ok: false, error: { code } });
  });

  it("maps GR004 to already_taken and names the taker", async () => {
    m.rpc.mockResolvedValue({ data: null, error: { message: "already_taken", details: "Wanda" } });
    expect(await c.run("bistro", c.input)).toMatchObject({
      ok: false,
      error: { code: "already_taken", message: "Already taken by Wanda.", detail: "Wanda" },
    });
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

describe("serveReadyOrder", () => {
  it("returns the number of lines served; 0 when a colleague was first", async () => {
    m.rpc.mockResolvedValue({ data: 0, error: null });
    expect(await serveReadyOrder("bistro", { order_id: ORDER })).toEqual({ ok: true, data: 0 });
  });
});

const inbox = (over: Record<string, unknown> = {}) => ({
  now: AT,
  requests: [],
  ready_orders: [],
  resolved_today: { requests: 0, orders: 0 },
  recent: [],
  colleagues: [],
  ...over,
});

describe("getRequestsSnapshotAction", () => {
  it("returns the parsed inbox with the user and the tenant's format, never calling the service role", async () => {
    m.rpc.mockResolvedValue({ data: inbox(), error: null });
    const res = await getRequestsSnapshotAction("bistro");
    expect(res).toMatchObject({
      ok: true,
      data: { tenantId: TENANT, userId: WHO, role: "waiter", timezone: "Europe/Bucharest" },
    });
    expect(m.rpc).toHaveBeenCalledWith("requests_inbox", { p_tenant_id: TENANT });
    expect(m.requireMember).toHaveBeenCalledWith("bistro", ROLES, {});
  });

  it("answers feature_not_in_plan as a value", async () => {
    member({ features: ["pos"] });
    expect(await getRequestsSnapshotAction("bistro")).toMatchObject({
      ok: false,
      error: { code: "feature_not_in_plan" },
    });
  });

  it("answers invalid_input for a bad slug, and internal when the read fails", async () => {
    expect(await getRequestsSnapshotAction("Not A Slug")).toMatchObject({
      error: { code: "invalid_input" },
    });
    vi.spyOn(console, "error").mockImplementation(() => {});
    m.rpc.mockResolvedValue({ data: null, error: { message: "boom" } });
    expect(await getRequestsSnapshotAction("bistro")).toMatchObject({
      error: { code: "internal" },
    });
  });
});

describe("getRequestsSummaryAction", () => {
  it("counts requests and ready orders and lists the calling tables", async () => {
    const request = (id: string, kind: string, status: string) => ({
      id,
      table_id: WHO,
      table_label: "T8",
      kind,
      extras: [],
      payment: null,
      separate: null,
      status,
      created_at: AT,
      taken_at: null,
      expires_at: "2026-12-26T10:30:00+00:00",
      taken_by: null,
      taken_by_name: null,
      assigned_to: null,
      order_id: null,
      order_number: null,
      order_total_minor: null,
      currency: null,
      opened_by: null,
      version: 1,
    });
    m.rpc.mockResolvedValue({
      data: inbox({
        requests: [request(REQ, "call", "open"), request(ORDER, "bill", "open")],
        ready_orders: [
          {
            order_id: ORDER,
            order_number: 4,
            table_id: WHO,
            table_label: "T2",
            ready_since: AT,
            opened_by: null,
            summary: { lines: [], more: 0 },
          },
        ],
      }),
      error: null,
    });
    const res = await getRequestsSummaryAction("bistro");
    expect(res).toEqual({
      ok: true,
      data: {
        open: 3,
        calling: [{ table_id: WHO, expires_at: "2026-12-26T10:30:00+00:00" }],
        serverTime: AT,
      },
    });
  });
});
