import "server-only";
import { cache } from "react";
import { cacheLife, cacheTag } from "next/cache";
import { idSchema, openingHoursSchema } from "@repo/shared";
import type { OpeningHours } from "@repo/shared";
import { createPublicClient } from "@/lib/supabase/public";

/**
 * Cross-request cache with the public client (opening hours are world-readable).
 * Invalidate with `revalidateTag('tenant:<id>:hours')` after edits.
 */
async function fetchOpeningHours(tenantId: string): Promise<OpeningHours[]> {
  "use cache";
  cacheTag(`tenant:${tenantId}:hours`);
  cacheLife("minutes");

  const { data, error } = await createPublicClient()
    .from("opening_hours")
    .select("*")
    .eq("tenant_id", tenantId)
    .order("weekday")
    .order("opens_at");
  if (error) throw new Error(`Failed to load opening hours: ${error.message}`);
  return openingHoursSchema.array().parse(data);
}

/** Opening periods ordered by weekday (0 = Monday), then opening time. Empty when none are set. */
export const getOpeningHours = cache(async (tenantId: string): Promise<OpeningHours[]> => {
  return fetchOpeningHours(idSchema.parse(tenantId));
});
