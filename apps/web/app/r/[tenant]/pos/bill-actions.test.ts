import { beforeEach, describe, expect, it, vi } from "vitest";
import { POS_ERROR_CODES } from "@repo/shared";

const m = vi.hoisted(() => {
  const ownItem = { data: { id: "x" } as unknown, error: null as unknown };
  const eqCalls: Array<[string, unknown]> = [];
  const chain: Record<string, unknown> = {};
  chain.select = () => chain;
  chain.eq = (col: string, val: unknown) => {
    eqCalls.push([col, val]);
    return chain;
  };
  chain.maybeSingle = () => Promise.resolve(ownItem);
  return {
    requireMember: vi.fn(),
    rpc: vi.fn(),
    from: vi.fn(() => chain),
    ownItem,
    eqCalls,
    updateTag: vi.fn(),
    loadBill: vi.fn(),
    loadOpenOrders: vi.fn(),
    loadClosedToday: vi.fn(),
  };
});

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ unstable_rethrow: vi.fn() }));
vi.mock("next/cache", () => ({ updateTag: m.updateTag }));
vi.mock("@/lib/auth/require-member", () => ({ requireMember: m.requireMember }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ rpc: m.rpc, from: m.from }),
}));
vi.mock("@/lib/pos/get-bill", () => ({ loadBill: m.loadBill }));
vi.mock("@/lib/pos/get-open-orders", () => ({ loadOpenOrders: m.loadOpenOrders }));
vi.mock("@/lib/pos/get-closed-today", () => ({ loadClosedToday: m.loadClosedToday }));

import {
  clearSplit,
  closeOrder,
  getBillAction,
  getClosedTodayAction,
  getOpenOrdersAction,
  recordPayment,
  setMenuItemAvailable,
  setSplit,
  voidPayment,
} from "./bill-actions";

const TENANT = "11111111-1111-4111-8111-111111111111";
const OTHER_TENANT = "99999999-9999-4999-8999-999999999999";
const TABLE = "22222222-2222-4222-8222-222222222222";
const ORDER = "33333333-3333-4333-8333-333333333333";
const LINE = "44444444-4444-4444-8444-444444444444";
const ITEM = "55555555-5555-4555-8555-555555555555";
const KEY = "66666666-6666-4666-8666-666666666666";
const PAYMENT = "88888888-8888-4888-8888-888888888888";
const USER = "77777777-7777-4777-8777-777777777777";
const ts = "2026-12-25T10:00:00+00:00";

