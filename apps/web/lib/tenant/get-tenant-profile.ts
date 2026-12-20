import "server-only";
import { cache } from "react";
import { notFound } from "next/navigation";
import { cacheLife, cacheTag } from "next/cache";
import { idSchema, tenantProfileSchema, tenantSlugSchema } from "@repo/shared";
import type { TenantProfile } from "@repo/shared";
import { createPublicClient } from "@/lib/supabase/public";

export type TenantRef = { slug: string } | { id: string };

/**
 * Cross-request cache, same tag as `getTenantBySlug` (`tenant:<slug>`), so one
 * `revalidateTag` refreshes both. A lookup by id learns the slug only after the
 * query, so it tags the entry then. notFound() is not called in here (it throws;
 * only plain values are cached).
 */
async function fetchProfile(key: "slug" | "id", value: string): Promise<TenantProfile | null> {
  "use cache";
  if (key === "slug") cacheTag(`tenant:${value}`);
  cacheLife("minutes");

  const { data, error } = await createPublicClient()
    .from("tenants")
    .select("id,slug,name,timezone,description,address,phone,og_image_url") // select * is denied by column grants
    .eq(key, value)
    .maybeSingle();
  if (error) throw new Error(`Failed to load tenant profile: ${error.message}`);
  if (!data) return null;
  const profile = tenantProfileSchema.parse(data);
  if (key === "id") cacheTag(`tenant:${profile.slug}`);
  return profile;
}

/** Public profile by slug or id, or `notFound()` for an invalid or unknown reference. */
export const getTenantProfile = cache(async (ref: TenantRef): Promise<TenantProfile> => {
  const parsed =
    "slug" in ref
      ? tenantSlugSchema.safeParse(ref.slug)
      : idSchema.safeParse((ref as { id: string }).id);
  if (!parsed.success) notFound();
  const profile = await fetchProfile("slug" in ref ? "slug" : "id", parsed.data);
  if (!profile) notFound();
  return profile;
});
