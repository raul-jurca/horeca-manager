/**
 * The platform-level auth routes (spec 010 AC 9a, plan N4): `/auth/confirm` (emailed links) and
 * `/auth/reset` (new password). They are the same on every host, so the proxy leaves them alone before
 * any tenant logic: on `bistro.<root>` they must not become `/r/bistro/auth/...`, and no staff or admin
 * gate applies (the link's visitor has no session yet).
 *
 * An exact list of the two paths, not a `/auth/` prefix: the match is on the raw path, so a prefix could
 * let `/auth/../pos` skip the tenant rewrite and the staff gate. Anything else, encoded or not, goes
 * through the normal rules.
 */
const AUTH_PATH = /^\/auth\/(?:confirm|reset)\/?$/;

export function isAuthPath(pathname: string): boolean {
  return AUTH_PATH.test(pathname);
}
