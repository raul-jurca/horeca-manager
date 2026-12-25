import { createClient } from "@supabase/supabase-js";
import { localSupabaseUrl } from "./pos-support";

export const FORMAT_TENANT_ID = "10000000-0000-0000-0000-000000000093";
export const FORMAT_SLUG = "e2e-format";
export const FORMAT_ITEMS = [
  "e0000000-0000-0000-0093-000000000001",
  "e0000000-0000-0000-0093-000000000002",
];
export const ADMIN_EMAIL = "admin@platform.test";
export const OWNER_EMAIL = "owner@e2e-format.test";

/**
 * Puts e2e-format back to its seeded money format (RON, "lei", suffix, space, "," and ".") and its items
 * back to RON. Service role, local only (localSupabaseUrl refuses anything else). set_tenant_currency is
 * not used here: it resets the symbol to the ISO code, so going back through the UI leaves "RON".
 */
function serviceDb() {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) throw new Error("SUPABASE_SERVICE_ROLE_KEY is not set (see the CI env export)");
  return createClient(localSupabaseUrl(), key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/** Currency of the tenant and of its items, read with the service role (assertions only). */
export async function formatCurrencies(): Promise<{ tenant: string; items: string[] }> {
  const db = serviceDb();
  const t = await db.from("tenants").select("currency").eq("id", FORMAT_TENANT_ID).single();
  const i = await db.from("menu_items").select("currency").in("id", FORMAT_ITEMS);
  if (t.error || i.error) throw new Error(`read e2e-format: ${(t.error ?? i.error)!.message}`);
  return { tenant: t.data.currency as string, items: i.data.map((r) => r.currency as string) };
}

export async function resetFormatTenant(): Promise<void> {
  const db = serviceDb();
  const tenant = await db
    .from("tenants")
    .update({
      currency: "RON",
      currency_symbol: "lei",
      symbol_position: "suffix",
      symbol_space: true,
      decimal_separator: ",",
      thousands_separator: ".",
    })
    .eq("id", FORMAT_TENANT_ID);
  if (tenant.error) throw new Error(`reset e2e-format tenant: ${tenant.error.message}`);
  // The closed-orders list shows today's orders only (tenant-local day): re-stamp the seeded one to now.
  const order = await db
    .from("orders")
    .update({
      opened_at: new Date(Date.now() - 60_000).toISOString(),
      closed_at: new Date().toISOString(),
    })
    .eq("id", "b0000000-0000-0000-0093-000000000001");
  if (order.error) throw new Error(`reset e2e-format order: ${order.error.message}`);
  const items = await db.from("menu_items").update({ currency: "RON" }).in("id", FORMAT_ITEMS);
  if (items.error) throw new Error(`reset e2e-format items: ${items.error.message}`);
}
