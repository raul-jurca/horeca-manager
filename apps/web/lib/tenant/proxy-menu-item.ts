/**
 * Menu item existence check for proxy.ts. Same approach as `proxy-tenant.ts`:
 * plain fetch to PostgREST with the anon key (menu items are public-read), no
 * cookies, always scoped by `tenant_id`.
 *
 * It caches the id set of a whole tenant menu (one entry per real tenant), not
 * one entry per looked-up id, so random ids cost no query and cannot evict real
 * entries. Trade-off: a deleted item passes the gate for up to 30 s (the page
 * then calls `notFound()`), and a new item may 404 for up to 30 s.
 */
const TTL_MS = 30_000;
const MAX_TENANTS = 200;
const MAX_ITEMS = 5000;

const cache = new Map<string, { ids: Set<string>; expires: number }>();

export function clearMenuItemLookupCache() {
  cache.clear();
}

/**
 * True when `itemId` (already validated as a lowercase uuid) is an item of
 * `tenantId`. Throws when the lookup fails, so the caller can answer 503.
 */
export async function menuItemExists(tenantId: string, itemId: string): Promise<boolean> {
  const now = Date.now();
  const hit = cache.get(tenantId);
  if (hit && hit.expires > now) return hit.ids.has(itemId);

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) throw new Error("Supabase env is not set");

  const res = await fetch(
    `${url}/rest/v1/menu_items?select=id&tenant_id=eq.${encodeURIComponent(tenantId)}&limit=${MAX_ITEMS}`,
    { headers: { apikey: anonKey, authorization: `Bearer ${anonKey}` }, cache: "no-store" },
  );
  if (!res.ok) throw new Error(`Menu item lookup failed: ${res.status}`);
  const ids = new Set(((await res.json()) as { id: string }[]).map((r) => r.id.toLowerCase()));

  if (cache.size >= MAX_TENANTS) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(tenantId, { ids, expires: now + TTL_MS });
  return ids.has(itemId);
}
