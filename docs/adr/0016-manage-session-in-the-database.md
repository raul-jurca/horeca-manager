# 0016. The /manage re-auth is enforced in the database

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
- **Leaving.** The `pagehide` beacon cannot close the session (it also fires on a reload, and the next page's stay
  call must find it alive). The cookie is shortened to a 20 second grace; `manage_leave_session(tenant)` does the same
  to the database row (moves `last_seen_at` back, never forward, never revives), so the database never outlives the
  cookie. The stay call (`manage_touch_session`) slides both back; a `false` answers 401 and clears the cookie.
- **Page loads.** `requireManagePage` calls `manage_touch_session` after the cookie check; `false` redirects to the
  unlock form. Both idle clocks (10 minutes) therefore slide on page loads, actions and the stay call.
- **Cost.** One extra `manage_touch_session` RPC per `/manage` page render, besides the slide inside each definer.
- **Sign-out.** `signOutEndingManageSessions` calls `manage_close_my_sessions` before `signOut`.
- **The cookie stays.** It is the UX layer (idle cover, redirects, leave grace). The database is the enforcement.
  Both use the same 10-minute and 8-hour limits.

## Alternatives considered

- **Add a tenant argument to `verify_my_password`.** Rejected: it is shared with the account and admin flows.
- **Hook each staff definer to revoke.** Rejected: the admin definers and the demo reset also change
  memberships. A trigger covers every path and protects data integrity.
- **Slide at most every 30 seconds.** Rejected: the two clocks would drift apart. One primary-key update is cheap.

## Consequences

- `auth_session_alive` checks only `auth.sessions.not_after`; Auth's inactivity and time-box limits are not stored there,
  so such a session counts as alive until its JWT expires (at most an hour).
- A JWT stays valid for up to an hour after a sign-out, a global sign-out or a password change. The gate
  therefore also needs the Auth session behind the JWT (`auth.sessions`, same user, not expired), so a sign-out
  anywhere ends the manage session at once. `manage_close_my_sessions` is still the app's explicit step on sign-out.
- Opening takes a shared lock on the membership row, so a turn-off or demotion cannot slip in between the role
  check and the insert (the trigger then revokes the new row as well).
- Deadlock: a staff writer slides its session row in the first `manage_require`, then waits for the staff lock. If
  an owner holds that lock and turns the same member off, the trigger waits for the row. Postgres aborts one of them
  (40P01) and a retry works. A non-sliding first check in the staff writers would remove it; left for when they are next edited.
- The demo's one-click logins share one account per role, so "close all sessions" of one visitor ends the others' (demo only).
- Reads that never go through a definer (a page's own select on public menu data) are not gated by the session.
- Not covered: direct writes to `areas` and `dining_tables` by an owner or manager (RLS policies of the schema
  migration). They need their own `manage_*` definers (006c) before the gate covers the floor.
