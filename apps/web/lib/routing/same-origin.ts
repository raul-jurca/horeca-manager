/**
 * Is this POST from a page of our own origin? Pure. Fetch Metadata first (`Sec-Fetch-Site: same-origin`, set by
 * the browser); else the `Origin` header must name the `Host` the request came to. A request with neither
 * (a script, curl) is refused: the beacon is only ever sent by a browser page.
 */
export function isSameOriginBeacon(headers: Pick<Headers, "get">): boolean {
  const site = headers.get("sec-fetch-site");
  if (site) return site === "same-origin";
  const origin = headers.get("origin");
  const host = headers.get("host");
  if (!origin || !host) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}
