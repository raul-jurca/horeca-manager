/**
 * Is this request a real navigation or user action, and not a speculative prefetch? Pure.
 *
 * `partialPrefetching` makes Next.js prefetch the pages behind visible links, including a `/pos` link
 * shown in the `/manage` header. A prefetch is not the user leaving `/manage`, so it must neither
 * revoke the manage token (spec 006 AC 3) nor count as activity that slides its idle window.
 * Next marks its prefetches with `Next-Router-Prefetch` and `Next-Router-Segment-Prefetch`; browsers
 * and other routers use `Purpose` / `Sec-Purpose: prefetch` (the value may carry parameters, as in
 * `prefetch;prerender`). Anything that carries one of them is not a real navigation.
 */
export function isRealNavigation(request: { headers: Pick<Headers, "get" | "has"> }): boolean {
  const { headers } = request;
  if (headers.has("next-router-prefetch") || headers.has("next-router-segment-prefetch")) {
    return false;
  }
  for (const name of ["purpose", "sec-purpose"]) {
    if (headers.get(name)?.toLowerCase().includes("prefetch")) return false;
  }
  return true;
}

/**
 * Is this request the browser loading a PAGE (a top-level document navigation)? Pure.
 *
 * Production Next.js strips its prefetch headers before the proxy sees a request, so `isRealNavigation` cannot
 * tell a prefetch from a client-side navigation there (decision U16 of plan 006). What the browser itself
 * sends cannot be removed by Next: `Sec-Fetch-Mode: navigate` with `Sec-Fetch-Dest: document` marks a real
 * page load (typed URL, link click without client routing, reload, redirect). Client-side navigations and
 * every prefetch are `fetch()` calls (`cors` mode, empty destination) and never match. A request that still
 * carries a prefetch header or `Purpose` is excluded too (a browser's own prefetch can be a navigate request).
 * A client without Fetch Metadata (older Safari) never matches: it is revoked by the client exit (the layout's
 * `ManageExit`) or by the idle timeout instead. Both headers are set by the browser and cannot be forged by a
 * page script; a user forging them only revokes their own token.
 */
export function isTopLevelNavigation(request: { headers: Pick<Headers, "get" | "has"> }): boolean {
  const { headers } = request;
  return (
    headers.get("sec-fetch-mode") === "navigate" &&
    headers.get("sec-fetch-dest") === "document" &&
    isRealNavigation(request)
  );
}
