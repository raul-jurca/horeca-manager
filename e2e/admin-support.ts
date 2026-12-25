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
export async function resetFormatTenant(): Promise<void> {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) throw new Error("SUPABASE_SERVICE_ROLE_KEY is not set (see the CI env export)");
  const db = createClient(localSupabaseUrl(), key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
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
  const items = await db.from("menu_items").update({ currency: "RON" }).in("id", FORMAT_ITEMS);
  if (items.error) throw new Error(`reset e2e-format items: ${items.error.message}`);
}
