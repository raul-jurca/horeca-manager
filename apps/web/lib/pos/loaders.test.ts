import { beforeEach, describe, expect, it, vi } from "vitest";

const T = "11111111-1111-4111-8111-111111111111";
const TABLE = "22222222-2222-4222-8222-222222222222";
const AREA = "33333333-3333-4333-8333-333333333333";
const EL = "66666666-6666-4666-8666-666666666666";
const OTHER_AREA = "77777777-7777-4777-8777-777777777777";
const ORDER = "44444444-4444-4444-8444-444444444444";
const ts = "2026-12-24T10:00:00+00:00";

const h = vi.hoisted(() => {
  const results: Record<string, { data: unknown; error: unknown }> = {};
  const filters: Array<{ table: string; col: string; val: unknown }> = [];
  const from = (table: string) => {
    const chain: Record<string, unknown> = {};
    chain.select = () => chain;
    chain.order = () => chain;
    chain.eq = (col: string, val: unknown) => {
      filters.push({ table, col, val });
      return chain;
    };
    chain.is = (col: string, val: unknown) => {
      filters.push({ table, col, val: `is ${String(val)}` });
      return chain;
    };
    chain.maybeSingle = () => Promise.resolve(results[table]);
    chain.then = (resolve: (v: unknown) => unknown) => resolve(results[table]);
    return chain;
  };
  return { results, filters, from, requireMember: vi.fn() };
});

vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth/require-member", () => ({ requireMember: h.requireMember }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ from: h.from }) }));

import { countLines, getPosSnapshot } from "./get-pos-snapshot";
import { getOrderDetail } from "./get-order-detail";

const ok = (data: unknown) => ({ data, error: null });
const table = (id: string, area_id: string, label: string) => ({
  id,
  area_id,
  label,
  seats: 4,
  shape: "square",
  width: 2,
  height: 2,
  pos_x: 1,
  pos_y: 2,
});
const line = (id: string, status: string) => ({
  id,
  tenant_id: T,
  order_id: ORDER,
  menu_item_id: null,
  name: "Pizza",
  unit_price_minor: 100,
  currency: "RON",
  station: "kitchen",
  quantity: 1,
  note: null,
  status,
  send_batch: status === "draft" ? null : 1,
  client_key: id,
  sent_at: status === "draft" ? null : ts,
  ready_at: null,
  served_at: null,
  bumped_at: null,
  voided_by: null,
  void_reason: null,
  voided_at: null,
  created_at: ts,
  updated_at: ts,
});

beforeEach(() => {
  h.filters.length = 0;
  for (const k of Object.keys(h.results)) delete h.results[k];
  h.requireMember.mockResolvedValue({
    tenant: { id: T, slug: "bistro" },
    role: "host",
    planCode: "service",
    features: ["pos"],
  });
});

describe("countLines", () => {
  it("counts by status with zeros for the rest", () => {
    expect(countLines([{ status: "ready" }, { status: "ready" }, { status: "draft" }])).toEqual({
      draft: 1,
      sent: 0,
      preparing: 0,
      ready: 2,
      served: 0,
      voided: 0,
    });
  });
});

describe("getPosSnapshot", () => {
  it("groups tables by area, attaches open orders with line counts and adds the server time", async () => {
    const T2 = "55555555-5555-4555-8555-555555555555";
    h.results.areas = ok([{ id: AREA, name: "Main", grid_width: 20, grid_height: 14 }]);
    h.results.map_elements = ok([
      {
        id: EL,
        area_id: AREA,
        kind: "bar",
        pos_x: 16,
        pos_y: 2,
        width: 2,
        height: 10,
        label: "Bar",
      },
      {
        id: EL,
        area_id: OTHER_AREA,
        kind: "wall",
        pos_x: 0,
        pos_y: 0,
        width: 4,
        height: 1,
        label: null,
      },
    ]);
    h.results.dining_tables = ok([table(TABLE, AREA, "T1"), table(T2, AREA, "T2")]);
    h.results.orders = ok([
      {
        id: ORDER,
        table_id: TABLE,
        status: "open",
        guest_count: 4,
        bill_requested_at: null,
        opened_at: ts,
        version: 3,
        order_lines: [{ status: "sent" }, { status: "ready" }],
      },
    ]);

    const snap = await getPosSnapshot("bistro");
    expect(h.requireMember).toHaveBeenCalledWith(
      "bistro",
      ["owner", "manager", "host", "waiter"],
      {},
    );
    expect(snap.tenantId).toBe(T);
    expect(Number.isNaN(Date.parse(snap.serverTime))).toBe(false);
    expect(snap.areas).toHaveLength(1);
    const [t1, t2] = snap.areas[0]!.tables;
    expect(t1).toMatchObject({
      id: TABLE,
      label: "T1",
      seats: 4,
      shape: "square",
      width: 2,
      height: 2,
      pos_x: 1,
      pos_y: 2,
    });
    expect(snap.areas[0]).toMatchObject({ grid_width: 20, grid_height: 14 });
    // elements are grouped by area and carry no tenant or area ids
    expect(snap.areas[0]!.elements).toEqual([
      { id: EL, kind: "bar", pos_x: 16, pos_y: 2, width: 2, height: 10, label: "Bar" },
    ]);
    expect(t1!.order).toMatchObject({ id: ORDER, version: 3, guest_count: 4 });
    expect(t1!.order!.lineCounts).toMatchObject({ sent: 1, ready: 1, draft: 0 });
    expect(t2!.order).toBeNull();
    // every query is scoped to the route tenant
    for (const t of ["areas", "dining_tables", "map_elements", "orders"]) {
      expect(h.filters).toContainEqual({ table: t, col: "tenant_id", val: T });
    }
    expect(h.filters).toContainEqual({ table: "orders", col: "status", val: "open" });
  });

  it("returns empty areas for a tenant without a floor plan", async () => {
    h.results.areas = ok([]);
    h.results.dining_tables = ok([]);
    h.results.map_elements = ok([]);
    h.results.orders = ok([]);
    await expect(getPosSnapshot("bistro")).resolves.toMatchObject({ areas: [] });
  });

  it("throws when a query fails", async () => {
    h.results.areas = { data: null, error: { message: "boom" } };
    h.results.dining_tables = ok([]);
    h.results.orders = ok([]);
    await expect(getPosSnapshot("bistro")).rejects.toThrow("boom");
  });

  it("throws when the map elements query fails", async () => {
    h.results.areas = ok([]);
    h.results.dining_tables = ok([]);
    h.results.map_elements = { data: null, error: { message: "no elements" } };
    h.results.orders = ok([]);
    await expect(getPosSnapshot("bistro")).rejects.toThrow("no elements");
  });
});

