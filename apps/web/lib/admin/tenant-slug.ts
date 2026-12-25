import "server-only";
import { idSchema, tenantSlugSchema } from "@repo/shared";
import type { AdminActionError } from "@/lib/auth/admin-types";
import { createClient } from "@/lib/supabase/server";
import { mapAdminRpcError } from "./errors";

/**
 * The slug of a restaurant, read from the database by id, for the cache tags of an admin action (the
 * client never sends it). Reads `tenants` directly: no function is needed and the tenant list's 50-row cap
 * does not apply.
 */
export async function getTenantSlug(
  id: string,
): Promise<{ ok: true; slug: string } | { ok: false; error: AdminActionError }> {
  if (!idSchema.safeParse(id).success) return { ok: false, error: "invalid_input" };
  const { data, error } = await (
    await createClient()
  )
    .from("tenants")
    .select("slug")
    .eq("id", id)
    .maybeSingle();
  if (error) return { ok: false, error: mapAdminRpcError(error.code) };
  if (!data) return { ok: false, error: "not_found" };
  const slug = tenantSlugSchema.safeParse(data.slug);
  return slug.success ? { ok: true, slug: slug.data } : { ok: false, error: "unavailable" };
}
