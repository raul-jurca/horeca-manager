import { DEFAULT_MONEY_FORMAT } from "@repo/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";

const T = "11111111-1111-4111-8111-111111111111";
const TABLE = "22222222-2222-4222-8222-222222222222";
const TABLE2 = "22222222-2222-4222-8222-222222222223";
const U1 = "77777777-7777-4777-8777-777777777771";
const ts = (min: number) => new Date(Date.UTC(2026, 11, 25, 10, min)).toISOString();
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const h = vi.hoisted(() => {
  const results: Record<string, { data: unknown; error: unknown }> = {};
  const filters: Array<{ table: string; op: string; col: string; val: unknown }> = [];
  const from = (table: string) => {
    const chain: Record<string, unknown> = {};
    chain.select = () => chain;
    chain.order = () => chain;
    for (const op of ["eq", "in", "gte", "lt"]) {
      chain[op] = (col: string, val: unknown) => {
        filters.push({ table, op, col, val });
        return chain;
      };
    }
    chain.maybeSingle = () => Promise.resolve(results[table]);
    chain.then = (resolve: (v: unknown) => unknown) => resolve(results[table]);
    return chain;
  };
  return { results, filters, from, requireMember: vi.fn() };
});

vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth/require-member", () => ({ requireMember: h.requireMember }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ from: h.from }) }));

import { getBill, loadBill } from "./get-bill";
import { getClosedToday, loadClosedToday } from "./get-closed-today";
import { getOpenOrders, loadOpenOrders } from "./get-open-orders";

const ok = (data: unknown) => ({ data, error: null });
const tenant = {
  id: T,
  slug: "bistro",
  name: "Bistro",
  timezone: "Europe/Bucharest",
  format: DEFAULT_MONEY_FORMAT,
};
const member = (role: string) => ({
  tenant,
  user: { id: "u", email: null },
  role,
  planCode: "service",
  features: ["pos"],
});

beforeEach(() => {
  vi.clearAllMocks();
  h.filters.length = 0;
  for (const k of Object.keys(h.results)) delete h.results[k];
  h.requireMember.mockResolvedValue(member("waiter"));
});

const miniLine = (n: number, status: string, over: Record<string, unknown> = {}) => ({
  id: id(n),
  name: `Item ${n}`,
  quantity: 1,
  unit_price_minor: 1000,
  status,
  sent_at: status === "draft" ? null : ts(n),
  created_at: ts(n),
  ...over,
});

