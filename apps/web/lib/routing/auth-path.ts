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

/**
 * `/invite/<uuid>` (spec 010 AC 9 and 10): where the invite emails end. Like the auth routes it is the same on
 * every host and never tenant-rewritten (`/invite/...` on `bistro.<root>` must not become
 * `/r/bistro/invite/...`); the page itself checks the session and the invitee. Only a lowercase UUID matches
 * (the form `confirmNext` allows), with an optional trailing slash.
 */
const INVITE_PATH = /^\/invite\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/?$/;

export function isInvitePath(pathname: string): boolean {
  return INVITE_PATH.test(pathname);
}

/** Paths the proxy leaves untouched on every host: the auth routes and the invite page. */
export function isPlatformPath(pathname: string): boolean {
  return isAuthPath(pathname) || isInvitePath(pathname);
}
