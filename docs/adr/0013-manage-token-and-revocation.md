# 0013. The /manage re-auth token and its revocation

- Status: Accepted
- Date: 2026-12-25

## Context

Spec 006 (AC 2 and 3) lets an owner or manager enter `/manage` only after a password check.
The access must end when they leave `/manage` or stop using it, so a shared tablet cannot
change the restaurant.

The admin area already has a signed re-auth token ([ADR 0010](0010-platform-role-vs-tenant-roles.md)).
The manage token reuses its core (`lib/auth/reauth-token-core.ts`) and adds a tenant id and a
session id.

Leaving is hard to see from the server. Next.js prefetches the pages behind links, including a
`/pos` link in the `/manage` header. In production, Next strips its prefetch headers before the
proxy runs, so the proxy cannot tell a prefetch from a click. A client-side move inside the app
never reaches the proxy. A closed tab sends nothing at all.

## Decision

- **The token.** An HMAC-signed payload `{ sub, scope: "manage", tid, sid, iat, last }`: the user
  id, the tenant id, the Supabase session id (the `session_id` claim), the issue time and the
  last use. Cookie `hm_manage`, path `/`, httpOnly, `secure` in production, `SameSite=Strict`.
  The admin token keeps `SameSite=Lax`.
- **Bound to the route and the session.** A check passes only when `sub`, `tid` and `sid` match
  the caller. The tenant id is always the one the route resolved on the server, never one read
  from the cookie. A token for restaurant A fails on restaurant B. A new sign-in is a new
  session, so the old token fails.
- **Lifetime.** Idle for 10 minutes. Each `/manage` request slides `last` forward. A hard cap of
  8 hours from `iat`, whatever the activity. `MANAGE_IDLE_MS_FOR_TESTS` can shorten the idle
  window in tests only (see the README).
- **Sliding.** Three places, one per kind of request:
  - the proxy, on a top-level document navigation to a `/manage` page;
  - `/api/manage/stay`, called by `ManageExit` on mount, on every move inside `/manage`, on a
    restore from the back/forward cache, and when the tab is shown again;
  - `requireManage`, inside each Server Action and Route Handler. The slide is in the same
    response as the action, so "Close now" in that response is not raced by a proxy cookie.
- **Revoking.** Five places:
  - the proxy, on a top-level document navigation to a staff page outside `/manage` (`/pos`,
    `/account`);
  - `ManageExit`, after a client-side move out of `/manage`. It posts to `/api/manage/revoke`
    once the last stay request has settled, so a late stay cannot set the cookie again;
  - "Close now", through a Server Action;
  - the proxy's gate, when `member_context` finds no active membership or the role is no longer
    allowed;
  - `pagehide`: `/api/manage/leave` shortens the token to 20 seconds (`LEAVE_GRACE_MS`, never
    more than half the idle window). It does not clear it, because a reload also fires
    `pagehide`.
  - Sign-out ends the token too. The session binding also makes it fail.
- **Why the proxy slides and revokes only on top-level navigations (U16).** Production Next
  strips the router prefetch headers. Only the browser's own Fetch Metadata tells a page load
  from a prefetch: `Sec-Fetch-Mode: navigate` with `Sec-Fetch-Dest: document`. A client-side move
  and every prefetch are `fetch()` calls, so they never match. The proxy also skips any request
  that carries a prefetch or `Purpose` header.
- **The client exit.** `ManageExit` wraps the unlocked `/manage` layout. On a re-show or a
  restore, it covers the content (inert, with a cover) until the stay call returns 204. A 401,
  a network error or a 5-second timeout sends the user to the unlock page. A normal slide
  replaces the page only on a 401.
- **Headers.** The proxy sets `frame-ancestors 'none'` and `X-Frame-Options: DENY` on staff areas
  and password pages (`isNoFramingRequest`), and `Cache-Control: no-store` on `/manage` documents
  (`isManageRequest`). Both decide on the normalised path (percent-decoding, dot segments,
  `.rsc` suffixes), so an encoded spelling can only add headers.

## Alternatives considered

- **Revoke on every request that is not a prefetch.** Rejected. In production the prefetch
  headers are gone, so a prefetch of a `/pos` link inside `/manage` would revoke the token.
- **Clear the cookie on `pagehide`.** Rejected. A reload, and a full load of another `/manage`
  page, also fire `pagehide`. The user would lose their own page.
- **Only the client revokes.** Rejected. A closed tab and a typed URL run no client code.
- **A token table with revocation.** Rejected. Spec 006 keeps the token a cookie. A database
  write on every `/manage` request would add a second clock, as
  [ADR 0011](0011-service-role-for-admin-functions.md) rejected for the admin area.

## Consequences

- One signed cookie gates `/manage`. Every use still re-checks the role, the active flag, the
  plan and the tenant. A copy of the token opens nothing on its own.
- Accepted risks:
  - After a tab closes, the token still works for up to 20 seconds.
  - Browsers without Fetch Metadata (older Safari) revoke only through the client exit, the
    beacon and the idle timeout. A full load of `/pos` from them does not revoke at once.
  - `/api/manage/revoke` and `/api/manage/leave` accept requests that have no Fetch Metadata and
    no `Origin`. They can only weaken a token (clear or shorten it), never grant access.
  - The token is stateless. Revoking clears the cookie in that browser. A copy taken earlier
    stays valid until its idle or 8-hour limit, but it does nothing without the same live
    session.
  - Tabs of one browser share the cookie. "Close now" in one tab ends it in all of them. A stay
    response in one tab can set a cookie that another tab has just revoked. The window is narrow.
  - Each host holds one `hm_manage`. Two path-form restaurants on one host (`/r/a` and `/r/b`)
    overwrite each other's token.
  - The stay route reads the session with `getClaims`, which checks the token locally. After a
    sign-out elsewhere, it can slide the token until the access token expires (up to about an
    hour). This is harmless: pages and actions check the user with `getUser`, which asks Auth.
  - The `manage_*` definers check role and feature but not the re-auth; a signed-in owner's or
    manager's JWT can call them directly. Tracked in #167 (database-enforced re-auth), planned
    right after 006b.
  - Server Actions are not covered by the proxy's gate. Every `/manage` action calls
    `requireManage` first.
  - An already-joined Realtime channel of a turned-off member keeps receiving until the page is
    refreshed. This is the note of spec 013 (see [ADR 0014](0014-turned-off-members.md)).
  - The proxy's headers (cookies, `no-store`, no framing) must reach the browser through Vercel
    as they do locally. Check this on the first preview deployment (issue #117).
