import { z } from "zod";
import { Constants } from "./db.types";

/**
 * Subscription plans and feature keys (spec 013). The tiers themselves are data
 * (`plans`, `plan_features` in supabase/migrations/20261226000000_plans_and_demo_tenant.sql);
 * `plans.test.ts` reads the migration to prove these lists match it.
 */

/** Plan codes in tier order, cheapest first (`plans.sort_order`). */
export const PLAN_CODES = ["menu", "service", "full"] as const;
export const planCodeSchema = z.enum(PLAN_CODES);
export type PlanCode = z.infer<typeof planCodeSchema>;

/** Display names (`plans.name`). */
export const PLAN_NAMES = {
  menu: "Menu",
  service: "Service",
  full: "Full",
} as const satisfies Record<PlanCode, string>;

/** The feature keys, listed once. Same list as the `plan_features_feature_check` constraint. */
export const FEATURES = [
  "public_page",
  "menu_admin",
  "pos",
  "kds",
  "tables_admin",
  "stats_basic",
  "pos_extras",
  "reservations",
  "queue",
  "guest_requests",
  "stats_full",
  "floor_extras",
] as const;
export const featureSchema = z.enum(FEATURES);
export type Feature = z.infer<typeof featureSchema>;

/** The lowest plan that includes each feature (spec AC 8). Each higher plan includes everything below it. */
export const LOWEST_PLAN_FOR_FEATURE = {
  public_page: "menu",
  menu_admin: "menu",
  pos: "service",
  kds: "service",
  tables_admin: "service",
  stats_basic: "service",
  pos_extras: "service",
  reservations: "full",
  queue: "full",
  guest_requests: "full",
  stats_full: "full",
  floor_extras: "full",
} as const satisfies Record<Feature, PlanCode>;

export function lowestPlanFor(feature: Feature): PlanCode {
  return LOWEST_PLAN_FOR_FEATURE[feature];
}

/** Limits per plan; null = unlimited (`plan_features.max_staff`, `max_areas`). */
export const PLAN_LIMITS = {
  menu: { max_staff: 3, max_areas: 1 },
  service: { max_staff: 15, max_areas: 3 },
  full: { max_staff: null, max_areas: null },
} as const satisfies Record<PlanCode, { max_staff: number | null; max_areas: number | null }>;

/** True when `plan` includes `feature`, by the tier table above (the database is the authority). */
export function planIncludes(plan: PlanCode, feature: Feature): boolean {
  return PLAN_CODES.indexOf(plan) >= PLAN_CODES.indexOf(LOWEST_PLAN_FOR_FEATURE[feature]);
}

/**
 * Errors raised by the plan functions and guards: `message` is the code, `code` the SQLSTATE
 * (PostgREST returns both). `feature_not_in_plan` carries the feature key in `detail`.
 * Must match `private.plan_raise`; `forbidden` and `invalid_input` are shared with POS_ERROR_CODES.
 */
export const PLAN_ERROR_CODES = {
  feature_not_in_plan: "PL001",
  limit_reached: "PL002",
  demo_plan_rate_limited: "PL003",
  not_demo_tenant: "PL004",
} as const;
export type PlanErrorCode = keyof typeof PLAN_ERROR_CODES;

/** What `public.member_context(tenant_id)` returns for a member (zero rows for anyone else). */
export const memberContextSchema = z.object({
  // the database enum itself, so a new role (kitchen, 006k) can never make the proxy answer 503
  role: z.enum(Constants.public.Enums.tenant_role),
  display_name: z.string(),
  plan_code: planCodeSchema,
  features: z.array(featureSchema),
});
export type MemberContext = z.infer<typeof memberContextSchema>;
