import { z } from "zod";
import { featureSchema, planCodeSchema } from "../plans";
import { tenantSlugSchema } from "./tenant";

/** Input of the `setDemoPlan` Server Action. The tenant comes from the route slug, never an id. */
export const setDemoPlanInputSchema = z.object({
  slug: tenantSlugSchema,
  plan_code: planCodeSchema,
});
export type SetDemoPlanInput = z.infer<typeof setDemoPlanInputSchema>;

/**
 * Fields of the locked page's "Switch the demo plan" form (a plain HTML POST to the not-in-plan route).
 * The tenant comes from the route slug. `feature` is the locked feature the page is showing (to
 * re-render it on an error); `return_to` is a tenant-relative path, validated again on the server
 * (`safeTenantPath`) before any redirect.
 */
export const demoPlanFormSchema = z.object({
  plan_code: planCodeSchema,
  feature: featureSchema,
  return_to: z.string().max(512).optional(),
});
export type DemoPlanForm = z.infer<typeof demoPlanFormSchema>;
