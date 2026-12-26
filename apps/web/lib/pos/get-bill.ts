import "server-only";
import {
  diningTableSchema,
  idSchema,
  orderLineSchema,
  orderSchema,
  paymentLineSchema,
  paymentSchema,
  type PaymentLine,
} from "@repo/shared";
import { billSummary, equalSplitParts, isBillable } from "@/lib/domain/bill";
import { requireFeature } from "@/lib/plans/require-feature";
import type { TenantWithFormat } from "@/lib/tenant/get-tenant";
import { POS_READ_ROLES } from "./run-pos-action";
import { createClient } from "@/lib/supabase/server";
import type { BillView } from "./types";

const tableRow = diningTableSchema.pick({ id: true, label: true });

/**
 * The bill of a table's open order: the lines on the bill, every payment (voided ones stay visible),
 * what each payment covered, and the figures computed with the domain functions (total, paid, balance,
 * tips, paid units per line, can-close with its reasons, and the equal split's parts).
 *
 * Returns null when `tableId` is not a uuid, unknown or another tenant's, or the table has no open order,
 * so the page can call `notFound()`. Request-time, user's client (RLS applies); any member may read
 * (hosts see it with no actions). Call it behind <Suspense>.
 */
export async function getBill(slug: string, tableId: string): Promise<BillView | null> {
  const { tenant } = await requireFeature(slug, "pos", POS_READ_ROLES);
  return loadBill(tenant, tableId);
}

/**
 * The same read for a caller that has already passed the gate (the reload action). It must not gate again: a
 * second plan read can see a plan that changed in between, and its `forbidden()` would replace the whole page
 * with the 403 view instead of returning "Not in your plan" as a value. `tenant` is the one the gate resolved.
 */
export async function loadBill(
  tenant: Pick<TenantWithFormat, "id" | "format">,
  tableId: string,
): Promise<BillView | null> {
  const id = idSchema.safeParse(tableId);
  if (!id.success) return null;

  const supabase = await createClient();
  const [table, order] = await Promise.all([
    supabase
      .from("dining_tables")
      .select("id,label")
      .eq("tenant_id", tenant.id)
      .eq("id", id.data)
      .maybeSingle(),
    supabase
      .from("orders")
      .select("*")
      .eq("tenant_id", tenant.id)
      .eq("table_id", id.data)
      .eq("status", "open")
      .maybeSingle(),
  ]);
  for (const r of [table, order]) {
    if (r.error) throw new Error(`Failed to load the bill: ${r.error.message}`);
  }
  if (!table.data || !order.data) return null;
  const openOrder = orderSchema.parse(order.data);

  const [lines, payments] = await Promise.all([
    supabase
      .from("order_lines")
      .select("*")
      .eq("tenant_id", tenant.id)
      .eq("order_id", openOrder.id)
      .order("created_at")
      .order("id"),
    supabase
      .from("payments")
      .select("*")
      .eq("tenant_id", tenant.id)
      .eq("order_id", openOrder.id)
      .order("created_at")
      .order("id"),
  ]);
  for (const r of [lines, payments]) {
    if (r.error) throw new Error(`Failed to load the bill: ${r.error.message}`);
  }
  const allLines = orderLineSchema.array().parse(lines.data);
  const allPayments = paymentSchema.array().parse(payments.data);

  // What each payment covered: the payments of this order only, so a second query by their ids.
  let allPaymentLines: PaymentLine[] = [];
  if (allPayments.length > 0) {
    const res = await supabase
      .from("payment_lines")
      .select("*")
      .eq("tenant_id", tenant.id)
      .in(
        "payment_id",
        allPayments.map((p) => p.id),
      );
    if (res.error) throw new Error(`Failed to load the bill: ${res.error.message}`);
    allPaymentLines = paymentLineSchema.array().parse(res.data);
  }

  const summary = billSummary(allLines, allPayments, allPaymentLines);
  return {
    tenantId: tenant.id,
    format: tenant.format,
    serverTime: new Date().toISOString(),
    table: tableRow.parse(table.data),
    order: openOrder,
    lines: allLines.filter(isBillable),
    payments: allPayments,
    paymentLines: allPaymentLines,
    summary,
    splitParts:
      openOrder.split_parts === null
        ? null
        : equalSplitParts(
            { parts: openOrder.split_parts, seq: openOrder.split_seq },
            summary.balanceMinor,
            allPayments,
          ),
  };
}
