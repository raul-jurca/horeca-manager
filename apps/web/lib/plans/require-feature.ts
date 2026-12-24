import "server-only";
import { forbidden } from "next/navigation";
import { lowestPlanFor, type Feature, type PlanCode, type TenantRole } from "@repo/shared";
import { requireMember, type RequiredMember } from "@/lib/auth/require-member";

export type FeatureGate = RequiredMember;

/**
 * A feature, or a list of which ANY ONE is enough (an area whose layout serves several features).
 * Not the same as `featuresForPath`, whose result must ALL be present.
 */
export type FeatureNeed = Feature | readonly Feature[];

/** The features of `need` that the member's plan lacks, or `[]` when the plan covers it. */
export function missingFeatures(
  features: readonly Feature[],
  need: FeatureNeed,
): readonly Feature[] {
  const wanted = typeof need === "string" ? [need] : need;
  return wanted.some((f) => features.includes(f)) ? [] : wanted;
}

/**
 * Gate a staff layout, page or route handler on a plan feature, next to the role check.
 *
 * The plan is read fresh on every request: `requireMember` reads role, plan and features in ONE
 * `member_context` RPC (React-cached per request only), never from the proxy's tenant cache or
 * any `"use cache"` loader (spec 013 AC 11). Auth failures behave as in `requireMember`
 * (404 / redirect / 403). A locked feature is a 403 through `forbidden()`; the proxy already
 * answers with the "Not in your plan" page, this is the server-side authority behind it.
 */
export async function requireFeature(
  slug: string,
  need: FeatureNeed,
  roles?: readonly TenantRole[],
  opts: { next?: string } = {},
): Promise<FeatureGate> {
  const gate = await requireMember(slug, roles, opts);
  if (missingFeatures(gate.features, need).length > 0) forbidden();
  return gate;
}

export type FeatureDenied = {
  feature: Feature;
  /** Lowest plan that includes `feature`. */
  plan: PlanCode;
};

/**
 * Same checks as `requireFeature`, for Server Actions: a locked feature comes back as a value
 * (so an action already in flight when the plan changes can show "Not in your plan (Service)")
 * instead of a 403 boundary. Auth failures still throw, as in `requireMember`.
 */
export async function requireFeatureResult(
  slug: string,
  need: FeatureNeed,
  roles?: readonly TenantRole[],
  opts: { next?: string } = {},
): Promise<{ ok: true; gate: FeatureGate } | { ok: false; denied: FeatureDenied }> {
  const gate = await requireMember(slug, roles, opts);
  const missing = missingFeatures(gate.features, need);
  const first = missing[0];
  if (first === undefined) return { ok: true, gate };
  return { ok: false, denied: { feature: first, plan: lowestPlanFor(first) } };
}