describe("getOpenOrders", () => {
  const order = (
    n: number,
    tableId: string,
    lines: unknown[],
    over: Record<string, unknown> = {},
  ) => ({
    id: id(100 + n),
    number: n,
    table_id: tableId,
    bill_requested_at: null,
    opened_by: U1,
    opened_at: ts(n),
    order_lines: lines,
    ...over,
  });

  beforeEach(() => {
    h.results.dining_tables = ok([
      { id: TABLE, label: "S1" },
      { id: TABLE2, label: "S2" },
    ]);
    h.results.tenant_members = ok([{ user_id: U1, display_name: "Andrei Popa" }]);
  });

  it("derives state, summary, waiting and total, in the default order, with the tenant format", async () => {
    h.results.orders = ok([
      order(1, TABLE, [miniLine(1, "served")]), // nothing waiting, opened first
      order(2, TABLE2, [miniLine(2, "sent"), miniLine(3, "draft"), miniLine(4, "voided")]), // waiting
    ]);
    const snap = await getOpenOrders("bistro");
    expect(snap.tenantId).toBe(T);
    expect(snap.format).toEqual(DEFAULT_MONEY_FORMAT);
    expect(snap.orders.map((o) => [o.number, o.tableLabel, o.state])).toEqual([
      [2, "S2", "sent"], // waiting orders first
      [1, "S1", "served"],
    ]);
    expect(snap.orders[0]).toMatchObject({
      openerName: "Andrei P.",
      waitingSince: ts(2),
      totalMinor: 1000, // the draft and the voided line are not in it
      summary: {
        first: [
          { quantity: 1, name: "Item 2" },
          { quantity: 1, name: "Item 3" }, // drafts show in the summary
        ],
        more: 0,
      },
    });
    expect(snap.orders[1]!.waitingSince).toBeNull();
    expect(snap.openCount).toBe(2);
    expect(snap.openTotalMinor).toBe(2000);
    expect(snap.counts).toEqual({ all: 2, preparing: 0, ready: 0, bill_requested: 0, served: 1 });
    expect(Date.parse(snap.serverTime)).not.toBeNaN();
  });

  it("scopes every query to the route's tenant and to open orders", async () => {
    h.results.orders = ok([]);
    await getOpenOrders("bistro");
    for (const table of ["orders", "dining_tables", "tenant_members"]) {
      expect(h.filters).toContainEqual({ table, op: "eq", col: "tenant_id", val: T });
    }
    expect(h.filters).toContainEqual({ table: "orders", op: "eq", col: "status", val: "open" });
  });

  it("is empty for no orders and shows a dash for a missing opener or table", async () => {
    h.results.orders = ok([]);
    await expect(getOpenOrders("bistro")).resolves.toMatchObject({
      orders: [],
      openCount: 0,
      openTotalMinor: 0,
    });
    h.results.orders = ok([
      order(1, "99999999-9999-4999-8999-999999999999", [], { opened_by: id(9) }),
    ]);
    const snap = await getOpenOrders("bistro");
    expect(snap.orders[0]).toMatchObject({ openerName: "—", tableLabel: "?", state: "not_sent" });
  });

  it("lets a host read it", async () => {
    h.requireMember.mockResolvedValue(member("host"));
    h.results.orders = ok([]);
    await expect(getOpenOrders("bistro")).resolves.toBeTruthy();
    expect(h.requireMember).toHaveBeenCalledWith(
      "bistro",
      ["owner", "manager", "host", "waiter"],
      {},
    );
  });

  it("throws on a database error and on a row that does not parse", async () => {
    h.results.orders = { data: null, error: { message: "boom" } };
    await expect(getOpenOrders("bistro")).rejects.toThrow("boom");
    h.results.orders = ok([{ id: "x" }]);
    await expect(getOpenOrders("bistro")).rejects.toThrow();
  });

  it("does not read anything when the gate refuses", async () => {
    h.requireMember.mockRejectedValue(new Error("NEXT_HTTP_ERROR_FALLBACK;403"));
    await expect(getOpenOrders("bistro")).rejects.toThrow("403");
    expect(h.filters).toEqual([]);
  });
});

