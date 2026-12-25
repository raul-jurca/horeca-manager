import "server-only";
import { cache } from "react";
import { cacheLife, cacheTag } from "next/cache";
import { idSchema, publicPageMenuSectionSchema } from "@repo/shared";
import type { PublicPageMenuSection } from "@repo/shared";
import { createPublicClient } from "@/lib/supabase/public";

/**
 * The "From the menu" section of the public page (spec 006 AC 13a). Cross-request cache with the public client (the
 * definer is readable by anon and returns only what a guest may see: no title while hidden, no unavailable or
 * archived dish). Same tag as the menu, so every menu edit and every publish refreshes it:
 * `updateTag('tenant:<id>:menu')`.
 */
async function fetchSection(tenantId: string): Promise<PublicPageMenuSection> {
  "use cache";
  cacheTag(`tenant:${tenantId}:menu`);
  cacheLife("minutes");

  const { data, error } = await createPublicClient().rpc("public_page_menu_section", {
    p_tenant_id: tenantId,
  });
  if (error) throw new Error(`Failed to load the public page menu: ${error.message}`);
  return publicPageMenuSectionSchema.parse(data);
}

/** Title (null: the default), and up to four dishes in published order. `shown` false or no dish: no section. */
export const getPublicMenuSection = cache(
  async (tenantId: string): Promise<PublicPageMenuSection> => {
    try {
      return await fetchSection(idSchema.parse(tenantId));
    } catch (error) {
      // An optional section must not take the whole page down; a failure is not cached.
      console.error("public page menu section failed", error);
      return { shown: false, title: null, items: [] };
    }
  },
);
