import { DEFAULT_MONEY_FORMAT, type ActivityRow, type TenantMoneyFormat } from "@repo/shared";

/** A row of the feed for tests. */
export const ROW_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
export function makeActivityRow(over: Partial<ActivityRow> = {}): ActivityRow {
  return {
    source: "activity",
    id: "0000000000000000042",
    occurred_at: "2026-12-24T19:32:00.000Z",
    actor_kind: "member",
    actor_user_id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
    actor_name: "Ana Pop",
    actor_role: "waiter",
    actor_active: true,
    action: "order_opened",
    entity: "order",
    order_id: ROW_ID,
    order_number: 58,
    table_id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
    table_label: "T4",
    summary: {},
    ...over,
  };
}

export const RON: TenantMoneyFormat = DEFAULT_MONEY_FORMAT;