describe("getClosedToday", () => {
  const closed = (n: number, payments: unknown[], currency = "RON") => ({
    id: id(200 + n),
    number: n,
    table_id: TABLE,
    closed_at: ts(30 + n),
    order_lines: [
      { quantity: 2, unit_price_minor: 1000, status: "served", currency },
      { quantity: 1, unit_price_minor: 500, status: "voided", currency },
    ],
    payments,
  });
  const payment = (
    n: number,
    method: string,
    amount: number,
    tip: number,
    voided: string | null = null,
  ) => ({
    id: id(300 + n),
    amount_minor: amount,
    tip_minor: tip,
    method,
    created_at: ts(n),
    voided_at: voided,
  });

  beforeEach(() => {
    h.requireMember.mockResolvedValue(member("manager"));
    h.results.dining_tables = ok([{ id: TABLE, label: "S1" }]);
  });

  it("requires owner or manager before reading anything", async () => {
    h.results.orders = ok([]);
    await getClosedToday("bistro");
    expect(h.requireMember).toHaveBeenCalledWith("bistro", ["owner", "manager"], {});

    vi.clearAllMocks();
    h.filters.length = 0;
    h.requireMember.mockRejectedValue(new Error("NEXT_HTTP_ERROR_FALLBACK;403"));
    await expect(getClosedToday("bistro")).rejects.toThrow("403");
    expect(h.filters).toEqual([]);
  });

  it("filters to the tenant's local day", async () => {
    h.results.orders = ok([]);
    vi.useFakeTimers({ now: new Date("2026-12-24T23:30:00Z"), toFake: ["Date"] });
    try {
      const snap = await getClosedToday("bistro");
      // 23:30 UTC on the 24th is already the 25th in Bucharest
      expect(snap.day).toEqual({
        from: "2026-12-24T22:00:00.000Z",
        to: "2026-12-25T22:00:00.000Z",
        timezone: "Europe/Bucharest",
      });
      expect(h.filters).toContainEqual({ table: "orders", op: "eq", col: "status", val: "closed" });
      expect(h.filters).toContainEqual({
        table: "orders",
        op: "gte",
        col: "closed_at",
        val: snap.day.from,
      });
      expect(h.filters).toContainEqual({
        table: "orders",
        op: "lt",
        col: "closed_at",
        val: snap.day.to,
      });
      expect(h.filters).toContainEqual({ table: "orders", op: "eq", col: "tenant_id", val: T });
    } finally {
      vi.useRealTimers();
    }
  });

  it("totals the paid lines, sums the tips and lists the methods, without voided payments", async () => {
    h.results.orders = ok([
      closed(1, [
        payment(2, "card", 1000, 100),
        payment(1, "cash", 1000, 50),
        payment(3, "other", 999, 999, ts(40)),
      ]),
    ]);
    const snap = await getClosedToday("bistro");
    expect(snap.orders).toEqual([
      {
        id: id(201),
        number: 1,
        tableLabel: "S1",
        closedAt: ts(31),
        currency: "RON",
        totalMinor: 2000,
        tipsMinor: 150,
        methods: ["cash", "card"], // in the order of first use
      },
    ]);
  });

  it("carries the currency the order was taken in", async () => {
    h.results.orders = ok([closed(1, [payment(1, "cash", 2000, 0)], "EUR")]);
    const snap = await getClosedToday("bistro");
    expect(snap.orders[0]!.currency).toBe("EUR");
    expect(snap.format).toEqual(DEFAULT_MONEY_FORMAT);
  });
});

