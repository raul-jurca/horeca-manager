/**
 * Tenant lookup for proxy.ts. Not `server-only`/`use cache`: the proxy runs
 * before rendering, so it uses a plain fetch to PostgREST with the anon key
 * (tenant identity is public) and a small per-instance TTL cache so public
 * pages do not pay one query per request.
 */
const HIT_TTL_MS = 30_000;
const MISS_TTL_MS = 5_000;
const MAX_ENTRIES = 500;

type Entry = { id: string | null; expires: number };
const cache = new Map<string, Entry>();

export function clearTenantLookupCache() {
  cache.clear();
}

/** Tenant id for a (already validated) slug, or null when unknown. Throws when the lookup fails. */
export async function lookupTenantId(slug: string): Promise<string | null> {
  const now = Date.now();
  const hit = cache.get(slug);
  if (hit && hit.expires > now) return hit.id;

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) throw new Error("Supabase env is not set");

  const res = await fetch(
    `${url}/rest/v1/tenants?select=id&slug=eq.${encodeURIComponent(slug)}&limit=1`,
    { headers: { apikey: anonKey, authorization: `Bearer ${anonKey}` }, cache: "no-store" },
  );
  if (!res.ok) throw new Error(`Tenant lookup failed: ${res.status}`);
  const rows = (await res.json()) as { id: string }[];
  const id = rows[0]?.id ?? null;

  if (cache.size >= MAX_ENTRIES) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(slug, { id, expires: now + (id ? HIT_TTL_MS : MISS_TTL_MS) });
  return id;
}
