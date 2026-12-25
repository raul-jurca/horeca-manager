import "server-only";
import { cache } from "react";
import { notFound } from "next/navigation";
import { cacheLife, cacheTag } from "next/cache";
import {
  tenantMoneyFormatSchema,
  tenantRouteSchema,
  tenantSlugSchema,
  type TenantMoneyFormat,
  type TenantRoute,
} from "@repo/shared";
import { createPublicClient } from "@/lib/supabase/public";

/**
 * The public tenant with its demo flag, money format (spec 009a) and `has_menu` (spec 009 amendment 2, M5:
 * at least one available menu item), cached together under `tenant:<slug>` and `tenant:<id>:menu`.
 * A restaurant without a menu is `noindex` and left out of the sitemap.
 */
export type TenantWithFormat = TenantRoute & { format: TenantMoneyFormat; has_menu: boolean };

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
      "id,slug,name,timezone,is_demo,currency,currency_symbol,symbol_position,symbol_space,decimal_separator,thousands_separator",
    )
    .eq("slug", slug)
    .maybeSingle();
  if (error) throw new Error(`Failed to load tenant: ${error.message}`);
  if (!data) return null;
  const tenant = tenantRouteSchema.parse(data);

  // One available item is enough. Menu edits drop `tenant:<id>:menu`, so this entry follows them; the id is
  // known only after the query, so the tag is added here (as `getTenantProfile` does for a lookup by id).
  const items = await createPublicClient()
    .from("menu_items")
    .select("id")
    .eq("tenant_id", tenant.id)
    .eq("available", true)
    .is("archived_at", null)
    .limit(1);
  if (items.error) throw new Error(`Failed to load tenant menu: ${items.error.message}`);
  cacheTag(`tenant:${tenant.id}:menu`);

  return {
    ...tenant,
    format: tenantMoneyFormatSchema.parse(data),
    has_menu: items.data.length > 0,
  };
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
