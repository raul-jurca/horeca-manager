import { beforeEach, describe, expect, it, vi } from "vitest";
import { POS_ERROR_CODES } from "@repo/shared";

const m = vi.hoisted(() => ({
  requireMember: vi.fn(),
  rpc: vi.fn(),
  loadPosSnapshot: vi.fn(),
  loadOrderDetail: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ unstable_rethrow: vi.fn() }));
vi.mock("@/lib/auth/require-member", () => ({ requireMember: m.requireMember }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ rpc: m.rpc }) }));
vi.mock("@/lib/pos/get-pos-snapshot", () => ({ loadPosSnapshot: m.loadPosSnapshot }));
vi.mock("@/lib/pos/get-order-detail", () => ({ loadOrderDetail: m.loadOrderDetail }));

import {
  addLine,
  cancelOrder,
  editLine,
  getOrderDetailAction,
  getPosSnapshotAction,
  openOrder,
  removeLine,
  sendOrder,
  setBillRequested,
  setGuestCount,
  setLineStatus,
  voidLine,
} from "./actions";

const TENANT = "11111111-1111-4111-8111-111111111111";
const OTHER_TENANT = "99999999-9999-4999-8999-999999999999";
const TABLE = "22222222-2222-4222-8222-222222222222";
const ORDER = "33333333-3333-4333-8333-333333333333";
const LINE = "44444444-4444-4444-8444-444444444444";
const ITEM = "55555555-5555-4555-8555-555555555555";
const KEY = "66666666-6666-4666-8666-666666666666";
const ts = "2026-12-24T10:00:00+00:00";

const orderRow = {
  id: ORDER,
  tenant_id: TENANT,
  table_id: TABLE,
  number: 58,
  status: "open",
  guest_count: 4,
  bill_requested_at: null,
  opened_by: "77777777-7777-4777-8777-777777777777",
  opened_at: ts,
  closed_at: null,
  version: 2,
  split_parts: null,
  split_base_minor: null,
  client_key: null,
  split_seq: 0,
  created_at: ts,
  updated_at: ts,
};
const lineRow = {
  id: LINE,
  tenant_id: TENANT,
  order_id: ORDER,
  menu_item_id: ITEM,
  name: "Pizza",
  unit_price_minor: 4200,
  currency: "RON",
  station: "kitchen",
  quantity: 1,
  note: null,
  status: "draft",
  send_batch: null,
  client_key: KEY,
  sent_at: null,
  ready_at: null,
  served_at: null,
  bumped_at: null,
  voided_by: null,
  void_reason: null,
  voided_at: null,
  created_at: ts,
  updated_at: ts,
};

type Case = {
  name: string;
  run: (slug: string, input: unknown) => Promise<{ ok: boolean }>;
  fn: string;
  input: Record<string, unknown>;
  bad: Record<string, unknown>;
  row: unknown;
  roles: readonly string[];
  args: Record<string, unknown>;
};

