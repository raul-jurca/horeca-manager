/**
 * Menu item existence check for proxy.ts. Same approach as `proxy-tenant.ts`:
 * plain fetch to PostgREST with the anon key (menu items are public-read), no
 * cookies, always scoped by `tenant_id`, plus a small per-instance TTL cache.
 */
const HIT_TTL_MS = 30_000;
const MISS_TTL_MS = 5_000;
const MAX_ENTRIES = 500;

const cache = new Map<string, { found: boolean; expires: number }>();

export function clearMenuItemLookupCache() {
  cache.clear();
}

/**
 * True when `itemId` (already validated as a uuid) is an item of `tenantId`.
 * Throws when the lookup fails, so the caller can answer 503 instead of 404.
 */
export async function menuItemExists(tenantId: string, itemId: string): Promise<boolean> {
  const key = `${tenantId}:${itemId}`;
  const now = Date.now();
  const hit = cache.get(key);
  if (hit && hit.expires > now) return hit.found;

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) throw new Error("Supabase env is not set");

  const res = await fetch(
    `${url}/rest/v1/menu_items?select=id&tenant_id=eq.${encodeURIComponent(tenantId)}&id=eq.${encodeURIComponent(itemId)}&limit=1`,
    { headers: { apikey: anonKey, authorization: `Bearer ${anonKey}` }, cache: "no-store" },
  );
  if (!res.ok) throw new Error(`Menu item lookup failed: ${res.status}`);
  const found = ((await res.json()) as unknown[]).length > 0;

  if (cache.size >= MAX_ENTRIES) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(key, { found, expires: now + (found ? HIT_TTL_MS : MISS_TTL_MS) });
  return found;
}