describe("getBill", () => {
  const orderRow = (over: Record<string, unknown> = {}) => ({
    id: id(400),
    tenant_id: T,
    table_id: TABLE,
    number: 5,
    status: "open",
    guest_count: 2,
    bill_requested_at: null,
    opened_by: U1,
    opened_at: ts(0),
    closed_at: null,
    version: 4,
    split_parts: null,
    split_base_minor: null,
    client_key: null,
    split_seq: 0,
    created_at: ts(0),
    updated_at: ts(0),
    ...over,
  });
  const lineRow = (n: number, status: string, qty = 1, price = 1000) => ({
    id: id(n),
    tenant_id: T,
    order_id: id(400),
    menu_item_id: null,
    name: `Item ${n}`,
    unit_price_minor: price,
    currency: "RON",
    station: "kitchen",
    quantity: qty,
    note: null,
    status,
    send_batch: status === "draft" ? null : 1,
    client_key: id(500 + n),
    sent_at: status === "draft" ? null : ts(n),
    ready_at: null,
    served_at: null,
    bumped_at: null,
    voided_by: null,
    void_reason: null,
    voided_at: null,
    created_at: ts(n),
    updated_at: ts(n),
  });
  const paymentRow = (n: number, over: Record<string, unknown> = {}) => ({
    id: id(600 + n),
    tenant_id: T,
    order_id: id(400),
    amount_minor: 1000,
    tip_minor: 0,
    kind: "amount",
    split_seq: null,
    split_part: null,
    method: "cash",
    client_key: id(700 + n),
    created_by: U1,
    created_at: ts(n),
    updated_at: ts(n),
    voided_by: null,
    void_reason: null,
    voided_at: null,
    ...over,
  });

  beforeEach(() => {
    h.results.dining_tables = ok({ id: TABLE, label: "S1" });
  });

  it("returns null for a bad id, an unknown table and a table with no open order", async () => {
    await expect(getBill("bistro", "nope")).resolves.toBeNull();
    h.results.dining_tables = ok(null);
    h.results.orders = ok(null);
    await expect(getBill("bistro", TABLE)).resolves.toBeNull();
    h.results.dining_tables = ok({ id: TABLE, label: "S1" });
    await expect(getBill("bistro", TABLE)).resolves.toBeNull();
  });

  it("shows only the lines on the bill, with figures from the domain", async () => {
    h.results.orders = ok(orderRow());
    h.results.order_lines = ok([
      lineRow(1, "served", 3),
      lineRow(2, "draft"),
      lineRow(3, "voided"),
      lineRow(4, "sent"),
    ]);
    h.results.payments = ok([
      paymentRow(1, { kind: "items", amount_minor: 2000, tip_minor: 300 }),
      paymentRow(2, { amount_minor: 500, voided_at: ts(9), void_reason: "x", voided_by: U1 }),
    ]);
    h.results.payment_lines = ok([
      {
        id: id(800),
        tenant_id: T,
        payment_id: id(601),
        order_line_id: id(1),
        quantity: 2,
        created_at: ts(1),
        updated_at: ts(1),
      },
    ]);
    const bill = await getBill("bistro", TABLE);
    expect(bill).not.toBeNull();
    expect(bill!.lines.map((l) => l.id)).toEqual([id(1), id(4)]);
    expect(bill!.payments).toHaveLength(2); // the voided one stays visible
    expect(bill!.summary).toMatchObject({
      totalMinor: 4000,
      paidMinor: 2000,
      balanceMinor: 2000,
      tipsMinor: 300,
      paidUnits: { [id(1)]: 2 },
      close: { ok: false, reasons: ["drafts", "unserved_lines", "balance"] },
    });
    expect(bill!.splitParts).toBeNull();
    expect(bill!.format).toEqual(DEFAULT_MONEY_FORMAT);
    expect(h.filters).toContainEqual({
      table: "payment_lines",
      op: "in",
      col: "payment_id",
      val: [id(601), id(602)],
    });
  });

  it("includes the equal split's parts, recomputed from the balance", async () => {
    h.results.orders = ok(orderRow({ split_parts: 3, split_base_minor: 10000, split_seq: 1 }));
    h.results.order_lines = ok([lineRow(1, "served", 1, 10000)]);
    h.results.payments = ok([
      paymentRow(1, {
        kind: "equal_part",
        split_seq: 1,
        split_part: 1,
        amount_minor: 3334,
        method: "card",
      }),
    ]);
    h.results.payment_lines = ok([]);
    const bill = await getBill("bistro", TABLE);
    expect(bill!.splitParts!.map((p) => [p.part, p.paid, p.amountMinor])).toEqual([
      [1, true, 3334],
      [2, false, 3333],
      [3, false, 3333],
    ]);
  });

  it("skips the payment_lines query when nothing was paid and scopes queries to the tenant", async () => {
    h.results.orders = ok(orderRow());
    h.results.order_lines = ok([]);
    h.results.payments = ok([]);
    const bill = await getBill("bistro", TABLE);
    expect(bill!.summary.balanceMinor).toBe(0);
    expect(h.filters.some((f) => f.table === "payment_lines")).toBe(false);
    for (const table of ["dining_tables", "orders", "order_lines", "payments"]) {
      expect(h.filters).toContainEqual({ table, op: "eq", col: "tenant_id", val: T });
    }
  });

  it("throws on a database error", async () => {
    h.results.orders = { data: null, error: { message: "boom" } };
    await expect(getBill("bistro", TABLE)).rejects.toThrow("boom");
  });
});

describe("the tenant loaders do not gate (issue 228)", () => {
  it("loads from the tenant it is given and never reads the plan again", async () => {
    h.results.orders = ok([]);
    h.results.dining_tables = ok([]);
    h.results.tenant_members = ok([]);
    const snap = await loadOpenOrders(tenant);
    expect(snap.tenantId).toBe(T);
    expect(h.requireMember).not.toHaveBeenCalled();

    h.results.orders = ok(null);
    await expect(loadBill(tenant, TABLE)).resolves.toBeNull();
    h.results.orders = ok([]);
    await expect(loadClosedToday(tenant)).resolves.toBeTruthy();
    expect(h.requireMember).not.toHaveBeenCalled();
  });

  it("the gated versions still gate once", async () => {
    h.results.orders = ok([]);
    h.results.dining_tables = ok([]);
    h.results.tenant_members = ok([]);
    await getOpenOrders("bistro");
    expect(h.requireMember).toHaveBeenCalledTimes(1);
  });
});
