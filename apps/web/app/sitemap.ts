import type { MetadataRoute } from "next";
import { connection } from "next/server";
import { canonicalUrl } from "@/lib/seo/canonical";
import { listTenantSlugs } from "@/lib/tenant/list-tenants";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  // Render at request time: tenants change after deploy and `next build` must
  // not need the database (see docs/adr/0004-cache-components.md).
  await connection();
  const slugs = await listTenantSlugs();
  return slugs.flatMap((slug) => [
    { url: canonicalUrl(slug) },
    { url: canonicalUrl(slug, "/menu") },
  ]);
}
