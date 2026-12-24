import "server-only";
import { cache } from "react";
import { notFound } from "next/navigation";
import { cacheLife, cacheTag } from "next/cache";
import {
  tenantMoneyFormatSchema,
  tenantPublicSchema,
  tenantSlugSchema,
  type TenantMoneyFormat,
  type TenantPublic,
} from "@repo/shared";
import { createPublicClient } from "@/lib/supabase/public";

/** The public tenant with its money format (spec 009a), cached together under `tenant:<slug>`. */
export type TenantWithFormat = TenantPublic & { format: TenantMoneyFormat };

/**
 * Cross-request cache (`'use cache'`): tenant identity is public and identical
 * for every visitor, so it uses the cookie-less client. Invalidate with
 * `revalidateTag('tenant:<slug>')`. A miss is cached too (short life) so
 * unknown slugs cannot hammer the database. notFound() is deliberately NOT
 * called in here: it throws, and only plain values are cached.
 */
async function fetchTenant(slug: string): Promise<TenantWithFormat | null> {
  "use cache";
  cacheTag(`tenant:${slug}`);
  cacheLife("minutes");

  const { data, error } = await createPublicClient()
    .from("tenants")
    // select * is denied by column grants; the format columns are readable by anon (spec 009 AC 5)
    .select(
      "id,slug,name,timezone,currency,currency_symbol,symbol_position,symbol_space,decimal_separator,thousands_separator",
    )
    .eq("slug", slug)
    .maybeSingle();
  if (error) throw new Error(`Failed to load tenant: ${error.message}`);
  if (!data) return null;
  return { ...tenantPublicSchema.parse(data), format: tenantMoneyFormatSchema.parse(data) };
}

/**
 * Public tenant (with its money format) for a route slug, or `notFound()`. React `cache` dedupes calls
 * within one render pass (layout + page + generateMetadata).
 */
export const getTenantBySlug = cache(async (slug: string): Promise<TenantWithFormat> => {
  const parsed = tenantSlugSchema.safeParse(slug);
  if (!parsed.success) notFound();
  const tenant = await fetchTenant(parsed.data);
  if (!tenant) notFound();
  return tenant;
});
