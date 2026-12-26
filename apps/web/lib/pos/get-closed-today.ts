import "server-only";
import {
  currencyCodeSchema,
  diningTableSchema,
  idSchema,
  lineStatusSchema,
  orderSchema,
  paymentMethodSchema,
  timestampSchema,
} from "@repo/shared";
import { z } from "zod";
import { billTotal, isActivePayment, tipsTotal } from "@/lib/domain/bill";
import { dayBounds } from "@/lib/domain/day-bounds";
import { requireFeature } from "@/lib/plans/require-feature";
import type { TenantWithFormat } from "@/lib/tenant/get-tenant";
import { createClient } from "@/lib/supabase/server";
import type { ClosedOrderRow, ClosedTodaySnapshot } from "./types";

const orderRow = orderSchema.pick({ id: true, number: true, table_id: true }).extend({
  closed_at: timestampSchema,
  order_lines: z.array(
    z.object({
      quantity: z.number().int(),
      unit_price_minor: z.number().int(),
      status: lineStatusSchema,
      currency: currencyCodeSchema,
    }),
  ),
  payments: z.array(
    z.object({
      id: idSchema,
      amount_minor: z.number().int(),
      tip_minor: z.number().int(),
      method: paymentMethodSchema,
      created_at: timestampSchema,
      voided_at: timestampSchema.nullable(),
    }),
  ),
});
const tableRow = diningTableSchema.pick({ id: true, label: true });

/**
 * Today's closed orders, in the tenant's timezone (spec 003 AC 26, amendment 2 AC 9), with totals, tips
 * and payment methods. Owners and managers only: the role is checked BEFORE anything is read, so a
 * waiter or host never gets closed data (a 403 through `requireMember`). Request-time, user's client.
 */
export async function getClosedToday(slug: string): Promise<ClosedTodaySnapshot> {
  const { tenant } = await requireFeature(slug, "pos", ["owner", "manager"]);
  return loadClosedToday(tenant);
}

/**
 * The same read for a caller that has already passed the gate (the reload action). It must not gate again: a
 * second plan read can see a plan that changed in between, and its `forbidden()` would replace the whole page
 * with the 403 view instead of returning "Not in your plan" as a value. `tenant` is the one the gate resolved.
 */
export async function loadClosedToday(
  tenant: Pick<TenantWithFormat, "id" | "format" | "timezone">,
): Promise<ClosedTodaySnapshot> {
  const supabase = await createClient();
  const now = new Date();
  const day = dayBounds(now, tenant.timezone);

  const [orders, tables] = await Promise.all([
    supabase
      .from("orders")
      .select(
        "id,number,table_id,closed_at,order_lines(quantity,unit_price_minor,status,currency),payments(id,amount_minor,tip_minor,method,created_at,voided_at)",
      )
      .eq("tenant_id", tenant.id)
      .eq("status", "closed")
      .gte("closed_at", day.from)
      .lt("closed_at", day.to)
      .order("closed_at", { ascending: false }),
    supabase.from("dining_tables").select("id,label").eq("tenant_id", tenant.id),
  ]);
  for (const r of [orders, tables]) {
    if (r.error) throw new Error(`Failed to load today's closed orders: ${r.error.message}`);
  }
  const labels = new Map(
    tableRow
      .array()
      .parse(tables.data)
      .map((t) => [t.id, t.label] as const),
  );

  const rows: ClosedOrderRow[] = orderRow
    .array()
    .parse(orders.data)
    .map((o) => {
      const active = o.payments
        .filter(isActivePayment)
        .toSorted((a, b) => a.created_at.localeCompare(b.created_at));
      return {
        id: o.id,
        number: o.number,
        tableLabel: labels.get(o.table_id) ?? "?",
        closedAt: o.closed_at,
        // An order's lines all carry the currency it was taken in (never mixed).
        currency: o.order_lines[0]?.currency ?? tenant.format.currency,
        totalMinor: billTotal(o.order_lines),
        tipsMinor: tipsTotal(o.payments),
        methods: [...new Set(active.map((p) => p.method))],
      };
    });

  return {
    tenantId: tenant.id,
    format: tenant.format,
    serverTime: now.toISOString(),
    day: { ...day, timezone: tenant.timezone },
    orders: rows,
  };
}
