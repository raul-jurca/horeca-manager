"use server";

import { updateTag } from "next/cache";
import { setDemoPlanInputSchema } from "@repo/shared";
import { requireMember } from "@/lib/auth/require-member";
import { mapPosError, posError } from "@/lib/pos/errors";
import type { PosActionResult } from "@/lib/pos/types";
import { createClient } from "@/lib/supabase/server";

/**
 * Switch the demo restaurant's plan (spec 013 AC 15-16). Any signed-in member of the tenant,
 * whatever the role; the database refuses a tenant that is not a demo (PL004), a non-member,
 * and a second change within 5 seconds (PL003, "Wait a moment before switching again").
 *
 * Order matters and is the point of this action:
 *   1. `set_demo_plan` commits the new plan, through the user's own client (RLS and the
 *      function's own checks apply; no service role);
 *   2. `updateTag` drops the tenant's cached public data, so public pages read the new plan;
 *   3. `notify_demo_plan` broadcasts on `tenant:<id>:plan`, so clients refresh into fresh data.
 * The tenant id comes from the route slug, never from the client.
 */
export async function setDemoPlan(
  slug: string,
  planCode: string,
): Promise<PosActionResult<{ plan_code: string }>> {
  const input = setDemoPlanInputSchema.safeParse({ slug, plan_code: planCode });
  if (!input.success) return { ok: false, error: posError("invalid_input") };

  const { tenant } = await requireMember(input.data.slug);
  const supabase = await createClient();

  const changed = await supabase.rpc("set_demo_plan", {
    p_tenant_id: tenant.id,
    p_plan_code: input.data.plan_code,
  });
  if (changed.error) return { ok: false, error: mapPosError(changed.error) };

  // The tags of every cached public read of this tenant (get-tenant, get-tenant-profile,
  // get-menu, get-opening-hours, list-tenants).
  for (const tag of [
    `tenant:${tenant.slug}`,
    `tenant:${tenant.id}:menu`,
    `tenant:${tenant.id}:hours`,
    "tenants",
  ]) {
    updateTag(tag);
  }

  const notified = await supabase.rpc("notify_demo_plan", { p_tenant_id: tenant.id });
  // The plan did change, so this is still a success. A failed broadcast (including PL003 when the
  // 10 s window after the change has passed) only means other devices refresh on their next
  // navigation instead of live: logged, not surfaced.
  if (notified.error) console.error("notify_demo_plan failed", notified.error.message);

  return { ok: true, data: { plan_code: input.data.plan_code } };
}
