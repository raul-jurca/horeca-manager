import type { MetadataRoute } from "next";
import { canonicalUrl } from "@/lib/seo/canonical";
import { listTenantSlugs } from "@/lib/tenant/list-tenants";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const slugs = await listTenantSlugs();
  return slugs.flatMap((slug) => [
    { url: canonicalUrl(slug) },
    { url: canonicalUrl(slug, "/menu") },
  ]);
}
