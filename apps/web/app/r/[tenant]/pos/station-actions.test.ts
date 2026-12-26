import { beforeEach, describe, expect, it, vi } from "vitest";
import { POS_ERROR_CODES } from "@repo/shared";

const m = vi.hoisted(() => ({
  requireMember: vi.fn(),
  rpc: vi.fn(),
  loadStationSnapshot: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({
  unstable_rethrow: (e: unknown) => {
    if (e instanceof Error && e.message.startsWith("NEXT_")) throw e;
  },
}));
vi.mock("@/lib/auth/require-member", () => ({ requireMember: m.requireMember }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ rpc: m.rpc }) }));
vi.mock("@/lib/pos/get-station-snapshot", () => ({ loadStationSnapshot: m.loadStationSnapshot }));

import {
  bumpTicket,
  getStationSnapshotAction,
  setTicketStatus,
  unbumpTicket,
} from "./station-actions";

const TENANT = "11111111-1111-4111-8111-111111111111";
const OTHER_TENANT = "99999999-9999-4999-8999-999999999999";
const ORDER = "33333333-3333-4333-8333-333333333333";
const LINE = "44444444-4444-4444-8444-444444444444";
const ts = "2026-12-24T10:00:00+00:00";

const lineRow = {
  id: LINE,
  tenant_id: TENANT,
  order_id: ORDER,
  menu_item_id: null,
  name: "Pizza",
  unit_price_minor: 4200,
  currency: "RON",
  station: "kitchen",
  quantity: 1,
  note: null,
  status: "preparing",
  send_batch: 1,
  client_key: "66666666-6666-4666-8666-666666666666",
  sent_at: ts,
  ready_at: null,
  served_at: null,
  bumped_at: null,
  voided_by: null,
  void_reason: null,
  voided_at: null,
  created_at: ts,
  updated_at: ts,
};
const ticket = { order_id: ORDER, send_batch: 1, station: "kitchen" };
const ticketArgs = { p_order_id: ORDER, p_send_batch: 1, p_station: "kitchen" };
const STATION = ["owner", "manager", "waiter", "kitchen"];

const cases = [
  {
    name: "setTicketStatus (Start)",
    run: setTicketStatus,
    fn: "pos_set_ticket_status",
    input: { ...ticket, status: "preparing" },
    bad: { ...ticket, status: "served" },
    args: { ...ticketArgs, p_status: "preparing" },
  },
  {
    name: "setTicketStatus (Ready)",
    run: setTicketStatus,
    fn: "pos_set_ticket_status",
    input: { ...ticket, status: "ready" },
    bad: { ...ticket, status: "draft" },
    args: { ...ticketArgs, p_status: "ready" },
  },
  {
    name: "bumpTicket (Handed over)",
    run: bumpTicket,
    fn: "pos_bump_ticket",
    input: ticket,
    bad: { ...ticket, send_batch: 0 },
    args: ticketArgs,
  },
  {
    name: "unbumpTicket (Recall)",
    run: unbumpTicket,
    fn: "pos_unbump_ticket",
    input: ticket,
    bad: { ...ticket, station: "patio" },
    args: ticketArgs,
  },
];

beforeEach(() => {
  vi.clearAllMocks();
  m.requireMember.mockResolvedValue({
    tenant: { id: TENANT, slug: "bistro", name: "Bistro", timezone: "Europe/Bucharest" },
    user: { id: "u", email: null },
    role: "waiter",
    features: ["kds"],
  });
});

