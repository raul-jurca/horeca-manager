/**
 * Tenant lookup for proxy.ts. Not `server-only`/`use cache`: the proxy runs
 * before rendering, so it uses a plain fetch to PostgREST with the anon key
 * (tenant identity is public) and a small per-instance TTL cache so public
 * pages do not pay one query per request.
 */
const HIT_TTL_MS = 30_000;
const MISS_TTL_MS = 5_000;
const MAX_ENTRIES = 500;

/** What the gate needs of a tenant: its id and whether it is deactivated (spec 009 amendment 3, AC 9). */
export type ProxyTenant = { id: string; deactivated: boolean };

type Entry = { tenant: ProxyTenant | null; expires: number };
const cache = new Map<string, Entry>();

export function clearTenantLookupCache() {
  cache.clear();
}

/**
 * The tenant for a (already validated) slug, or null when unknown. Throws when the lookup fails. `deactivated_at` is
 * readable by anyone (a select grant on the column), so the anon key is enough. It shares the 30-second cache with the
 * id: a deactivation reaches the public pages within that time, which is the known delay of the spec. `fresh` skips
 * the cached answer (and stores the new one): the gate uses it when a staff request is refused, to tell "deactivated a
 * moment ago" from "not a member".
 */
export async function lookupTenant(
  slug: string,
  opts: { fresh?: boolean } = {},
): Promise<ProxyTenant | null> {
  const now = Date.now();
  const hit = cache.get(slug);
  if (!opts.fresh && hit && hit.expires > now) return hit.tenant;

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) throw new Error("Supabase env is not set");

  const res = await fetch(
    `${url}/rest/v1/tenants?select=id,deactivated_at&slug=eq.${encodeURIComponent(slug)}&limit=1`,
    { headers: { apikey: anonKey, authorization: `Bearer ${anonKey}` }, cache: "no-store" },
  );
  if (!res.ok) throw new Error(`Tenant lookup failed: ${res.status}`);
  const rows = (await res.json()) as { id: string; deactivated_at: string | null }[];
  const row = rows[0];
  const tenant = row ? { id: row.id, deactivated: row.deactivated_at != null } : null;

  if (cache.size >= MAX_ENTRIES) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(slug, { tenant, expires: now + (tenant ? HIT_TTL_MS : MISS_TTL_MS) });
  return tenant;
}

/** Tenant id for a (already validated) slug, or null when unknown. Throws when the lookup fails. */
export async function lookupTenantId(slug: string): Promise<string | null> {
  return (await lookupTenant(slug))?.id ?? null;
}
