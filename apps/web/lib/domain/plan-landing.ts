import type { Feature } from "@repo/shared";

/** A staff screen a member can still use, as a tenant-relative path with its link label. */
export type PlanLanding = { path: string; label: "pos" | "kds" };

/**
 * Where to send a member whose plan lacks the page they asked for: the POS when the plan has
 * it, else the kitchen display, else nothing (the public page is always offered anyway).
 * Convenience only; the guards decide access.
 */
export function planLanding(features: readonly Feature[]): PlanLanding | null {
  if (features.includes("pos")) return { path: "/pos", label: "pos" };
  if (features.includes("kds")) return { path: "/pos/kitchen", label: "kds" };
  return null;
}
