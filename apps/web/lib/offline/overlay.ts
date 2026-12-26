import type { Order, OrderLine } from "@repo/shared";
import type { PosOrderDetail, PosSnapshot } from "@/lib/pos/types";
import { orderRefOf } from "./queue";
import type { QueueItem } from "./types";

/**
 * The order screen's view of the queue (spec 007 AC 33): the server's detail with this table's queued changes laid over
 * it. Pure, so the screen shows what the waiter did while it has not reached the server, and the real data replaces it
 * as the replay goes. Nothing here is sent anywhere.
 */

export const QUEUED_PREFIX = "queued:";
export const isQueuedId = (id: string): boolean => id.startsWith(QUEUED_PREFIX);
/** The client key behind a queued id. */
export const queuedKey = (id: string): string => id.slice(QUEUED_PREFIX.length);

export type QueueView = {
  detail: PosOrderDetail;
  /** Lines (and so the order panel) with something not on the server yet: queued adds and edited lines. */
  pendingLineIds: ReadonlySet<string>;
  /** A "send" is queued: the drafts are not at the kitchen yet. */
  sendQueued: boolean;
  /** The order exists only as a queued open item. */
  opening: boolean;
  /** The ref that new queued items of this order carry (`id:…`, or `key:…` while it is only an open item). */
  orderRef: string | null;
};

const num = (v: unknown, fallback: number): number => (typeof v === "number" ? v : fallback);
const str = (v: unknown): string | null => (typeof v === "string" ? v : null);

/** A stand-in for the order an open item will create. Never sent: it only gives the screen an open order to draw. */
function syntheticOrder(open: QueueItem, detail: PosOrderDetail): Order {
  const stamp = new Date(open.createdAt).toISOString();
  return {
    id: QUEUED_PREFIX + open.key,
    tenant_id: detail.tenantId,
    table_id: open.tableId,
    number: 0,
    status: "open",
    guest_count: num(open.input.guest_count, detail.table.seats),
    bill_requested_at: null,
    opened_by: open.userId,
    opened_at: stamp,
    closed_at: null,
    version: 1,
    split_parts: null,
    split_base_minor: null,
    split_seq: 0,
    client_key: open.key,
    created_at: stamp,
    updated_at: stamp,
  };
}

function syntheticLine(item: QueueItem, order: Order, detail: PosOrderDetail): OrderLine {
  const menuItemId = str(item.input.menu_item_id);
  let name = "Item";
  let price = 0;
  let currency = "EUR";
  let station: OrderLine["station"] = "kitchen";
  for (const category of detail.menu) {
    const found = category.items.find((i) => i.id === menuItemId);
    if (found) {
      name = found.name;
      price = found.price_minor;
      currency = found.currency;
      station = category.station;
    }
  }
  const stamp = new Date(item.createdAt).toISOString();
  const note = str(item.input.note);
  return {
    id: QUEUED_PREFIX + item.key,
    tenant_id: detail.tenantId,
    order_id: order.id,
    menu_item_id: menuItemId,
    name,
    unit_price_minor: price,
    currency,
    station,
    quantity: num(item.input.quantity, 1),
    note: note === null || note.trim() === "" ? null : note,
    status: "draft",
    send_batch: null,
    client_key: item.key,
    sent_at: null,
    ready_at: null,
    served_at: null,
    bumped_at: null,
    voided_by: null,
    void_reason: null,
    voided_at: null,
    created_at: stamp,
    updated_at: stamp,
  };
}

export function applyQueue(detail: PosOrderDetail, all: readonly QueueItem[]): QueueView {
  const items = all.filter((i) => i.tableId === detail.table.id);
  const open = items.find((i) => i.action === "openOrder");
  const pending = new Set<string>();
  if (items.length === 0) {
    return {
      detail,
      pendingLineIds: pending,
      sendQueued: false,
      opening: false,
      orderRef: detail.order ? orderRefOf.id(detail.order.id) : null,
    };
  }

  const opening = detail.order === null && open !== undefined;
  const order = detail.order ?? (open ? syntheticOrder(open, detail) : null);
  if (!order) {
    // only changes for an order that is not here (it was closed meanwhile): they are in "Needs attention" when sent
    return { detail, pendingLineIds: pending, sendQueued: false, opening: false, orderRef: null };
  }
  const orderRef = opening && open ? orderRefOf.key(open.key) : orderRefOf.id(order.id);

  let lines = [...detail.lines];
  let sendQueued = false;
  for (const item of items) {
    if (item.orderRef !== orderRef) continue;
    if (item.action === "addLine") {
      const line = syntheticLine(item, order, detail);
      lines.push(line);
      pending.add(line.id);
    } else if (item.action === "editLine") {
      const lineId = str(item.input.line_id);
      lines = lines.map((l) => {
        if (l.id !== lineId) return l;
        pending.add(l.id);
        const note = str(item.input.note);
        return {
          ...l,
          quantity: num(item.input.quantity, l.quantity),
          note: note === null || note.trim() === "" ? null : note,
        };
      });
    } else if (item.action === "removeLine") {
      const lineId = str(item.input.line_id);
      lines = lines.filter((l) => l.id !== lineId);
    } else if (item.action === "sendOrder") {
      sendQueued = true;
    }
  }
  return {
    detail: { ...detail, order, lines },
    pendingLineIds: pending,
    sendQueued,
    opening,
    orderRef,
  };
}

/**
 * The map's view of the queue: a free table with a queued open item is drawn as seated and marked `opening`, so the
 * map says "Opening…" until the replay creates the order (spec 007 AC 33). Returns the same object when nothing applies.
 */
export function withOpening(snapshot: PosSnapshot, items: readonly QueueItem[]): PosSnapshot {
  const opens = new Map<string, QueueItem>();
  for (const item of items) {
    if (item.action === "openOrder" && !opens.has(item.tableId)) opens.set(item.tableId, item);
  }
  if (opens.size === 0) return snapshot;
  let changed = false;
  const areas = snapshot.areas.map((area) => ({
    ...area,
    tables: area.tables.map((table) => {
      const open = opens.get(table.id);
      if (!open || table.order) return table;
      changed = true;
      return {
        ...table,
        opening: true,
        order: {
          id: QUEUED_PREFIX + open.key,
          status: "open" as const,
          guest_count: num(open.input.guest_count, table.seats),
          bill_requested_at: null,
          opened_at: new Date(open.createdAt).toISOString(),
          version: 1,
          lineCounts: { draft: 0, sent: 0, preparing: 0, ready: 0, served: 0, voided: 0 },
        },
      };
    }),
  }));
  return changed ? { ...snapshot, areas } : snapshot;
}
