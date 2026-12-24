import "server-only";
import { cache } from "react";
import {
  idSchema,
  memberContextSchema,
  type Feature,
  type PlanCode,
  type TenantRole,
} from "@repo/shared";
import { createClient } from "@/lib/supabase/server";

export type Membership = {
  user: { id: string; email: string | null };
  role: TenantRole;
  /** The member's display name (amendment 1); the header shows it instead of the email. */
  displayName: string;
  /** The tenant's plan and its feature keys, read in the same call as the role (spec 013 AC 11). */
  planCode: PlanCode;
  features: readonly Feature[];
};

/**
 * The signed-in user's role, plan and plan features in `tenantId`, or null when
 * signed out or not a member. One `member_context` RPC, read fresh on every
 * request: never wrap it in a cross-request cache (the plan can change at any
 * moment, spec 013 AC 11). Uses getUser() (validated against Supabase Auth), never getSession().
 * Per-request dedupe only (React `cache`); never cached across users. Reads
 * cookies, so render it behind <Suspense> (Cache Components).
 */
export const getMembership = cache(async (tenantId: string): Promise<Membership | null> => {
  const id = idSchema.parse(tenantId);
  const supabase = await createClient();

  const { data: auth, error: authError } = await supabase.auth.getUser();
  if (authError || !auth.user) return null;

  const { data, error } = await supabase.rpc("member_context", { p_tenant_id: id }).maybeSingle();
  if (error) {
    console.error("member_context failed", error.code);
    throw new Error("Failed to load membership");
  }
  if (!data) return null; // zero rows: not a member of this tenant

  const ctx = memberContextSchema.parse(data);
  return {
    user: { id: auth.user.id, email: auth.user.email ?? null },
    role: ctx.role,
    displayName: ctx.display_name,
    planCode: ctx.plan_code,
    features: ctx.features,
  };
});
