import "server-only";
import {
  diningTableSchema,
  idSchema,
  menuCategorySchema,
  menuItemSchema,
  orderLineSchema,
  orderSchema,
} from "@repo/shared";
import { z } from "zod";
import { shortName } from "@/lib/domain/short-name";
import { requireFeature } from "@/lib/plans/require-feature";
import type { TenantWithFormat } from "@/lib/tenant/get-tenant";
import { POS_READ_ROLES } from "./run-pos-action";
import { createClient } from "@/lib/supabase/server";
import type { PosMenuCategory, PosOrderDetail } from "./types";

const tableRow = diningTableSchema.pick({ id: true, label: true, seats: true, area_id: true });
const memberRow = z.object({ display_name: z.string() });
const categoryRow = menuCategorySchema.pick({ id: true, name: true, station: true });
const itemRow = menuItemSchema.pick({
  id: true,
  category_id: true,
  name: true,
  description: true,
  price_minor: true,
  currency: true,
  available: true,
});

/**
 * One table with its open order, the order's lines (voided ones included) and the menu with
 * availability and station, for the order screen. Returns null when `tableId` is not a uuid,
 * unknown, or belongs to another tenant, so the page can call `notFound()`.
 *
 * Request-time with the user's client; the menu is read here (not through the cached `getMenu`)
 * so a sold-out switch shows at once. Any member may read. Call it behind <Suspense>.
 */
export async function getOrderDetail(
  slug: string,
  tableId: string,
): Promise<PosOrderDetail | null> {
  const { tenant } = await requireFeature(slug, "pos", POS_READ_ROLES);
  return loadOrderDetail(tenant, tableId);
}

/**
 * The same read for a caller that has already passed the gate (the reload action). It must not gate again: a
 * second plan read can see a plan that changed in between, and its `forbidden()` would replace the whole page
 * with the 403 view instead of returning "Not in your plan" as a value. `tenant` is the one the gate resolved.
 */
export async function loadOrderDetail(
  tenant: Pick<TenantWithFormat, "id" | "format">,
  tableId: string,
): Promise<PosOrderDetail | null> {
  const id = idSchema.safeParse(tableId);
  if (!id.success) return null;

  const supabase = await createClient();
  const table = await supabase
    .from("dining_tables")
    .select("id,label,seats,area_id")
    .eq("tenant_id", tenant.id)
    .eq("id", id.data)
    .maybeSingle();
  if (table.error) throw new Error(`Failed to load the table: ${table.error.message}`);
  if (!table.data) return null;

  const [order, categories, items] = await Promise.all([
    supabase
      .from("orders")
      .select("*")
      .eq("tenant_id", tenant.id)
      .eq("table_id", id.data)
      .eq("status", "open")
      .maybeSingle(),
    supabase
      .from("menu_categories")
      .select("id,name,station")
      .eq("tenant_id", tenant.id)
      .order("sort_order")
      .order("name"),
    supabase
      .from("menu_items")
      .select("id,category_id,name,description,price_minor,currency,available")
      .eq("tenant_id", tenant.id)
      .is("archived_at", null) // never offered on the POS (spec 006 AC 11); lines already on the order keep their snapshot
      .order("sort_order")
      .order("name"),
  ]);
  for (const r of [order, categories, items]) {
    if (r.error) throw new Error(`Failed to load the order: ${r.error.message}`);
  }

  const openOrder = order.data ? orderSchema.parse(order.data) : null;
  let lines: PosOrderDetail["lines"] = [];
  if (openOrder) {
    const res = await supabase
      .from("order_lines")
      .select("*")
      .eq("tenant_id", tenant.id)
      .eq("order_id", openOrder.id)
      .order("created_at")
      .order("id");
    if (res.error) throw new Error(`Failed to load the order lines: ${res.error.message}`);
    lines = orderLineSchema.array().parse(res.data);
  }

  // `orders.opened_by` points at auth.users, so the name is a second query (RLS: same tenant).
  let openerName: string | null = null;
  if (openOrder) {
    const res = await supabase
      .from("tenant_members")
      .select("display_name")
      .eq("tenant_id", tenant.id)
      .eq("user_id", openOrder.opened_by)
      .maybeSingle();
    if (res.error) throw new Error(`Failed to load the order opener: ${res.error.message}`);
    openerName = shortName(res.data ? memberRow.parse(res.data).display_name : null);
  }

  const parsedItems = itemRow.array().parse(items.data);
  const menu: PosMenuCategory[] = categoryRow
    .array()
    .parse(categories.data)
    .map((c) => ({
      ...c,
      items: parsedItems
        .filter((i) => i.category_id === c.id)
        .map((i) => ({
          id: i.id,
          name: i.name,
          description: i.description,
          price_minor: i.price_minor,
          currency: i.currency,
          available: i.available,
        })),
    }));

  return {
    tenantId: tenant.id,
    format: tenant.format,
    serverTime: new Date().toISOString(),
    table: tableRow.parse(table.data),
    order: openOrder,
    openerName,
    lines,
    menu,
  };
}
