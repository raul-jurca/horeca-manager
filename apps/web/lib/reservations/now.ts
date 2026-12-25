/**
 * The current time for a page that renders per request (the booking page and the private link). One place,
 * so a Server Component does not call `Date.now()` itself (react-hooks/purity) and tests can mock it.
 */
export function requestNow(): number {
  return Date.now();
}
