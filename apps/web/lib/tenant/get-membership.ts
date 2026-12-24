import "server-only";
import { cache } from "react";
import { idSchema, tenantRoleSchema, type TenantRole } from "@repo/shared";
import { createClient } from "@/lib/supabase/server";

export type Membership = {
  user: { id: string; email: string | null };
  role: TenantRole;
  /** The member's display name (amendment 1); the header shows it instead of the email. */
  displayName: string;
};

/**
 * The signed-in user's role in `tenantId`, or null when signed out or not a
 * member. Uses getUser() (validated against Supabase Auth), never getSession().
 * Per-request dedupe only (React `cache`); never cached across users. Reads
 * cookies, so render it behind <Suspense> (Cache Components).
 */
export const getMembership = cache(async (tenantId: string): Promise<Membership | null> => {
  const id = idSchema.parse(tenantId);
  const supabase = await createClient();

  const { data: auth, error: authError } = await supabase.auth.getUser();
  if (authError || !auth.user) return null;

  // RLS lets a member read all rows of their tenant, so filter on the user too.
  const { data, error } = await supabase
    .from("tenant_members")
    .select("role,display_name")
    .eq("tenant_id", id)
    .eq("user_id", auth.user.id)
    .maybeSingle();
  if (error) throw new Error(`Failed to load membership: ${error.message}`);
  if (!data) return null;

  return {
    user: { id: auth.user.id, email: auth.user.email ?? null },
    role: tenantRoleSchema.parse(data.role),
    displayName: data.display_name,
  };
});
