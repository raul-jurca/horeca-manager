import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { idSchema, tenantSlugSchema } from "@repo/shared";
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

/**
 * Slugs of the tenants the sitemap lists: the active ones with at least one available menu item (spec 009 amendment 2,
 * M5; the others are `noindex`). One small query per tenant, in parallel; the list is cached for hours and
 * tagged with `tenants` and each tenant's `tenant:<id>:menu`, so a new menu item or a new restaurant shows
 * up as soon as that tag is dropped.
 */
export async function listIndexableTenantSlugs(): Promise<string[]> {
  "use cache";
  cacheTag("tenants");
  cacheLife("hours");

  const supabase = createPublicClient();
  // A deactivated restaurant is left out (spec 009 amendment 3, AC 10): its pages answer 503. `deactivated_at` is
  // readable by anon. The admin deactivation drops the `tenants` tag, so the sitemap follows at once.
  const { data, error } = await supabase
    .from("tenants")
    .select("id,slug")
    .is("deactivated_at", null)
    .order("slug");
  if (error) throw new Error(`Failed to list tenants: ${error.message}`);
  const tenants = data.map((t) => ({
    id: idSchema.parse(t.id),
    slug: tenantSlugSchema.parse(t.slug),
  }));

  const withMenu = await Promise.all(
    tenants.map(async (t) => {
      const items = await supabase
        .from("menu_items")
        .select("id")
        .eq("tenant_id", t.id)
        .eq("available", true)
        .is("archived_at", null)
        .limit(1);
      if (items.error) throw new Error(`Failed to list tenants: ${items.error.message}`);
      return items.data.length > 0;
    }),
  );
  for (const t of tenants) cacheTag(`tenant:${t.id}:menu`);
  return tenants.filter((_, i) => withMenu[i]).map((t) => t.slug);
}
