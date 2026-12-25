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
