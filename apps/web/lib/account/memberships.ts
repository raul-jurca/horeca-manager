import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { tenantRoleSchema, type Database, type TenantRole } from "@repo/shared";

export type MyTenant = { slug: string; name: string; is_demo: boolean; role: TenantRole };

/**
 * The restaurants the user belongs to, with whether each is the demo one. Reads the user's own
 * `tenant_members` rows through RLS (never a service client), so the answer is the caller's own.
 * Returns null when the read failed: callers must not treat "unknown" as "not a demo account".
 */
export async function loadMyTenants(
  supabase: SupabaseClient<Database>,
  userId: string,
): Promise<MyTenant[] | null> {
  const { data, error } = await supabase
    .from("tenant_members")
    .select("role, tenants!inner(slug, name, is_demo)")
    .eq("user_id", userId);
  if (error || !data) return null;
  const out: MyTenant[] = [];
  for (const row of data) {
    const t = row.tenants;
    const role = tenantRoleSchema.safeParse(row.role);
    if (!t || !role.success) return null;
    out.push({ slug: t.slug, name: t.name, is_demo: t.is_demo, role: role.data });
  }
  return out;
}

/**
 * Mirrors `private.is_demo_only_account`: at least one membership and every membership is in a demo
 * restaurant. Such accounts are shared by every visitor, so their password and profile are locked.
 */
export function isDemoOnlyAccount(tenants: readonly MyTenant[]): boolean {
  return tenants.length > 0 && tenants.every((t) => t.is_demo);
}
