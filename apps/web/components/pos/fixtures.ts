import { DEFAULT_MONEY_FORMAT, type Order, type OrderLine } from "@repo/shared";

const ID = "11111111-1111-4111-8111-111111111111";
const TS = "2026-12-24T10:00:00.000Z";

/** Test fixtures for the POS components. */
export const FORMAT = DEFAULT_MONEY_FORMAT;

export function makeLine(over: Partial<OrderLine> = {}): OrderLine {
  return {
    id: ID,
    tenant_id: ID,
    order_id: ID,
    menu_item_id: ID,
    name: "Ciorbă de burtă",
    unit_price_minor: 2800,
    currency: "RON",
    station: "kitchen",
    quantity: 2,
    note: null,
    status: "draft",
    send_batch: null,
    client_key: ID,
    sent_at: null,
    ready_at: null,
    served_at: null,
    bumped_at: null,
    voided_by: null,
    void_reason: null,
    voided_at: null,
    created_at: TS,
    updated_at: TS,
    ...over,
  };
}

export function makeOrder(over: Partial<Order> = {}): Order {
  return {
    id: ID,
    tenant_id: ID,
    table_id: ID,
    number: 58,
    status: "open",
    guest_count: 4,
    bill_requested_at: null,
    client_key: null,
    opened_by: ID,
    opened_at: TS,
    closed_at: null,
    version: 3,
    split_parts: null,
    split_base_minor: null,
    split_seq: 0,
    created_at: TS,
    updated_at: TS,
    ...over,
  };
}
