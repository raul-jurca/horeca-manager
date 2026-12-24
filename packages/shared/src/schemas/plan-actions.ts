import { z } from "zod";
import { planCodeSchema } from "../plans";
import { tenantSlugSchema } from "./tenant";

/** Input of the `setDemoPlan` Server Action. The tenant comes from the route slug, never an id. */
export const setDemoPlanInputSchema = z.object({
  slug: tenantSlugSchema,
  plan_code: planCodeSchema,
});
export type SetDemoPlanInput = z.infer<typeof setDemoPlanInputSchema>;
