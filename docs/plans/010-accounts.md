# Plan 010: accounts and invites (phase 6)

Spec: `docs/specs/010-accounts.md` (approved 2026-12-25). Integration branches:
`feat/010a-account` and `feat/010b-invites`.

## Delivery
- **010a, account:** AC 1–8, 12 and 13 (except the invite parts).
  - My account: profile, password change, theme.
  - Forgot password, with `/auth/confirm` and `/auth/reset`.
  - Demo protections, including the `auth.users` trigger.
  - Mailpit in CI.
- **010b, invites and admin re-auth:** AC 9–11 and the invite e2e.
  - Send and accept invites.
  - The admin functions move behind the service role, which closes #97.
  - The Q-M fixture cleanup and the CI grep check.

010a ships first: 010b needs `/auth/confirm`, the mail setup in CI and the password
form.

## Decisions (N)
- **N1. Demo hashes.**
  - `private.demo_password_hashes (user_id pk, hash)` is filled by `seed_demo_tenant`,
    from one bcrypt hash of the shared demo password.
  - The SQL reset sets `encrypted_password` to that stored hash, with the
    transaction-local flag `app.demo_reset = 'on'` set. It no longer re-hashes on every
    reset.
  - The GoTrue fallback in `lib/demo/reset.ts` (the spec 013 L5 TODO) sends the same
    hash as `password_hash`. The TODO text is updated to say so.
- **N2. Trigger.** `private.guard_demo_password()` is security definer with
  `search_path ''`. The trigger that calls it is
  `before update of encrypted_password on auth.users`, and it allows the change when
  either:
  - the flag is on, or
  - the new value equals the stored hash.

  "Demo-only account" means every membership of the user is in an `is_demo` tenant, and
  the user has at least one membership.
- **N3. Auth emails.**
  - `lib/supabase/mailer.ts` is `server-only`. It creates a Supabase client with the
    anon key and no cookie storage, with `persistSession: false` and
    `flowType: 'implicit'`, for `resetPasswordForEmail` and `signInWithOtp`.
  - `inviteUserByEmail` uses the service client.
  - The email templates live in `supabase/templates/*.html`, referenced from
    `config.toml` (`[auth.email.template.*]`). They link to
    `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=<type>&next=<path>`.
  - The `/auth/confirm` route handler calls `verifyOtp` with the cookie client, then
    redirects to `next` from the allowlist.
- **N4. Proxy.** `/auth/*` passes through untouched on every host, before tenant
  rewriting. A unit test covers it for the root host and for a tenant subdomain.
- **N5. Verify password.** `public.verify_my_password(p text) returns boolean`
  delegates to the private function. Its attempt log is `private.password_checks`, which
  allows 5 attempts per 15 minutes and raises `PW001 too_many_attempts` at the limit.
- **N6. Admin service role (010b).** `lib/admin/admin-rpc.ts` is `server-only`. Its
  `adminRpc(name, args)` requires the `AdminContext` returned by `requireAdminResult()`
  or `requireAdmin()`, adds `p_admin_user_id: ctx.userId`, and calls the service
  client. No other file calls admin RPCs.
- **N7. Theme.** `user_settings.theme` is read in the staff and admin layouts and set as
  `data-theme` on `<html>`, with `system` following `prefers-color-scheme`. The public
  pages are unchanged.

## Tasks
### 010a
- **C1 · db-architect.**
  - Migration: `user_settings`, `update_my_display_name` (refuses demo-only accounts),
    `verify_my_password` with its attempt log, `demo_password_hashes`, the reset
    changes from N1, and the trigger from N2.
  - Seed changes and pgTAP for AC 12 (010a parts).
  - In `config.toml`: the email templates and a higher `email_sent` limit.
- **C2 · backend.**
  - The mailer client.
  - The `/auth/confirm` and `/auth/reset` route handlers and their actions.
  - The forgot-password action, with a neutral answer and nothing sent for demo-only
    accounts.
  - Actions for the account: display name, password change (verify, then `updateUser`,
    then sign out other sessions) and theme.
  - The proxy pass-through for `/auth/*`.
  - The L5 TODO update in `lib/demo/reset.ts`.
- **C3 · frontend.**
  - `/r/[tenant]/account` and `/admin/account`, and a user-chip link to them.
  - Forgot-password pages for tenants and the admin, and the reset page.
  - Theme applied in the layouts.
- **C4 · qa.**
  - Mailpit back in CI: remove it from `SUPABASE_EXCLUDE`. An e2e helper reads mail
    from `localhost:54324`.
  - E2E for AC 13's 010a parts: profile, demo read-only, forgot password in a fresh
    browser context, theme.
- **C5 · docs-writer.** README (accounts, mail locally) and the ROADMAP.

### 010b
- **D1 · db-architect.**
  - Migration: `admin_send_invite` (sets `sent_at`/`expires_at`, limit of 5 per hour),
    `accept_invite(invite_id, display_name)` (with promotion to owner),
    `my_open_invites()`, and owner state taken from the members table.
  - Every admin function moves to `p_admin_user_id` with a service-role-only grant. The
    old signatures are dropped.
  - The catalog test.
  - `public.e2e_drop_tenant` in `seed-fixtures.sql` only, plus a CI grep step.
- **D2 · backend.**
  - `adminRpc`, and every admin action and loader moved onto it.
  - The send-invite action: `inviteUserByEmail`, falling back to `signInWithOtp` on the
    "already registered" error.
  - The `/invite/[id]` page's server side and the accept action.
- **D3 · frontend.** The Send and Resend buttons, the `/invite/[id]` page (set a
  password if new, display name, accept), and open invites on the account page.
- **D4 · qa.** The invite e2e: a new owner, an existing user, and cleanup through
  `e2e_drop_tenant`.
- **D5 · docs-writer.** ADR 0011, "service role behind `requireAdminResult` for admin
  writes", plus the README and ROADMAP (phase 6 done).

## Risks
- **Hosted check.** A trigger on `auth.users` and `update auth.users` from a migration
  must be checked on hosted Supabase before launch (phase 10), with spec 013 L5.
- **Email limits.** Local Supabase limits email sends. C1 raises `email_sent`, and the
  e2e helper waits on Mailpit, not on a timer.
- **PR size.** Each of 010a and 010b may need two PRs: database first, then the rest.
