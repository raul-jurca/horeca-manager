import "server-only";
import {
  idSchema,
  lineStatusSchema,
  orderSchema,
  diningTableSchema,
  timestampSchema,
} from "@repo/shared";
import { z } from "zod";
import { billTotal } from "@/lib/domain/bill";
import {
  deriveOrderState,
  filterCounts,
  itemSummary,
  sortOrdersDefault,
  waitingSince,
} from "@/lib/domain/order-state";
import { shortName } from "@/lib/domain/short-name";
import { requireFeature } from "@/lib/plans/require-feature";
import type { TenantWithFormat } from "@/lib/tenant/get-tenant";
import { POS_READ_ROLES } from "./run-pos-action";
import { createClient } from "@/lib/supabase/server";
import type { OpenOrderRow, OpenOrdersSnapshot } from "./types";

const lineRow = z.object({
  id: idSchema,
  name: z.string(),
  quantity: z.number().int(),
  unit_price_minor: z.number().int(),
  status: lineStatusSchema,
  sent_at: timestampSchema.nullable(),
  created_at: timestampSchema,
});
const orderRow = orderSchema
  .pick({
    id: true,
    number: true,
    table_id: true,
    bill_requested_at: true,
    opened_by: true,
    opened_at: true,
  })
  .extend({ order_lines: z.array(lineRow) });
const tableRow = diningTableSchema.pick({ id: true, label: true });
const memberRow = z.object({ user_id: idSchema, display_name: z.string() });

/**
 * Every open order of the tenant with its state, item summary, waiting-since and total, in the default
 * order (spec 003 amendment 2). Request-time, user's client (RLS applies, the plan's `pos` feature is
 * checked); every member, host included, may read. The state and the figures are derived here with the
 * domain functions, so the client never patches totals from a Realtime payload. Call it behind <Suspense>.
 */
export async function getOpenOrders(slug: string): Promise<OpenOrdersSnapshot> {
  const { tenant } = await requireFeature(slug, "pos", POS_READ_ROLES);
  return loadOpenOrders(tenant);
}

/**
 * The same read for a caller that has already passed the gate (the reload action). It must not gate again: a
 * second plan read can see a plan that changed in between, and its `forbidden()` would replace the whole page
 * with the 403 view instead of returning "Not in your plan" as a value. `tenant` is the one the gate resolved.
 */
export async function loadOpenOrders(
  tenant: Pick<TenantWithFormat, "id" | "format" | "timezone">,
): Promise<OpenOrdersSnapshot> {
  const supabase = await createClient();

  const [orders, tables, members] = await Promise.all([
    supabase
      .from("orders")
      .select(
        "id,number,table_id,bill_requested_at,opened_by,opened_at,order_lines(id,name,quantity,unit_price_minor,status,sent_at,created_at)",
      )
      .eq("tenant_id", tenant.id)
      .eq("status", "open"),
    supabase.from("dining_tables").select("id,label").eq("tenant_id", tenant.id),
    // `orders.opened_by` points at auth.users, so the names are a second query (RLS: same tenant).
    supabase.from("tenant_members").select("user_id,display_name").eq("tenant_id", tenant.id),
  ]);
  for (const r of [orders, tables, members]) {
    if (r.error) throw new Error(`Failed to load the open orders: ${r.error.message}`);
  }

  const labels = new Map(
    tableRow
      .array()
      .parse(tables.data)
      .map((t) => [t.id, t.label] as const),
  );
  const names = new Map(
    memberRow
      .array()
      .parse(members.data)
      .map((m) => [m.user_id, m.display_name] as const),
  );

  const rows: OpenOrderRow[] = orderRow
    .array()
    .parse(orders.data)
    .map((o) => ({
      id: o.id,
      number: o.number,
      tableId: o.table_id,
      tableLabel: labels.get(o.table_id) ?? "?",
      openedAt: o.opened_at,
      openerName: shortName(names.get(o.opened_by) ?? null),
      state: deriveOrderState({ bill_requested_at: o.bill_requested_at, lines: o.order_lines }),
      summary: itemSummary(o.order_lines),
      waitingSince: waitingSince(o.order_lines),
      totalMinor: billTotal(o.order_lines),
    }));

  const sorted = sortOrdersDefault(rows);

  return {
    tenantId: tenant.id,
    format: tenant.format,
    timezone: tenant.timezone,
    serverTime: new Date().toISOString(),
    orders: sorted,
    openCount: sorted.length,
    openTotalMinor: sorted.reduce((sum, r) => sum + r.totalMinor, 0),
    counts: filterCounts(sorted),
  };
}
