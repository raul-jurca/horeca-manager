# 0011. Admin functions are service role only, behind `requireAdminResult`

- Status: Accepted
- Date: 2026-12-25

## Context

Platform admin writes (spec 009, [ADR 0010](0010-platform-role-vs-tenant-roles.md)) were
`security definer` functions that the admin's own session called. Each one checked
`private.is_platform_admin()`. The `/admin` re-auth token (cookie `hm_admin`, 10 minutes idle)
was checked only by the proxy and by `requireAdmin()` and `requireAdminResult()` in the app.

Issue #97 found the gap. An admin's access token is enough to call
`/rest/v1/rpc/admin_delete_tenant` directly, with no re-auth token. The "password again"
rule held for the UI and not for the API.

Spec 010 also makes the server send invite emails with `auth.admin.inviteUserByEmail`,
which needs the service role anyway. The owner decided (Q-N, 2026-12-25) how to close
#97.

## Decision

- **Service role only.** `execute` on every `admin_*` function and on `set_tenant_currency` is
  revoked from `public`, `anon` and `authenticated`, and granted to `service_role`. The old
  signatures are dropped, so no overload stays callable by a session.
- **The admin id is an argument.** Each function takes `p_admin_user_id` first and checks
  `private.is_platform_admin(p_admin_user_id)`, raising `42501` otherwise. The service role
  bypasses RLS, so this check is the database's own second gate.
- **One way in.** Server code calls them through `adminRpc(ctx, name, args)`
  (`lib/admin/admin-rpc.ts`, `server-only`). `ctx` comes from `requireAdmin()` or
  `requireAdminResult()`, which checked the session, the admin role and the re-auth token.
  `ctx.userId` is the id from `auth.getUser()` inside that guard. `adminRpc` adds it as
  `p_admin_user_id`, and the argument type forbids a caller from passing one.
- **A narrower rule, not a reversal.** The CLAUDE.md rule says the service role is for jobs
  that truly need it. This adds one use that a user triggers: admin writes and the invite
  email, only behind `requireAdminResult()`, only in `server-only` files, never with a value
  that came from the client unvalidated. No new environment variable.
- **Tests.** pgTAP proves that an admin session calling any `admin_*` function gets `42501`
  and that no public function named `admin_%` or `set_tenant_currency` is executable by
  `anon` or `authenticated`. An e2e test makes the same call with a real admin access token
  over HTTP.

## Alternatives considered

- **A re-auth marker in the database.** `adminReauth` would write a row, and each function
  would check that it is fresh. Rejected: it adds a write to every admin request (the token
  slides on each one), a second clock beside the cookie, and cleanup of the markers.
- **Pass the token to the database.** Rejected. The HMAC secret would have to be in SQL, or
  the check would have to move out of the app that already owns it.
- **Keep the functions callable by `authenticated` and accept the gap.** Rejected. It defeats
  the re-auth rule for the one role that can delete restaurants.

## Consequences

- The re-auth token can no longer be skipped through the REST API. The admin's session alone
  reaches no admin function.
- The service role key is on one more request path. A bug in `adminRpc` callers could act as
  any admin, so the guard and the helper stay small, and every new admin function goes
  through `adminRpc` only. A reviewer checks that `p_admin_user_id` never comes from input.
- `auth.uid()` is not the admin inside these functions. They take the id as an argument and
  cannot use `auth.uid()`; the audit rows record `p_admin_user_id`.
- The service client is built per call, not shared, so no admin state is kept in a module.
- Hosted settings that this depends on are collected in issue #117.

## 2026-12-25: staff invite emails (spec 006)

Spec 006 (AC 23) lets an owner or a manager invite staff by email. The invite email uses the
same service-role path as the owner invite: `sendInviteEmail` in `lib/auth/invite-email.ts`
(`server-only`), which calls `auth.admin.inviteUserByEmail`. Its scope:

- **Only behind the checks.** The service client is used after `requireManage` has passed
  (session, active member, owner or manager, `menu_admin`, the manage token). It is also used
  after `manage_invite_staff` or `manage_resend_invite` has passed: the Q-Z role rules, the plan,
  `max_staff`, the demo lock and the rate limits. The definer has already stored the invite and
  marked it sent. The address and the invite id come from that database result, never from the
  form.
- **One email per successful call.** Each successful definer call sends one email. If the email
  fails, the action returns `email_failed`. The invite stays open and marked sent, and Resend
  sends it again. There is no automatic retry.
- **A registered address.** When Auth says the address already has an account
  (`email_exists`), a sign-in link goes out instead. It uses the cookie-less mailer client (the
  anon key, `shouldCreateUser: false`), not the service role.
- **Caps.** Every send is written to the audit log in the same transaction.
  - At most 5 sends per invite an hour: MG013, detail empty.
  - At most 20 sends per restaurant an hour: MG013, detail `tenant`. Revoked invites count too.
- **Revoked invites.** Revoking does not delete the Auth account that `inviteUserByEmail`
  created. The account stays unconfirmed, as it does for an owner invite.
- **Nothing else.** On this path the service client reads and writes no table. The staff flow
  has no other service-role call. `sendInviteEmail` is called only from `lib/manage/staff.ts`
  and from the platform admin's invite, after their checks. A reviewer checks that rule.

Consequences: the service role key is on one more request path, under the same rules as above.
The staff invite does not go through `adminRpc`, because it is not an admin function. Hosted
Auth's built-in mailer is limited to a few emails an hour (see the README and issue #117).
