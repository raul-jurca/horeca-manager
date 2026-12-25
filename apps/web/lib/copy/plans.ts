import { PLAN_NAMES, type Feature, type PlanCode } from "@repo/shared";

/** English UI strings for plans and locked features (spec 013). One place, so P3 can restyle without hunting. */
export const PLAN_COPY = {
  lockedTitle: "Not in your plan",
  lockedBack: "Back to the restaurant page",
  lockedOpenPos: "Open the POS",
  lockedOpenKds: "Open the kitchen display",
  lockedPlanLabel: "Lowest plan that includes it",
  notDemoTenant: "Plans can only be switched on the demo restaurant.",
  rateLimited: "Wait a moment before switching again",
  /** The demo plan dropdown (spec 013 AC 15-16). */
  switchLabel: "Demo plan",
  switchPending: "Switching plan…",
  switchDone: (plan: PlanCode) => `Plan switched to ${PLAN_NAMES[plan]}`,
  switchFailed: "Could not switch the plan. Try again.",
  /** Prefix of an error line, so it is not shown by colour alone. */
  switchErrorPrefix: "Error:",
  /** Short form used inside a failed action: "Not in your plan (Service)". */
  actionLocked: (plan: PlanCode) => `Not in your plan (${PLAN_NAMES[plan]})`,
  /** The "Switch the demo plan" form on the locked page (demo tenant, signed-in members only). */
  lockedSwitchHeading: "Switch the demo plan",
  lockedSwitchHint: "This is the demo restaurant, so any signed-in member may change its plan.",
  lockedSwitchCurrent: (plan: PlanCode) => `Current plan: ${PLAN_NAMES[plan]}`,
  lockedSwitchButton: (plan: PlanCode) => `Switch to ${PLAN_NAMES[plan]}`,
  /** Body of the locked page. */
  lockedBody: (feature: string, plan: PlanCode) =>
    `${feature} is included in the ${PLAN_NAMES[plan]} plan and above. Your restaurant is on a lower plan.`,
  /** Document title of the locked page. */
  lockedDocTitle: (feature: string) => `Not in your plan: ${feature}`,
} as const;

/** Display names of the feature keys, for the locked page. */
export const FEATURE_LABELS = {
  public_page: "The public page",
  menu_admin: "Menu administration",
  pos: "The POS",
  kds: "The kitchen and bar display",
  tables_admin: "The table map editor",
  stats_basic: "Today's numbers",
  pos_extras: "Moving orders and staff search",
  reservations: "Reservations",
  queue: "The queue",
  guest_requests: "Guest requests",
  stats_full: "Week and month stats",
  floor_extras: "Joined tables, stations and the 3D map",
} as const satisfies Record<Feature, string>;
