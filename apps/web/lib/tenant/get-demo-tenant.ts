import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { tenantRouteSchema, type TenantRoute } from "@repo/shared";
import { createPublicClient } from "@/lib/supabase/public";

/**
 * The demo tenant (`is_demo`), for the platform landing page's "Try the demo" entry, or null when the
 * database has none (a fresh production deployment before the first demo reset) or cannot be read.
 * Cross-request cache like `getTenantBySlug`: the answer is public and the same for everyone. A failure is
 * cached for a short time as "no demo", so the landing page never breaks a build or a request over it.
 */
export async function getDemoTenant(): Promise<TenantRoute | null> {
  "use cache";
  cacheTag("demo-tenant");
  cacheLife("minutes");

  try {
    const { data, error } = await createPublicClient()
      .from("tenants")
      .select("id,slug,name,timezone,is_demo")
      .eq("is_demo", true)
      .order("slug")
      .limit(1)
      .maybeSingle();
    if (error || !data) return null;
    return tenantRouteSchema.parse(data);
  } catch {
    return null;
  }
}
