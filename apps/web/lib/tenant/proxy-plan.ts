/**
 * Plan features of a tenant for proxy.ts, on PUBLIC paths (`/book`). Plain fetch to PostgREST with the
 * anon key (`tenants.plan_code` and `plan_features` are public-read), never cached: a plan switch must
 * show at once (spec 013 AC 11). Throws when the lookup fails, so the caller can answer 503.
 */
export async function tenantFeatures(tenantId: string): Promise<string[]> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) throw new Error("Supabase env is not set");
  const res = await fetch(
    `${url}/rest/v1/tenants?select=plans(plan_features(feature))&id=eq.${encodeURIComponent(tenantId)}&limit=1`,
    { headers: { apikey: anonKey, authorization: `Bearer ${anonKey}` }, cache: "no-store" },
  );
  if (!res.ok) throw new Error(`Plan lookup failed: ${res.status}`);
  const rows = (await res.json()) as { plans: { plan_features: { feature: string }[] } | null }[];
  return rows[0]?.plans?.plan_features.map((f) => f.feature) ?? [];
}

/** The first of `needed` that the tenant's plan lacks, or null when it has them all. */
export async function missingTenantFeature(
  tenantId: string,
  needed: readonly string[],
): Promise<string | null> {
  const have = new Set(await tenantFeatures(tenantId));
  return needed.find((f) => !have.has(f)) ?? null;
}
