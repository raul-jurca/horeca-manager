import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { tenantSlugSchema } from "@repo/shared";
import { createPublicClient } from "@/lib/supabase/public";

/**
 * Slugs of every tenant, for the sitemap. Public (cookie-less client, anon
 * column grant on `slug`), so it is safe to cache across requests. `updated_at`
 * is not granted to anon, hence slugs only. Invalidate with
 * `revalidateTag('tenants', 'max')` when a tenant is created or removed.
 */
export async function listTenantSlugs(): Promise<string[]> {
  "use cache";
  cacheTag("tenants");
  cacheLife("hours");

  const { data, error } = await createPublicClient().from("tenants").select("slug").order("slug");
  if (error) throw new Error(`Failed to list tenants: ${error.message}`);
  return tenantSlugSchema.array().parse(data.map((row) => row.slug));
}
