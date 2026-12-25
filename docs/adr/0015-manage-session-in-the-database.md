# 0015. The /manage re-auth is enforced in the database

- Status: Accepted
- Date: 2026-12-25

## Context

[ADR 0013](0013-manage-token-and-revocation.md) gates `/manage` with a signed cookie. Every
`manage_*` definer checked role and plan but not the re-auth, so a signed-in owner's or manager's
own JWT could call them directly and skip the password check (issue #167).

## Decision

- **A session table.** `private.manage_sessions (user_id, tenant_id, session_id, issued_at, last_seen_at,
  revoked_at)`, primary key `(user_id, tenant_id, session_id)`. `session_id` is the JWT `session_id` claim,
  the same id the cookie token is bound to. The table is in `private`: RLS on, no policy, no client grant.
- **Opening.** `manage_open_session(tenant, password)` checks role and plan first (so a non-manager burns
  no attempt), then the password through `private.verify_my_password` (same limit, PW001 after 5 wrong in
  15 minutes), then upserts the row. It returns false for a wrong password. `verify_my_password` itself is
  unchanged: the account and admin flows keep using it, and it has no tenant argument.
- **The gate.** `private.manage_require` keeps its order (role, plan) and then needs a live session: not
  revoked, last seen within 10 minutes, issued within 8 hours. The check and the slide are one `update`.
  Otherwise it raises MG017 `reauth_required` with detail `reauth`. Every `manage_*` definer that calls
  `manage_require` or `menu_begin` is covered, readers included (`manage_get_profile`,
  `manage_staff_summary`, `manage_list_staff`, `manage_list_staff_invites`, now `volatile` because they write).
- **Ending.** `manage_close_session(tenant)` (Close now, revoke, leave), `manage_close_my_sessions(all)`
  (sign-out), and a trigger on `tenant_members`: turning a member off, deleting them, or moving them below
  manager revokes their sessions in that tenant, from any path (manage definers, admin definers, demo reset, SQL).
  Turning them on again does not revive a session. `manage_touch_session(tenant)` slides without raising.
- **Pruning.** Opening deletes rows issued more than 8 hours ago. No cron.
- **The cookie stays.** It is the UX layer (idle cover, redirects, leave grace). The database is the enforcement.
  Both use the same 10-minute and 8-hour limits.

## Alternatives considered

- **Add a tenant argument to `verify_my_password`.** Rejected: it is shared with the account and admin flows.
- **Hook each staff definer to revoke.** Rejected: the admin definers and the demo reset also change
  memberships. A trigger covers every path and protects data integrity.
- **Slide at most every 30 seconds.** Rejected: the two clocks would drift apart. One primary-key update is cheap.

## Consequences

- A signed-out Supabase session keeps a valid JWT until it expires (up to an hour). Sign-out must call
  `manage_close_my_sessions` before it ends the Auth session; otherwise the manage session lives until its idle limit.
- A page that only renders, with no definer call, does not slide the database session. `ManageExit`'s stay call
  does, through `manage_touch_session`.
- Two staff writers that act on each other at the same moment can deadlock on a session row and a membership
  row. Postgres aborts one; the retry works.
- Reads that never go through a definer (a page's own select on public menu data) are not gated by the session.
