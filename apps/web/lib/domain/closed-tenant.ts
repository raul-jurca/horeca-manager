/**
 * What the gate does with a public path of a deactivated restaurant (spec 009 amendment 3, AC 10 and 11). Pure.
 *
 * - `guest_link`: the guest's own booking link (`/book/<token>`, its `.ics`) and queue live page (`/queue/<token>`).
 *   They keep working, with a notice, and are not rewritten.
 * - `sign_in`: `/login` and `/forgot-password`. The sign-in action refuses the deactivated restaurant itself, with the
 *   message, so the form must be reachable.
 * - `manifest`: the staff app's `manifest.webmanifest`, which answers 404 itself (spec 007 AC 26) and not the 503 page.
 * - `closed`: everything else (home, menu, menu item, `/book`, `/queue`, `/queue/screen`, any other file) is
 *   rewritten to the 503 `tenant-closed` handler.
 *
 * Only the exact shapes are exempt, on the raw path: a token is 32 lowercase hex characters. An encoded or oddly
 * shaped path (`/queue/%73creen`, `/book/x/../`) matches nothing and is closed, so a trick can only make the gate
 * stricter. The pages behind an exempt path still call only the exempt readers.
 */
export type ClosedTenantPath = "guest_link" | "sign_in" | "manifest" | "closed";

const GUEST_LINK =
  /^\/(?:book\/[0-9a-f]{32}(?:\/calendar\.ics)?|queue\/[0-9a-f]{32}(?:\/manifest\.webmanifest)?)\/?$/;
const SIGN_IN = /^\/(?:login|forgot-password)\/?$/;
// The staff app's manifest (spec 007 AC 26) is not a page: its route handler answers 404 for a deactivated restaurant.
const MANIFEST = /^\/manifest\.webmanifest$/;

export function closedTenantPath(relPath: string): ClosedTenantPath {
  if (GUEST_LINK.test(relPath)) return "guest_link";
  if (SIGN_IN.test(relPath)) return "sign_in";
  if (MANIFEST.test(relPath)) return "manifest";
  return "closed";
}