const orderRow = {
  id: ORDER,
  tenant_id: TENANT,
  table_id: TABLE,
  number: 58,
  status: "open",
  guest_count: 4,
  bill_requested_at: null,
  opened_by: USER,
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
const paymentRow = {
  id: PAYMENT,
  tenant_id: TENANT,
  order_id: ORDER,
  amount_minor: 18600,
  tip_minor: 1400,
  kind: "amount",
  split_seq: null,
  split_part: null,
  method: "card",
  client_key: KEY,
  created_by: USER,
  created_at: ts,
  updated_at: ts,
  voided_by: null,
  void_reason: null,
  voided_at: null,
};
const itemRow = {
  id: ITEM,
  tenant_id: TENANT,
  category_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  name: "Papanasi",
  description: null,
  price_minor: 2800,
  currency: "RON",
  available: false,
  sort_order: 0,
  allergens: [],
  dietary: [],
  featured: false,
  archived_at: null,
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
const common = { order_id: ORDER, method: "card", client_key: KEY };
const cases: Case[] = [
  {
    name: "recordPayment (amount)",
    run: recordPayment,
    fn: "pos_record_payment",
    input: { ...common, kind: "amount", amount_minor: 18600, tip_minor: 1400 },
    bad: { ...common, kind: "amount", amount_minor: 0 },
    row: paymentRow,
    roles: WRITE,
    args: {
      p_order_id: ORDER,
      p_kind: "amount",
      p_method: "card",
      p_tip_minor: 1400,
      p_client_key: KEY,
      p_amount_minor: 18600,
    },
  },
  {
    name: "recordPayment (equal part)",
    run: recordPayment,
    fn: "pos_record_payment",
    input: { ...common, kind: "equal_part", split_seq: 2, split_part: 3, amount_minor: 3333 },
    bad: { ...common, kind: "equal_part", split_seq: 2, split_part: 21, amount_minor: 3333 },
    row: { ...paymentRow, kind: "equal_part", split_seq: 2, split_part: 3, amount_minor: 3333 },
    roles: WRITE,
    args: {
      p_order_id: ORDER,
      p_kind: "equal_part",
      p_method: "card",
      p_tip_minor: 0,
      p_client_key: KEY,
      p_split_seq: 2,
      p_split_part: 3,
      p_amount_minor: 3333,
    },
  },
  {
    name: "recordPayment (items)",
    run: recordPayment,
    fn: "pos_record_payment",
    input: {
      ...common,
      kind: "items",
      tip_minor: 600,
      lines: [{ order_line_id: LINE, quantity: 2 }],
    },
    bad: { ...common, kind: "items", lines: [] },
    row: { ...paymentRow, kind: "items", amount_minor: 2400, tip_minor: 600 },
    roles: WRITE,
    args: {
      p_order_id: ORDER,
      p_kind: "items",
      p_method: "card",
      p_tip_minor: 600,
      p_client_key: KEY,
      p_lines: [{ order_line_id: LINE, quantity: 2 }],
    },
  },
  {
    name: "setSplit",
    run: setSplit,
    fn: "pos_set_split",
    input: { order_id: ORDER, parts: 3, expected_version: 2 },
    bad: { order_id: ORDER, parts: 1, expected_version: 2 },
    row: { ...orderRow, split_parts: 3, split_base_minor: 10000, split_seq: 1 },
    roles: WRITE,
    args: { p_order_id: ORDER, p_parts: 3, p_expected_version: 2 },
  },
  {
    name: "clearSplit",
    run: clearSplit,
    fn: "pos_clear_split",
    input: { order_id: ORDER, expected_version: 2 },
    bad: { order_id: ORDER },
    row: orderRow,
    roles: WRITE,
    args: { p_order_id: ORDER, p_expected_version: 2 },
  },
  {
    name: "voidPayment",
    run: voidPayment,
    fn: "pos_void_payment",
    input: { payment_id: PAYMENT, reason: "Wrong amount" },
    bad: { payment_id: PAYMENT, reason: "  " },
    row: { ...paymentRow, voided_at: ts, void_reason: "Wrong amount", voided_by: USER },
    roles: ["owner", "manager"],
    args: { p_payment_id: PAYMENT, p_reason: "Wrong amount" },
  },
  {
    name: "closeOrder",
    run: closeOrder,
    fn: "pos_close_order",
    input: { order_id: ORDER, expected_version: 2 },
    bad: { order_id: ORDER, expected_version: 0 },
    row: { ...orderRow, status: "closed", closed_at: ts },
    roles: WRITE,
    args: { p_order_id: ORDER, p_expected_version: 2 },
  },
];

beforeEach(() => {
  vi.clearAllMocks();
  m.ownItem.data = { id: ITEM };
  m.ownItem.error = null;
  m.eqCalls.length = 0;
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
    await expect(c.run("bistro", c.input)).resolves.toMatchObject({ ok: false, error: { code } });
  });

  it("returns Not in your plan without calling the database when the plan lacks pos", async () => {
    m.requireMember.mockResolvedValue({
      tenant: { id: TENANT, slug: "bistro", name: "Bistro", timezone: "Europe/Bucharest" },
      user: { id: "u", email: null },
      role: "waiter",
      planCode: "menu",
      features: ["public_page", "menu_admin"],
    });
    await expect(c.run("bistro", c.input)).resolves.toMatchObject({
      ok: false,
      error: { code: "feature_not_in_plan", detail: "pos" },
    });
    expect(m.rpc).not.toHaveBeenCalled();
  });
});

describe("roles", () => {
  it("never lets a host write", () => {
    for (const c of cases) expect(c.roles).not.toContain("host");
  });
  it("lets only owner and manager void a payment", async () => {
    m.rpc.mockResolvedValue({ data: paymentRow, error: null });
    await voidPayment("bistro", { payment_id: PAYMENT, reason: "x" });
    expect(m.requireMember).toHaveBeenCalledWith("bistro", ["owner", "manager"], {});
  });
});

