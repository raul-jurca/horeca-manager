import "server-only";
import { tenantSlugSchema } from "@repo/shared";
import { createPublicClient } from "@/lib/supabase/public";

/**
 * Whether a restaurant is deactivated (spec 009 amendment 3). `deactivated_at` is readable by anyone, so the cookie-less
 * client is enough. Deliberately not cached: the staff sign-in and the guests' private links must see a change at
 * once, and both are low-volume pages. An invalid slug is not deactivated (the caller 404s it). Throws on a database
 * error, so a caller never takes a failed read for "active".
 */
export async function isTenantDeactivated(slug: string): Promise<boolean> {
  const parsed = tenantSlugSchema.safeParse(slug);
  if (!parsed.success) return false;
  const { data, error } = await createPublicClient()
    .from("tenants")
    .select("deactivated_at")
    .eq("slug", parsed.data)
    .maybeSingle();
  if (error) throw new Error(`Failed to read the tenant state: ${error.message}`);
  return data?.deactivated_at != null;
}