describe.each(cases)("$name", (c) => {
  it("answers feature_not_in_plan without calling the database when the plan lacks kds", async () => {
    m.requireMember.mockResolvedValue({
      tenant: { id: TENANT, slug: "bistro", name: "Bistro", timezone: "Europe/Bucharest" },
      user: { id: "u", email: null },
      role: "waiter",
      features: ["pos"],
    });
    await expect(c.run("bistro", c.input)).resolves.toMatchObject({
      ok: false,
      error: { code: "feature_not_in_plan" },
    });
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("allows owner, manager, waiter and kitchen only, never host, and returns the ticket's lines", async () => {
    m.rpc.mockResolvedValue({ data: [lineRow], error: null });
    await expect(c.run("bistro", c.input)).resolves.toMatchObject({ ok: true });
    const res = (await c.run("bistro", c.input)) as { data: Array<Record<string, unknown>> };
    expect(res.data).toHaveLength(1);
    expect(res.data[0]).toMatchObject({ id: LINE, status: "preparing", name: "Pizza" });
    for (const k of ["unit_price_minor", "voided_by", "client_key", "tenant_id"]) {
      expect(res.data[0]).not.toHaveProperty(k);
    }
    expect(m.requireMember).toHaveBeenCalledWith("bistro", STATION, {});
    expect(m.rpc).toHaveBeenCalledWith(c.fn, { p_tenant_id: TENANT, ...c.args });
  });

  it("ignores a tenant_id sent by the client", async () => {
    m.rpc.mockResolvedValue({ data: [lineRow], error: null });
    await c.run("bistro", { ...c.input, tenant_id: OTHER_TENANT, p_tenant_id: OTHER_TENANT });
    expect(JSON.stringify(m.rpc.mock.calls[0])).not.toContain(OTHER_TENANT);
  });

  it("rejects invalid input before the session check or the database", async () => {
    await expect(c.run("bistro", c.bad)).resolves.toMatchObject({
      ok: false,
      error: { code: "invalid_input" },
    });
    await expect(c.run("Not A Slug", c.input)).resolves.toMatchObject({ ok: false });
    expect(m.requireMember).not.toHaveBeenCalled();
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("does not call the database when requireMember refuses (host, outsider, signed out)", async () => {
    m.requireMember.mockRejectedValue(new Error("NEXT_HTTP_ERROR_FALLBACK;403"));
    await expect(c.run("bistro", c.input)).rejects.toThrow("403");
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it.each(Object.keys(POS_ERROR_CODES))("maps database error %s", async (code) => {
    m.rpc.mockResolvedValue({ data: null, error: { message: code, details: "ticket_not_ready" } });
    await expect(c.run("bistro", c.input)).resolves.toMatchObject({ ok: false, error: { code } });
  });

  it("turns an unexpected database error into internal without leaking its text", async () => {
    m.rpc.mockResolvedValue({ data: null, error: { message: "connection refused to 10.0.0.1" } });
    const res = await c.run("bistro", c.input);
    expect(JSON.stringify(res)).not.toContain("10.0.0.1");
    expect(res).toMatchObject({ ok: false, error: { code: "internal" } });
  });

  it("reports a malformed row as internal", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    m.rpc.mockResolvedValue({ data: [{ id: "x" }], error: null });
    await expect(c.run("bistro", c.input)).resolves.toMatchObject({
      ok: false,
      error: { code: "internal" },
    });
  });
});

it("surfaces why a bump was refused", async () => {
  m.rpc.mockResolvedValue({
    data: null,
    error: { message: "invalid_transition", details: "ticket_not_ready" },
  });
  await expect(bumpTicket("bistro", ticket)).resolves.toMatchObject({
    ok: false,
    error: { code: "invalid_transition", detail: "ticket_not_ready" },
  });
});

describe("getStationSnapshotAction", () => {
  it("returns the snapshot", async () => {
    m.loadStationSnapshot.mockResolvedValue({ tickets: [] });
    await expect(getStationSnapshotAction("bistro", "bar")).resolves.toEqual({
      ok: true,
      data: { tickets: [] },
    });
    expect(m.requireMember).toHaveBeenCalledTimes(1); // one gate
    expect(m.loadStationSnapshot).toHaveBeenCalledWith(
      expect.objectContaining({ id: TENANT }),
      "bar",
    );
  });

  it("answers feature_not_in_plan without loading when the plan lacks kds", async () => {
    m.requireMember.mockResolvedValue({ role: "waiter", features: ["pos"] });
    await expect(getStationSnapshotAction("bistro", "bar")).resolves.toMatchObject({
      ok: false,
      error: { code: "feature_not_in_plan" },
    });
    expect(m.loadStationSnapshot).not.toHaveBeenCalled();
  });

  it("rejects a bad slug or station without loading", async () => {
    await expect(getStationSnapshotAction("bistro", "patio")).resolves.toMatchObject({
      ok: false,
      error: { code: "invalid_input" },
    });
    await expect(getStationSnapshotAction("Bad Slug", "bar")).resolves.toMatchObject({ ok: false });
    expect(m.loadStationSnapshot).not.toHaveBeenCalled();
  });

  it("logs a load failure and returns internal without its text", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    m.loadStationSnapshot.mockRejectedValue(new Error("secret db text"));
    const res = await getStationSnapshotAction("bistro", "kitchen");
    expect(JSON.stringify(res)).not.toContain("secret");
    expect(res).toMatchObject({ ok: false, error: { code: "internal" } });
  });

  it("lets auth control flow reach Next", async () => {
    m.loadStationSnapshot.mockRejectedValue(new Error("NEXT_REDIRECT"));
    await expect(getStationSnapshotAction("bistro", "kitchen")).rejects.toThrow("NEXT_REDIRECT");
  });
});