const WRITE = ["owner", "manager", "waiter"];
const cases: Case[] = [
  {
    name: "openOrder",
    run: openOrder,
    fn: "pos_open_order",
    input: { table_id: TABLE, guest_count: 3 },
    bad: { table_id: "nope" },
    row: orderRow,
    roles: WRITE,
    args: { p_table_id: TABLE, p_guest_count: 3 },
  },
  {
    name: "setGuestCount",
    run: setGuestCount,
    fn: "pos_set_guest_count",
    input: { order_id: ORDER, guest_count: 5, expected_version: 2 },
    bad: { order_id: ORDER, guest_count: 0, expected_version: 2 },
    row: orderRow,
    roles: WRITE,
    args: { p_order_id: ORDER, p_guest_count: 5, p_expected_version: 2 },
  },
  {
    name: "setBillRequested",
    run: setBillRequested,
    fn: "pos_set_bill_requested",
    input: { order_id: ORDER, requested: true, expected_version: 2 },
    bad: { order_id: ORDER, requested: "yes", expected_version: 2 },
    row: orderRow,
    roles: WRITE,
    args: { p_order_id: ORDER, p_requested: true, p_expected_version: 2 },
  },
  {
    name: "cancelOrder",
    run: cancelOrder,
    fn: "pos_cancel_order",
    input: { order_id: ORDER, expected_version: 2 },
    bad: { order_id: ORDER },
    row: orderRow,
    roles: WRITE,
    args: { p_order_id: ORDER, p_expected_version: 2 },
  },
  {
    name: "sendOrder",
    run: sendOrder,
    fn: "pos_send_order",
    input: { order_id: ORDER, expected_version: 2 },
    bad: { order_id: ORDER, expected_version: 0 },
    row: orderRow,
    roles: WRITE,
    args: { p_order_id: ORDER, p_expected_version: 2 },
  },
  {
    name: "addLine",
    run: addLine,
    fn: "pos_add_line",
    input: { order_id: ORDER, menu_item_id: ITEM, quantity: 2, note: "no onion", client_key: KEY },
    bad: { order_id: ORDER, menu_item_id: ITEM, quantity: 100, client_key: KEY },
    row: lineRow,
    roles: WRITE,
    args: {
      p_order_id: ORDER,
      p_menu_item_id: ITEM,
      p_quantity: 2,
      p_note: "no onion",
      p_client_key: KEY,
    },
  },
  {
    name: "editLine",
    run: editLine,
    fn: "pos_edit_line",
    input: { line_id: LINE, quantity: 3 },
    bad: { line_id: LINE, quantity: 1, note: "x".repeat(141) },
    row: lineRow,
    roles: WRITE,
    args: { p_line_id: LINE, p_quantity: 3, p_note: "" },
  },
  {
    name: "removeLine",
    run: removeLine,
    fn: "pos_remove_line",
    input: { line_id: LINE },
    bad: { line_id: 5 },
    row: lineRow,
    roles: WRITE,
    args: { p_line_id: LINE },
  },
  {
    name: "setLineStatus",
    run: setLineStatus,
    fn: "pos_set_line_status",
    input: { line_id: LINE, status: "served" },
    bad: { line_id: LINE, status: "voided" },
    row: lineRow,
    roles: WRITE,
    args: { p_line_id: LINE, p_status: "served" },
  },
  {
    name: "voidLine",
    run: voidLine,
    fn: "pos_void_line",
    input: { line_id: LINE, reason: "Wrong dish" },
    bad: { line_id: LINE, reason: "   " },
    row: lineRow,
    roles: ["owner", "manager"],
    args: { p_line_id: LINE, p_reason: "Wrong dish" },
  },
];

beforeEach(() => {
  vi.clearAllMocks();
  m.requireMember.mockResolvedValue({
    tenant: { id: TENANT, slug: "bistro", name: "Bistro", timezone: "Europe/Bucharest" },
    user: { id: "u", email: null },
    role: "waiter",
    planCode: "service",
    features: ["pos"],
  });
});

