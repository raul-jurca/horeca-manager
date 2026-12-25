import "server-only";
import { updateTag, revalidateTag } from "next/cache";
import type { PlanCode } from "@repo/shared";
import { mapPosError } from "@/lib/pos/errors";
import type { PosActionResult } from "@/lib/pos/types";
import { createClient } from "@/lib/supabase/server";

/** How the caller drops cached public data: `updateTag` is only legal in a Server Action. */
export type TagInvalidation = "server-action" | "route-handler";

/**
 * The shared body of "switch the demo plan" (spec 013 AC 16), used by the `setDemoPlan` Server
 * Action and the locked page's POST route handler. The caller has already checked the session and
 * membership; the database still refuses a non-member and a tenant that is not a demo.
 *
 *   1. `set_demo_plan` commits the new plan (user's client, RLS applies, no service role);
 *   2. the tenant's cached public data is dropped (`updateTag` in an action, `revalidateTag` with
 *      `{ expire: 0 }` in a route handler, which is its documented equivalent);
 *   3. `notify_demo_plan` broadcasts on `tenant:<id>:plan`.
 */
export async function applyDemoPlan(opts: {
  tenant: { id: string; slug: string };
  planCode: PlanCode;
  invalidation: TagInvalidation;
}): Promise<PosActionResult<{ plan_code: PlanCode }>> {
  const { tenant, planCode, invalidation } = opts;
  const supabase = await createClient();

  const changed = await supabase.rpc("set_demo_plan", {
    p_tenant_id: tenant.id,
    p_plan_code: planCode,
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
    if (invalidation === "server-action") updateTag(tag);
    else revalidateTag(tag, { expire: 0 });
  }

  const notified = await supabase.rpc("notify_demo_plan", { p_tenant_id: tenant.id });
  // The plan did change, so this is still a success. A failed broadcast (including PL003 when the
  // 10 s window after the change has passed) only means other devices refresh on their next
  // navigation instead of live: logged, not surfaced.
  if (notified.error) console.error("notify_demo_plan failed", notified.error.message);

  return { ok: true, data: { plan_code: planCode } };
}
