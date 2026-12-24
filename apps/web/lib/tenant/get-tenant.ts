import "server-only";
import { cache } from "react";
import { notFound } from "next/navigation";
import { cacheLife, cacheTag } from "next/cache";
import { tenantRouteSchema, tenantSlugSchema, type TenantRoute } from "@repo/shared";
import { createPublicClient } from "@/lib/supabase/public";

/**
 * Cross-request cache (`'use cache'`): tenant identity is public and identical
 * for every visitor, so it uses the cookie-less client. Invalidate with
 * `revalidateTag('tenant:<slug>')`. A miss is cached too (short life) so
 * unknown slugs cannot hammer the database. notFound() is deliberately NOT
 * called in here: it throws, and only plain values are cached.
 */
async function fetchTenant(slug: string): Promise<TenantRoute | null> {
  "use cache";
  cacheTag(`tenant:${slug}`);
  cacheLife("minutes");

  const { data, error } = await createPublicClient()
    .from("tenants")
    .select("id,slug,name,timezone,is_demo") // select * is denied by column grants
    .eq("slug", slug)
    .maybeSingle();
  if (error) throw new Error(`Failed to load tenant: ${error.message}`);
  return data ? tenantRouteSchema.parse(data) : null;
}

/**
 * Public tenant for a route slug, or `notFound()`. React `cache` dedupes calls
 * within one render pass (layout + page + generateMetadata).
 */
export const getTenantBySlug = cache(async (slug: string): Promise<TenantRoute> => {
  const parsed = tenantSlugSchema.safeParse(slug);
  if (!parsed.success) notFound();
  const tenant = await fetchTenant(parsed.data);
  if (!tenant) notFound();
  return tenant;
});