describe.each(cases)("$name", (c) => {
  it("calls the function with the route tenant and returns the parsed row", async () => {
    m.rpc.mockResolvedValue({ data: c.row, error: null });
    const res = await c.run("bistro", c.input);
    expect(res).toEqual({ ok: true, data: c.row });
    expect(m.requireMember).toHaveBeenCalledWith("bistro", c.roles, {});
    expect(m.rpc).toHaveBeenCalledTimes(1);
    expect(m.rpc).toHaveBeenCalledWith(c.fn, { p_tenant_id: TENANT, ...c.args });
  });

  it("ignores a tenant_id sent by the client", async () => {
    m.rpc.mockResolvedValue({ data: c.row, error: null });
    await c.run("bistro", { ...c.input, tenant_id: OTHER_TENANT, p_tenant_id: OTHER_TENANT });
    expect(m.rpc.mock.calls[0]![1].p_tenant_id).toBe(TENANT);
    expect(JSON.stringify(m.rpc.mock.calls[0])).not.toContain(OTHER_TENANT);
  });

  it("rejects invalid input before the session check or the database", async () => {
    await expect(c.run("bistro", c.bad)).resolves.toMatchObject({
      ok: false,
      error: { code: "invalid_input" },
    });
    await expect(c.run("bistro", null)).resolves.toMatchObject({ ok: false });
    await expect(c.run("Not A Slug", c.input)).resolves.toMatchObject({
      ok: false,
      error: { code: "invalid_input" },
    });
    expect(m.requireMember).not.toHaveBeenCalled();
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("does not call the database when requireMember refuses (host, outsider, signed out)", async () => {
    m.requireMember.mockRejectedValue(new Error("NEXT_HTTP_ERROR_FALLBACK;403"));
    await expect(c.run("bistro", c.input)).rejects.toThrow("403");
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it.each(Object.keys(POS_ERROR_CODES))("maps database error %s", async (code) => {
    m.rpc.mockResolvedValue({ data: null, error: { message: code, details: "" } });
    const res = await c.run("bistro", c.input);
    expect(res).toMatchObject({ ok: false, error: { code } });
  });

  it("turns an unexpected database error into internal without leaking its text", async () => {
    m.rpc.mockResolvedValue({ data: null, error: { message: "connection refused to 10.0.0.1" } });
    const res = (await c.run("bistro", c.input)) as { ok: false; error: { message: string } };
    expect(res.ok).toBe(false);
    expect(JSON.stringify(res)).not.toContain("10.0.0.1");
    expect(res).toMatchObject({ error: { code: "internal" } });
  });
});

describe("role gating", () => {
  it("never lists host for a write", () => {
    for (const c of cases) expect(c.roles).not.toContain("host");
    for (const c of cases) expect(c.roles).not.toContain("guest");
  });

  it("limits void to owner and manager", async () => {
    m.rpc.mockResolvedValue({ data: lineRow, error: null });
    await voidLine("bistro", { line_id: LINE, reason: "x" });
    expect(m.requireMember).toHaveBeenCalledWith("bistro", ["owner", "manager"], {});
  });
});

describe("openOrder defaults", () => {
  it("omits the guest count so the function defaults to the table's seats", async () => {
    m.rpc.mockResolvedValue({ data: orderRow, error: null });
    await openOrder("bistro", { table_id: TABLE });
    expect(m.rpc).toHaveBeenCalledWith("pos_open_order", {
      p_tenant_id: TENANT,
      p_table_id: TABLE,
    });
  });

  it("passes the offline queue's key on, so a replay returns its order and another open order is POS17 (spec 007 AC 34)", async () => {
    m.rpc.mockResolvedValue({ data: orderRow, error: null });
    const key = "5d1ff7ee-0000-4000-8000-000000000001";
    await openOrder("bistro", { table_id: TABLE, guest_count: 3, client_key: key });
    expect(m.rpc).toHaveBeenCalledWith("pos_open_order", {
      p_tenant_id: TENANT,
      p_table_id: TABLE,
      p_guest_count: 3,
      p_client_key: key,
    });
  });
});

describe("stale version", () => {
  it("says the order changed", async () => {
    m.rpc.mockResolvedValue({ data: null, error: { message: "stale_version", details: "" } });
    await expect(sendOrder("bistro", { order_id: ORDER, expected_version: 1 })).resolves.toEqual({
      ok: false,
      error: { code: "stale_version", message: "This order changed, refreshed." },
    });
  });
});

describe("a locked plan, seen by an action in flight", () => {
  const menuPlan = () =>
    m.requireMember.mockResolvedValue({
      tenant: { id: TENANT, slug: "bistro", name: "Bistro", timezone: "Europe/Bucharest" },
      user: { id: "u", email: null },
      role: "waiter",
      planCode: "menu",
      features: ["public_page", "menu_admin"],
    });

  it.each(cases)(
    "$name returns Not in your plan (Service) without calling the database",
    async (c) => {
      menuPlan();
      await expect(c.run("bistro", c.input)).resolves.toEqual({
        ok: false,
        error: {
          code: "feature_not_in_plan",
          message: "Not in your plan (Service)",
          detail: "pos",
        },
      });
      expect(m.rpc).not.toHaveBeenCalled();
    },
  );

  it("refuses the reload actions too", async () => {
    menuPlan();
    await expect(getPosSnapshotAction("bistro")).resolves.toMatchObject({
      ok: false,
      error: { code: "feature_not_in_plan" },
    });
    await expect(getOrderDetailAction("bistro", TABLE)).resolves.toMatchObject({
      ok: false,
      error: { code: "feature_not_in_plan" },
    });
    expect(m.loadPosSnapshot).not.toHaveBeenCalled();
    expect(m.loadOrderDetail).not.toHaveBeenCalled();
  });

  it("maps the database's PL001 for a plan that changed after the check", async () => {
    m.rpc.mockResolvedValue({
      data: null,
      error: { message: "feature_not_in_plan", details: "pos" },
    });
    await expect(openOrder("bistro", { table_id: TABLE })).resolves.toMatchObject({
      ok: false,
      error: { code: "feature_not_in_plan", message: "Not in your plan (Service)" },
    });
  });
});

describe("setLineStatus feature", () => {
  it("needs kds for preparing and ready, pos for served", async () => {
    m.rpc.mockResolvedValue({ data: lineRow, error: null });
    // The default test member has only `pos`.
    await expect(
      setLineStatus("bistro", { line_id: LINE, status: "ready" }),
    ).resolves.toMatchObject({ ok: false, error: { code: "feature_not_in_plan", detail: "kds" } });
    await expect(
      setLineStatus("bistro", { line_id: LINE, status: "served" }),
    ).resolves.toMatchObject({ ok: true });
  });
});

describe("setLineStatus roles (spec 006 AC 28)", () => {
  it("accepts kitchen for preparing and ready, never for served", async () => {
    m.rpc.mockResolvedValue({ data: lineRow, error: null });
    m.requireMember.mockResolvedValue({
      tenant: { id: TENANT, slug: "bistro", name: "Bistro", timezone: "Europe/Bucharest" },
      user: { id: "u", email: null },
      role: "kitchen",
      planCode: "service",
      features: ["pos", "kds"],
    });
    await setLineStatus("bistro", { line_id: LINE, status: "ready" });
    expect(m.requireMember).toHaveBeenLastCalledWith(
      "bistro",
      ["owner", "manager", "waiter", "kitchen"],
      {},
    );
    await setLineStatus("bistro", { line_id: LINE, status: "preparing" });
    expect(m.requireMember).toHaveBeenLastCalledWith(
      "bistro",
      ["owner", "manager", "waiter", "kitchen"],
      {},
    );
    await setLineStatus("bistro", { line_id: LINE, status: "served" });
    expect(m.requireMember).toHaveBeenLastCalledWith("bistro", WRITE, {});
  });
});

describe("reload actions", () => {
  it("returns the snapshot of the route tenant", async () => {
    const snap = { tenantId: TENANT, serverTime: ts, areas: [] };
    m.loadPosSnapshot.mockResolvedValue(snap);
    await expect(getPosSnapshotAction("bistro")).resolves.toEqual({ ok: true, data: snap });
    expect(m.loadPosSnapshot).toHaveBeenCalledWith(TENANT); // the id the one gate resolved
  });

  it("rejects a malformed slug", async () => {
    await expect(getPosSnapshotAction("A B")).resolves.toMatchObject({ ok: false });
    expect(m.loadPosSnapshot).not.toHaveBeenCalled();
  });

  it("returns null data for an unknown table and rejects a non-uuid", async () => {
    m.loadOrderDetail.mockResolvedValue(null);
    await expect(getOrderDetailAction("bistro", TABLE)).resolves.toEqual({ ok: true, data: null });
    expect(m.requireMember).toHaveBeenCalledTimes(1); // one gate
    expect(m.loadOrderDetail).toHaveBeenCalledWith(expect.objectContaining({ id: TENANT }), TABLE); // the tenant the one gate resolved
    await expect(getOrderDetailAction("bistro", "x")).resolves.toMatchObject({
      ok: false,
      error: { code: "invalid_input" },
    });
  });
});

describe("failure handling", () => {
  it("reports a row that does not match its schema as internal instead of throwing", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    m.rpc.mockResolvedValue({ data: { id: "x" }, error: null });
    await expect(cancelOrder("bistro", { order_id: ORDER, expected_version: 1 })).resolves.toEqual({
      ok: false,
      error: { code: "internal", message: "Something went wrong. Try again." },
    });
  });

  it("returns internal when a reload loader fails, without the database text", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    m.loadPosSnapshot.mockRejectedValue(new Error("Failed to load: relation secret"));
    const res = await getPosSnapshotAction("bistro");
    expect(res).toMatchObject({ ok: false, error: { code: "internal" } });
    expect(JSON.stringify(res)).not.toContain("secret");
  });
});
