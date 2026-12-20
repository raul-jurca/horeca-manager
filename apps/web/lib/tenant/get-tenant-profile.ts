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
export async function getTenantProfile(ref: TenantRef): Promise<TenantProfile> {
  return "slug" in ref ? loadProfile("slug", ref.slug) : loadProfile("id", ref.id);
}

// React `cache` compares arguments by identity, so it takes primitives, not the ref object.
// A lookup by id keeps the slug it had when cached; after a rename it expires by cacheLife.
const loadProfile = cache(async (key: "slug" | "id", value: string): Promise<TenantProfile> => {
  const parsed = (key === "slug" ? tenantSlugSchema : idSchema).safeParse(value);
  if (!parsed.success) notFound();
  const profile = await fetchProfile(key, parsed.data);
  if (!profile) notFound();
  return profile;
});
