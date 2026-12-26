import {
  DEFAULT_MONEY_FORMAT,
  type InboxReadyOrder,
  type InboxRequest,
  type RequestsInbox,
} from "@repo/shared";
import type { RequestsSnapshot } from "@/lib/requests/types";

export const TENANT_ID = "11111111-1111-4111-8111-111111111111";
export const ME = "00000000-0000-4000-8000-00000000000a";
export const WANDA = "00000000-0000-4000-8000-00000000000b";
export const WALT = "00000000-0000-4000-8000-00000000000c";
export const tableId = (n: number) =>
  `00000000-0000-4000-8000-0000000002${String(n).padStart(2, "0")}`;
export const rid = (n: number) => `00000000-0000-4000-8000-0000000003${String(n).padStart(2, "0")}`;
export const oid = (n: number) => `00000000-0000-4000-8000-0000000004${String(n).padStart(2, "0")}`;

/** 12:00 UTC on 2026-12-26, plus `min` minutes. */
export const at = (min: number) => new Date(Date.UTC(2026, 11, 26, 12, min)).toISOString();

export function request(over: Partial<InboxRequest> & { id: string }): InboxRequest {
  return {
    table_id: tableId(1),
    table_label: "1",
    kind: "call",
    extras: [],
    payment: null,
    separate: null,
    status: "open",
    created_at: at(0),
    taken_at: null,
    expires_at: at(30),
    taken_by: null,
    taken_by_name: null,
    assigned_to: null,
    order_id: null,
    order_number: null,
    order_total_minor: null,
    currency: null,
    opened_by: null,
    version: 1,
    ...over,
  };
}

export function readyOrder(over: Partial<InboxReadyOrder> & { order_id: string }): InboxReadyOrder {
  return {
    order_number: 48,
    table_id: tableId(2),
    table_label: "2",
    ready_since: at(4),
    opened_by: null,
    summary: {
      lines: [
        { name: "Burger", quantity: 2 },
        { name: "Fries", quantity: 1 },
      ],
      more: 1,
    },
    ...over,
  };
}

export function inbox(over: Partial<RequestsInbox> = {}): RequestsInbox {
  return {
    now: at(5),
    requests: [],
    ready_orders: [],
    resolved_today: { requests: 0, orders: 0 },
    recent: [],
    colleagues: [
      { user_id: ME, display_name: "Mara", role: "owner" },
      { user_id: WANDA, display_name: "Wanda", role: "waiter" },
      { user_id: WALT, display_name: "Walt", role: "manager" },
    ],
    ...over,
  };
}

export function snapshot(over: Partial<RequestsInbox> = {}): RequestsSnapshot {
  return {
    tenantId: TENANT_ID,
    userId: ME,
    role: "waiter",
    timezone: "Europe/Bucharest",
    format: DEFAULT_MONEY_FORMAT,
    inbox: inbox(over),
  };
}
