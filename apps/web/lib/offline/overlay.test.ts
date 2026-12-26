import { describe, expect, it } from "vitest";
import { applyQueue, isQueuedId, withOpening } from "./overlay";
import { orderRefOf } from "./queue";
import type { QueueItem } from "./types";
import type { Order, OrderLine } from "@repo/shared";
import { FORMAT, makeLine, makeOrder } from "@/components/pos/fixtures";
import type { PosOrderDetail, PosSnapshot } from "@/lib/pos/types";

const menu = [
  {
    id: "c1",
    name: "Soups",
    station: "kitchen" as const,
    items: [
      {
        id: "i1",
        name: "Soup",
        description: null,
        price_minor: 2000,
        currency: "RON",
        available: true,
      },
    ],
  },
];
const detail = (over: { order: Order | null; lines: OrderLine[] }): PosOrderDetail => ({
  tenantId: "t",
  format: FORMAT,
  serverTime: "2027-01-14T10:00:00.000Z",
  table: { id: "tb", label: "5", seats: 4, area_id: "a" },
  openerName: null,
  menu,
  ...over,
});
const order = () => makeOrder();
const line = makeLine;

const base = {
  tenantId: "t",
  userId: "u",
  seq: 1,
  createdAt: Date.UTC(2027, 0, 14, 12),
  attempts: 0,
  state: "pending" as const,
  tableLabel: "5",
};

describe("applyQueue (spec 007 AC 33)", () => {
  it("returns the detail untouched when nothing is queued for this table", () => {
    const d = detail({ order: null, lines: [] });
    const v = applyQueue(d, [
      {
        ...base,
        key: "k",
        action: "sendOrder",
        input: {},
        tableId: "other-table",
        orderRef: "id:x",
      },
    ]);
    expect(v.detail).toBe(d);
    expect(v.opening).toBe(false);
    expect(v.sendQueued).toBe(false);
    expect(v.pendingLineIds.size).toBe(0);
  });

  it("draws an order opened offline, with its queued lines marked not sent", () => {
    const d = detail({ order: null, lines: [] });
    const menuItem = d.menu[0]!.items[0]!;
    const items: QueueItem[] = [
      {
        ...base,
        key: "open",
        action: "openOrder",
        input: { table_id: d.table.id, guest_count: 3 },
        tableId: d.table.id,
        orderRef: orderRefOf.key("open"),
      },
      {
        ...base,
        seq: 2,
        key: "add",
        action: "addLine",
        input: { order_key: "open", menu_item_id: menuItem.id, quantity: 2, note: "no onion" },
        tableId: d.table.id,
        orderRef: orderRefOf.key("open"),
      },
    ];
    const v = applyQueue(d, items);
    expect(v.opening).toBe(true);
    expect(v.orderRef).toBe("key:open");
    expect(v.detail.order).toMatchObject({ status: "open", guest_count: 3 });
    expect(v.detail.lines).toHaveLength(1);
    expect(v.detail.lines[0]).toMatchObject({
      id: "queued:add",
      name: menuItem.name,
      unit_price_minor: menuItem.price_minor,
      quantity: 2,
      note: "no onion",
      status: "draft",
    });
    expect(isQueuedId(v.detail.lines[0]!.id)).toBe(true);
    expect([...v.pendingLineIds]).toEqual(["queued:add"]);
  });

  it("applies queued edits and removes on an order the server has, and flags a queued send", () => {
    const o = order();
    const a = line({ id: "l1", order_id: o.id, quantity: 1 });
    const b = line({ id: "l2", order_id: o.id });
    const d = detail({ order: o, lines: [a, b] });
    const ref = orderRefOf.id(o.id);
    const items: QueueItem[] = [
      {
        ...base,
        key: "e",
        action: "editLine",
        input: { line_id: "l1", quantity: 4, note: null },
        tableId: d.table.id,
        orderRef: ref,
      },
      {
        ...base,
        seq: 2,
        key: "r",
        action: "removeLine",
        input: { line_id: "l2" },
        tableId: d.table.id,
        orderRef: ref,
      },
      {
        ...base,
        seq: 3,
        key: "s",
        action: "sendOrder",
        input: { order_id: o.id },
        tableId: d.table.id,
        orderRef: ref,
      },
    ];
    const v = applyQueue(d, items);
    expect(v.detail.lines.map((l) => [l.id, l.quantity])).toEqual([["l1", 4]]);
    expect([...v.pendingLineIds]).toEqual(["l1"]);
    expect(v.sendQueued).toBe(true);
    expect(v.opening).toBe(false);
    // the server's own detail is not changed
    expect(d.lines).toHaveLength(2);
  });

  it("ignores items of another order of the table", () => {
    const o = order();
    const d = detail({ order: o, lines: [] });
    const v = applyQueue(d, [
      {
        ...base,
        key: "x",
        action: "addLine",
        input: { menu_item_id: "m", quantity: 1 },
        tableId: d.table.id,
        orderRef: "id:an-older-order",
      },
    ]);
    expect(v.detail.lines).toEqual([]);
  });
});

describe("withOpening (spec 007 AC 33)", () => {
  const snap = (orderOnTable2: boolean): PosSnapshot => ({
    tenantId: "t",
    serverTime: "2027-01-14T10:00:00.000Z",
    areas: [
      {
        id: "a",
        name: "Hall",
        grid_width: 10,
        grid_height: 10,
        elements: [],
        tables: [1, 2].map((n) => ({
          id: `tb${n}`,
          label: String(n),
          seats: 4,
          shape: "square" as const,
          width: 2,
          height: 2,
          pos_x: n,
          pos_y: 1,
          order:
            n === 2 && orderOnTable2
              ? {
                  id: "o",
                  status: "open" as const,
                  guest_count: 2,
                  bill_requested_at: null,
                  opened_at: "2027-01-14T09:00:00.000Z",
                  version: 2,
                  lineCounts: { draft: 0, sent: 0, preparing: 0, ready: 0, served: 0, voided: 0 },
                }
              : null,
        })),
      },
    ],
  });
  const openItem = (tableId: string): QueueItem => ({
    ...base,
    key: `open-${tableId}`,
    action: "openOrder",
    input: { table_id: tableId, guest_count: 3 },
    tableId,
    orderRef: orderRefOf.key(`open-${tableId}`),
  });

  it("marks a free table with a queued open item as opening, seated and with its guest count", () => {
    const out = withOpening(snap(false), [openItem("tb1")]);
    const [t1, t2] = out.areas[0]!.tables;
    expect(t1).toMatchObject({ opening: true, order: { status: "open", guest_count: 3 } });
    expect(t2!.order).toBeNull();
    expect(t2!.opening).toBeUndefined();
  });

  it("leaves a table that already has an order, and an unchanged snapshot, as they are", () => {
    const withOrder = snap(true);
    expect(withOpening(withOrder, [openItem("tb2")])).toBe(withOrder);
    const none = snap(false);
    expect(withOpening(none, [])).toBe(none);
    expect(withOpening(none, [{ ...openItem("tb1"), action: "addLine" }])).toBe(none);
  });
});