describe("recordPayment", () => {
  it("defaults the tip to 0 and drops arguments of the other kinds", async () => {
    m.rpc.mockResolvedValue({ data: paymentRow, error: null });
    await recordPayment("bistro", {
      ...common,
      kind: "amount",
      amount_minor: 100,
      lines: [{ order_line_id: LINE, quantity: 1 }],
      split_part: 1,
    });
    expect(m.rpc.mock.calls[0]![1]).toEqual({
      p_tenant_id: TENANT,
      p_order_id: ORDER,
      p_kind: "amount",
      p_method: "card",
      p_tip_minor: 0,
      p_client_key: KEY,
      p_amount_minor: 100,
    });
  });

  it("never sends an amount for an item payment", async () => {
    m.rpc.mockResolvedValue({ data: paymentRow, error: null });
    await recordPayment("bistro", {
      ...common,
      kind: "items",
      amount_minor: 1,
      lines: [{ order_line_id: LINE, quantity: 1 }],
    });
    expect(m.rpc.mock.calls[0]![1]).not.toHaveProperty("p_amount_minor");
  });

  it.each([
    ["a negative tip", { tip_minor: -1 }],
    ["a tip above the cap", { tip_minor: 1_000_001 }],
    ["a fractional tip", { tip_minor: 1.5 }],
    ["an unknown method", { method: "bitcoin" }],
    ["a missing key", { client_key: undefined }],
    [
      "a repeated line",
      {
        lines: [
          { order_line_id: LINE, quantity: 1 },
          { order_line_id: LINE, quantity: 1 },
        ],
      },
    ],
    ["a line of 100 units", { lines: [{ order_line_id: LINE, quantity: 100 }] }],
    ["an unknown kind", { kind: "refund" }],
  ])("rejects %s", async (_n, over) => {
    const input = {
      ...common,
      kind: "items",
      lines: [{ order_line_id: LINE, quantity: 1 }],
      ...over,
    };
    await expect(recordPayment("bistro", input)).resolves.toMatchObject({
      ok: false,
      error: { code: "invalid_input" },
    });
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("answers a replayed key whose payment was voided later with that payment (voided_at set)", async () => {
    const voided = { ...paymentRow, voided_at: ts, void_reason: "x", voided_by: USER };
    m.rpc.mockResolvedValue({ data: voided, error: null });
    const res = await recordPayment("bistro", { ...common, kind: "amount", amount_minor: 18600 });
    expect(res).toMatchObject({ ok: true, data: { voided_at: ts } });
  });

  it.each([
    ["already_paid", "", undefined],
    ["part_already_paid", "", undefined],
    ["split_active", "", undefined],
    ["invalid_split", "remaining_minor=5", 5],
    ["invalid_amount", "remaining_minor=18600", 18600],
    ["invalid_amount", "zero_amount", undefined],
    ["part_amount_changed", "amount_minor=3334", 3334],
    ["overpayment", "remaining_minor=250", 250],
  ])("maps %s (%s) with its amount", async (code, details, amountMinor) => {
    m.rpc.mockResolvedValue({ data: null, error: { message: code, details } });
    const res = await recordPayment("bistro", { ...common, kind: "amount", amount_minor: 1 });
    expect(res).toMatchObject({ ok: false, error: { code } });
    expect((res as { error: { amountMinor?: number } }).error.amountMinor).toBe(amountMinor);
  });
});

describe("setMenuItemAvailable", () => {
  it("sets the flag, then refreshes the menu tag of the item's tenant", async () => {
    m.rpc.mockResolvedValue({ data: itemRow, error: null });
    const res = await setMenuItemAvailable("bistro", { item_id: ITEM, available: false });
    expect(res).toEqual({ ok: true, data: itemRow });
    expect(m.rpc).toHaveBeenCalledWith("set_menu_item_available", {
      p_item_id: ITEM,
      p_available: false,
    });
    // spec 006 Q-X: the host switches a dish sold out too, kitchen never
    expect(m.requireMember).toHaveBeenCalledWith(
      "bistro",
      ["owner", "manager", "host", "waiter"],
      {},
    );
    expect(m.updateTag).toHaveBeenCalledTimes(1);
    expect(m.updateTag).toHaveBeenCalledWith(`tenant:${TENANT}:menu`);
  });

  it("looks the item up in the route's tenant only", async () => {
    m.rpc.mockResolvedValue({ data: itemRow, error: null });
    await setMenuItemAvailable("bistro", { item_id: ITEM, available: true });
    expect(m.eqCalls).toContainEqual(["tenant_id", TENANT]);
    expect(m.eqCalls).toContainEqual(["id", ITEM]);
  });

  it("answers not_found, without writing or refreshing, for an item of another tenant", async () => {
    m.ownItem.data = null;
    await expect(
      setMenuItemAvailable("bistro", { item_id: ITEM, available: true }),
    ).resolves.toMatchObject({ ok: false, error: { code: "not_found" } });
    expect(m.rpc).not.toHaveBeenCalled();
    expect(m.updateTag).not.toHaveBeenCalled();
  });

  it("does not refresh the menu when the function fails", async () => {
    m.rpc.mockResolvedValue({ data: null, error: { message: "forbidden", details: "" } });
    await expect(
      setMenuItemAvailable("bistro", { item_id: ITEM, available: true }),
    ).resolves.toMatchObject({ ok: false, error: { code: "forbidden" } });
    expect(m.updateTag).not.toHaveBeenCalled();
  });

  it("does not leak a lookup error", async () => {
    m.ownItem.error = { message: "connection refused to 10.0.0.1" };
    const res = await setMenuItemAvailable("bistro", { item_id: ITEM, available: true });
    expect(res).toMatchObject({ ok: false, error: { code: "internal" } });
    expect(JSON.stringify(res)).not.toContain("10.0.0.1");
  });

  it("rejects bad input", async () => {
    await expect(
      setMenuItemAvailable("bistro", { item_id: "x", available: true }),
    ).resolves.toMatchObject({ ok: false, error: { code: "invalid_input" } });
    await expect(
      setMenuItemAvailable("bistro", { item_id: ITEM, available: "no" }),
    ).resolves.toMatchObject({ ok: false, error: { code: "invalid_input" } });
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("is refused when the plan lacks pos", async () => {
    m.requireMember.mockResolvedValue({
      tenant: { id: TENANT, slug: "bistro", name: "Bistro", timezone: "Europe/Bucharest" },
      user: { id: "u", email: null },
      role: "waiter",
      planCode: "menu",
      features: ["public_page"],
    });
    await expect(
      setMenuItemAvailable("bistro", { item_id: ITEM, available: true }),
    ).resolves.toMatchObject({ ok: false, error: { code: "feature_not_in_plan" } });
    expect(m.from).not.toHaveBeenCalled();
    expect(m.updateTag).not.toHaveBeenCalled();
  });
});

describe("reload actions", () => {
  it("returns the bill of the route tenant, null for an unknown table", async () => {
    m.loadBill.mockResolvedValue({ tenantId: TENANT });
    await expect(getBillAction("bistro", TABLE)).resolves.toEqual({
      ok: true,
      data: { tenantId: TENANT },
    });
    expect(m.requireMember).toHaveBeenCalledTimes(1); // one gate
    expect(m.loadBill).toHaveBeenCalledWith(expect.objectContaining({ id: TENANT }), TABLE); // the tenant the one gate resolved
    m.loadBill.mockResolvedValue(null);
    await expect(getBillAction("bistro", TABLE)).resolves.toEqual({ ok: true, data: null });
  });

  it("rejects a bad slug or table id, and a plan without pos", async () => {
    await expect(getBillAction("A B", TABLE)).resolves.toMatchObject({ ok: false });
    await expect(getBillAction("bistro", "x")).resolves.toMatchObject({
      ok: false,
      error: { code: "invalid_input" },
    });
    expect(m.loadBill).not.toHaveBeenCalled();
    m.requireMember.mockResolvedValue({
      tenant: { id: TENANT },
      role: "waiter",
      features: ["public_page"],
    });
    await expect(getOpenOrdersAction("bistro")).resolves.toMatchObject({
      ok: false,
      error: { code: "feature_not_in_plan" },
    });
    expect(m.loadOpenOrders).not.toHaveBeenCalled();
  });

  it("lets any member read the open orders", async () => {
    m.loadOpenOrders.mockResolvedValue({ orders: [] });
    await expect(getOpenOrdersAction("bistro")).resolves.toEqual({
      ok: true,
      data: { orders: [] },
    });
    expect(m.requireMember).toHaveBeenCalledTimes(1); // one gate, the loader does not gate again
    expect(m.requireMember).toHaveBeenCalledWith(
      "bistro",
      ["owner", "manager", "host", "waiter"],
      {},
    );
    expect(m.loadOpenOrders).toHaveBeenCalledWith(expect.objectContaining({ id: TENANT }));
  });

  it("loads closed orders only after requireMember(owner, manager)", async () => {
    m.loadClosedToday.mockResolvedValue({ orders: [] });
    await getClosedTodayAction("bistro");
    expect(m.requireMember).toHaveBeenCalledWith("bistro", ["owner", "manager"], {});
    expect(m.requireMember).toHaveBeenCalledTimes(1);
    expect(m.loadClosedToday).toHaveBeenCalledWith(expect.objectContaining({ id: TENANT }));
  });

  it("never loads closed orders for a waiter or host (the gate throws)", async () => {
    m.requireMember.mockRejectedValue(new Error("NEXT_HTTP_ERROR_FALLBACK;403"));
    await expect(getClosedTodayAction("bistro")).rejects.toThrow("403");
    expect(m.loadClosedToday).not.toHaveBeenCalled();
  });

  it("reports a loader failure as internal without its text", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    m.loadOpenOrders.mockRejectedValue(new Error("password=hunter2"));
    const res = await getOpenOrdersAction("bistro");
    expect(res).toMatchObject({ ok: false, error: { code: "internal" } });
    expect(JSON.stringify(res)).not.toContain("hunter2");
  });
});
