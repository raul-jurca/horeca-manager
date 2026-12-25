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

/**
 * The lenient twin, for calls that can only WEAKEN access (clearing or shortening the manage token): refuse only a
 * request the browser says is not from our own origin (`Sec-Fetch-Site` other than `same-origin`, or an `Origin`
 * that is not the `Host`). A request with neither header is let through, so revocation never depends on a header
 * a browser might omit. The cookie is `SameSite=Strict`, so a cross-site POST never carries the token anyway.
 */
export function isNotCrossOrigin(headers: Pick<Headers, "get">): boolean {
  const site = headers.get("sec-fetch-site");
  if (site) return site === "same-origin";
  const origin = headers.get("origin");
  if (!origin) return true;
  const host = headers.get("host");
  try {
    return !!host && new URL(origin).host === host;
  } catch {
    return false;
  }
}
