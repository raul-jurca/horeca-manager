/**
 * The proxy's mark on a rewrite to an internal state route (`tenant-closed`, `tenant-off`; issue #238).
 *
 * Those routes answer 404 for an ACTIVE restaurant, so a shared link to the internal path cannot call an open
 * restaurant closed (ADR 0019). But the proxy decides from a 30-second tenant cache: right after a reactivation it can
 * still rewrite to them, and the route must then not answer 404 (a guest, and a search engine, would read it as "the
 * page is gone"). The route tells the two apart by this request header, which only the proxy sets.
 *
 * Why a client cannot forge it: `refreshSession` removes the header from every incoming request before anything else
 * runs (`stripProxyMark`; the proxy matcher covers every path of the app but Next internals, the favicon and the
 * service worker script), and Next itself drops any incoming header the proxy did not list in the `request.headers`
 * it passes to `NextResponse.next` / `rewrite`. So every response that lets a request through must keep passing the
 * session's `requestHeaders` (as `routeRequest` and the gates do): a request that reaches a route with the header on
 * it went through a proxy rewrite.
 * The header is not a credential and grants nothing: it only turns the route's 404 for an active restaurant into a
 * short 503 "try again". The route still reads the restaurant's state itself for every other answer.
 */
export const PROXY_REWRITE_HEADER = "x-hm-proxy-rewrite";

/** Removes the mark from the headers, in place. Called on every incoming request before anything reads it. */
export function stripProxyMark(headers: Headers): void {
  headers.delete(PROXY_REWRITE_HEADER);
}

/** A copy of the headers carrying the mark, for the rewrite to an internal state route. */
export function withProxyMark(headers: Headers): Headers {
  const copy = new Headers(headers);
  copy.set(PROXY_REWRITE_HEADER, "1");
  return copy;
}

/** Whether the request came through a proxy rewrite to a state route. */
export function cameThroughProxyRewrite(request: Pick<Request, "headers">): boolean {
  return request.headers.get(PROXY_REWRITE_HEADER) === "1";
}
