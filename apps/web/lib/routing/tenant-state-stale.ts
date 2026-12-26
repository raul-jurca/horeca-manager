import { TENANT_STATE_HEADERS } from "./tenant-state-html";

/**
 * Answer of `tenant-closed` / `tenant-off` when the proxy rewrote to them (marked, `proxy-rewrite-mark.ts`) from a cached
 * "deactivated" flag but the restaurant is active again: a reactivation within the proxy's 30-second cache (issue #238).
 * Not a 404 (a guest would read the page as gone, a search engine would drop it) and not the closed or off page (it
 * would be false): an honest 503 that says to try again in a moment. `no-store` and `noindex` come from the shared headers.
 */
export const TENANT_STATE_STALE_RETRY_AFTER = "5";

export function staleTenantStateResponse(): Response {
  return new Response("Service temporarily unavailable. Try again in a few seconds.", {
    status: 503,
    headers: {
      ...TENANT_STATE_HEADERS,
      "content-type": "text/plain; charset=utf-8",
      "retry-after": TENANT_STATE_STALE_RETRY_AFTER,
    },
  });
}