describe("getOrderDetail", () => {
  it("returns null for an unknown or foreign table (RLS and the tenant filter hide it)", async () => {
    h.results.dining_tables = ok(null);
    await expect(getOrderDetail("bistro", TABLE)).resolves.toBeNull();
    expect(h.filters).toContainEqual({ table: "dining_tables", col: "tenant_id", val: T });
  });

  it("returns null for a non-uuid id without querying", async () => {
    await expect(getOrderDetail("bistro", "../x")).resolves.toBeNull();
    expect(h.filters).toHaveLength(0);
  });

  it("returns the table, open order, lines and menu", async () => {
    const CAT = "66666666-6666-4666-8666-666666666666";
    const ITEM = "77777777-7777-4777-8777-777777777777";
    h.results.dining_tables = ok({ id: TABLE, label: "T1", seats: 4, area_id: AREA });
    h.results.orders = ok({
      id: ORDER,
      tenant_id: T,
      table_id: TABLE,
      number: 58,
      status: "open",
      guest_count: 4,
      bill_requested_at: null,
      opened_by: "88888888-8888-4888-8888-888888888888",
      opened_at: ts,
      closed_at: null,
      version: 2,
      split_parts: null,
      split_base_minor: null,
      client_key: null,
      split_seq: 0,
      created_at: ts,
      updated_at: ts,
    });
    h.results.tenant_members = ok({ display_name: "Andrei Popa" });
    h.results.order_lines = ok([
      line("99999999-9999-4999-8999-999999999991", "draft"),
      line("99999999-9999-4999-8999-999999999992", "sent"),
    ]);
    h.results.menu_categories = ok([{ id: CAT, name: "Mains", station: "kitchen" }]);
    h.results.menu_items = ok([
      {
        id: ITEM,
        category_id: CAT,
        name: "Pizza",
        description: null,
        price_minor: 4200,
        currency: "RON",
        available: false,
      },
    ]);

    const d = await getOrderDetail("bistro", TABLE);
    expect(d!.table).toEqual({ id: TABLE, label: "T1", seats: 4, area_id: AREA });
    expect(d!.order!.version).toBe(2);
    expect(d!.order!.number).toBe(58);
    expect(d!.openerName).toBe("Andrei P.");
    // archived items are never offered on the POS (spec 006 AC 11)
    expect(h.filters).toContainEqual({ table: "menu_items", col: "archived_at", val: "is null" });
    expect(h.filters).toContainEqual({ table: "tenant_members", col: "tenant_id", val: T });
    expect(h.filters).toContainEqual({
      table: "tenant_members",
      col: "user_id",
      val: "88888888-8888-4888-8888-888888888888",
    });
    expect(d!.lines.map((l) => l.status)).toEqual(["draft", "sent"]);
    expect(d!.menu).toEqual([
      {
        id: CAT,
        name: "Mains",
        station: "kitchen",
        items: [
          {
            id: ITEM,
            name: "Pizza",
            description: null,
            price_minor: 4200,
            currency: "RON",
            available: false,
          },
        ],
      },
    ]);
    expect(h.filters).toContainEqual({ table: "order_lines", col: "tenant_id", val: T });
  });

  it("returns an empty order and no lines for a free table", async () => {
    h.results.dining_tables = ok({ id: TABLE, label: "T1", seats: 4, area_id: AREA });
    h.results.orders = ok(null);
    h.results.menu_categories = ok([]);
    h.results.menu_items = ok([]);
    const d = await getOrderDetail("bistro", TABLE);
    expect(d).toMatchObject({ order: null, openerName: null, lines: [], menu: [] });
  });

  it("shows a dash when the opener is no longer a member", async () => {
    h.results.dining_tables = ok({ id: TABLE, label: "T1", seats: 4, area_id: AREA });
    h.results.orders = ok({
      id: ORDER,
      tenant_id: T,
      table_id: TABLE,
      number: 7,
      status: "open",
      guest_count: 2,
      bill_requested_at: null,
      opened_by: "88888888-8888-4888-8888-888888888888",
      opened_at: ts,
      closed_at: null,
      version: 1,
      split_parts: null,
      split_base_minor: null,
      client_key: null,
      split_seq: 0,
      created_at: ts,
      updated_at: ts,
    });
    h.results.tenant_members = ok(null);
    h.results.order_lines = ok([]);
    h.results.menu_categories = ok([]);
    h.results.menu_items = ok([]);
    const d = await getOrderDetail("bistro", TABLE);
    expect(d!.openerName).toBe("—");
  });
});
