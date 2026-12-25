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
