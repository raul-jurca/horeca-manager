"use server";

import { setDemoPlanInputSchema } from "@repo/shared";
import { requireMember } from "@/lib/auth/require-member";
import { applyDemoPlan } from "@/lib/demo/apply-demo-plan";
import { posError } from "@/lib/pos/errors";
import type { PosActionResult } from "@/lib/pos/types";

/**
 * Switch the demo restaurant's plan (spec 013 AC 15-16). Any signed-in member of the tenant,
 * whatever the role; the database refuses a tenant that is not a demo (PL004), a non-member,
 * and a second change within 5 seconds (PL003, "Wait a moment before switching again").
 *
 * Order matters (see `applyDemoPlan`, shared with the locked page's POST route): `set_demo_plan`,
 * then `updateTag` on the tenant's public tags, then `notify_demo_plan`, so clients never refresh
 * into stale data. The tenant id comes from the route slug, never from the client.
 */
export async function setDemoPlan(
  slug: string,
  planCode: string,
): Promise<PosActionResult<{ plan_code: string }>> {
  const input = setDemoPlanInputSchema.safeParse({ slug, plan_code: planCode });
  if (!input.success) return { ok: false, error: posError("invalid_input") };

  const { tenant } = await requireMember(input.data.slug);
  return applyDemoPlan({
    tenant,
    planCode: input.data.plan_code,
    invalidation: "server-action",
  });
}
