# Spec 010: accounts and invites

Author: product owner (Q-C, recommended scope; Q-L decided 2026-12-25), drafted by the tech lead · Status: approved (product owner + tech reviewer agents, 2026-12-25)
Phase 6 (`docs/ROADMAP.md`). Builds on spec 001 (auth), spec 013 (the demo tenant) and spec 009 amendment 2 (invites).

## Problem

Staff can sign in but cannot manage their own account. A forgotten password has no way
back. Phase 5 lets the platform admin store owner invites but cannot send them, so a new
restaurant can never get its first owner. This spec adds "My account" and completes the
invite flow end to end.

## User stories

- As a **staff member**, I open "My account" from my name in the header. I can:
  - see my email;
  - change my display name for this restaurant;
  - change my password;
  - choose a light, dark or system theme.
- As a **user who forgot their password**, I ask for a reset email on the login page and
  set a new password from its link.
- As a **platform admin**, I send an owner invite. The invitee gets an email, sets a
  password if they are new, and lands in the restaurant as its owner.
- As a **visitor of the demo**, I can use the demo accounts. I can't change their
  password or lock other visitors out.

## Acceptance criteria

### My account
1. **Page.**
   - `/r/[tenant]/account` is the account page for every signed-in member. It works on
     the path and on the subdomain.
   - `/admin/account` is the same page for platform admins.
   - The user chip in the staff header links to the page.
   - No plan feature is needed for it.
2. **Profile.**
   - The email is shown read-only.
   - The display name can be changed, from 1 to 40 characters. It is stored per tenant in
     `tenant_members.display_name`, and only the current tenant's row changes.
   - After saving, these show the new name on the next render: the header, new tickets,
     the orders list and the bill.
3. **Password change.**
   - The form asks for the current password and the new one twice. The new password has
     at least 10 characters and must differ from the current one.
   - The current password is checked without creating a second session.
     - `private.verify_my_password(p)` is security definer. It compares
       `extensions.crypt(p, encrypted_password)` for `auth.uid()`.
     - It is exposed as a public RPC to `authenticated` only.
     - It allows 5 attempts per user per 15 minutes, because the Auth login limit
       doesn't apply here.
     - A wrong password records the attempt and returns false. It never raises for a
       wrong password, because raising would roll back the attempt row and the limit
       would never count. It raises only when the limit is reached.
   - The server then calls `updateUser({ password })` and
     `signOut({ scope: 'others' })`.
     - `signInWithPassword` is not used: it would create a second session and overwrite
       the cookies.
   - A wrong current password is refused with the same message as a wrong login.
4. **Settings.**
   - The new table `user_settings` has `user_id` as primary key, references
     `auth.users`, and holds `theme` ('system', 'light' or 'dark', default 'system').
   - RLS lets a user read and write only their own row.
   - Staff and admin pages set `data-theme` from the setting. With 'system' they follow
     `prefers-color-scheme`.
   - Phase 13 (multi-language) adds the display language here.

### Forgot password
5. **Request.**
   - The tenant login page and `/admin/login` link to "Forgot password".
   - The form asks for an email and always answers "If an account exists, we sent a
     link". This never reveals whether the account exists.
   - The server sends the reset email from a Supabase client with no cookie storage, so
     the link works in any browser. See AC 9a.
6. **Set a new password.**
   - `/auth/reset` takes the recovery session from the link and asks for the new password
     twice, with the same rules as AC 3.
   - After saving, the user is signed in and sent to their restaurant's `/pos`, or to
     `/admin` for an admin. A user who belongs to several restaurants picks one.
   - A link that is expired or already used shows "This link has expired" with a way to
     ask again.

### Demo accounts
7. **Protected passwords and profile.** This follows spec 013 AC 5: demo members can't
   change their password, email or display name.
   - On the account page of an account that belongs only to the demo tenant:
     - the password change is disabled, with the note "Demo accounts share one
       password";
     - the display name field is disabled, with the note "Demo accounts share one
       profile".
   - The server refuses both changes (`assertNotDemoAccount`), and
     `update_my_display_name` refuses them too.
   - Forgot password sends nothing for these accounts, with the same neutral answer.
   - **Trigger.** A trigger refuses a password change for these accounts even when it is
     called straight against Supabase Auth from the browser.
     - It is `before update of encrypted_password` on `auth.users`.
     - Its function lives in `private`, is security definer and has `search_path ''`.
       None of our objects are created in the `auth` schema.
     - It allows two kinds of change, which cover both paths of the nightly reset:
       - a change made while the transaction-local flag that
         `private.reset_demo_tenant` sets is on (the SQL path);
       - a change whose new `encrypted_password` equals the seeded hash kept in a
         private table (the GoTrue admin API path, spec 013 L5).
     - GoTrue re-hashes a plain password with a new salt, so that hash would never match.
       The GoTrue path of the reset therefore sends the seeded hash as `password_hash`
       through `updateUserById`, never the plain password.
   - **Order of checks.** Our UI and server refuse the change before it reaches Supabase
     Auth, because GoTrue turns a trigger error into a generic 500.
   - **Hosted check.** Before merge, check on hosted Supabase that the migration role may
     create a trigger on `auth.users`. This is the same check as spec 013 AC 6.
   - pgTAP proves:
     - the direct change is refused;
     - both reset paths still work;
     - a display name change on a demo-only account is refused.
8. **The nightly reset** still restores demo names and passwords, as a safety net.

### Invites (spec 009 amendment 2, completed here)
9. **Send.**
   - The admin's tenant page gets "Send" on an invite that is "Open, not sent yet", and
     "Resend" on an open invite that was sent.
   - Sending sets `sent_at` and `expires_at` (`sent_at` + 7 days), and writes an audit
     row.
   - The server first calls `auth.admin.inviteUserByEmail`.
     - If the email is already registered, that call returns its "already registered"
       error code.
     - On that error, the server sends a sign-in link with `signInWithOtp` instead,
       with `shouldCreateUser: false`.
     - There is no separate lookup of the user.
   - Both emails lead to `/invite/<invite id>`, through AC 9a.
   - Both are Supabase Auth emails. They go through the project's Auth SMTP: the local
     mail catcher in development and CI, and the production provider at launch (phase 10,
     Q-D).
   - Admin sends are limited to 5 per invite per hour.
9a. **Email links work in any browser.**
   - The `@supabase/ssr` client uses PKCE and stores the code verifier in the caller's
     cookies. A link sent from the server with that client works only in the browser
     that asked for it: for an invite, that is the admin's browser.
   - So the server sends every auth email (reset, invite and sign-in link) from a client
     with **no cookie storage**.
   - The email templates link to
     `/auth/confirm?token_hash=...&type=...&next=...`. The templates are set in
     `supabase/config.toml` now, and in the hosted settings at launch.
   - The templates use `{{ .SiteURL }}/auth/confirm`.
   - The proxy leaves `/auth/*` untouched on every host, including tenant subdomains. It
     never rewrites them to `/r/<slug>/...`.
   - The route calls `verifyOtp`, then redirects to `next`. `next` must be a relative
     path from an allowlist (`/invite/<uuid>` or `/auth/reset`). Anything else falls back
     to `/`.
10. **Accept.**
    - `/invite/<id>` requires a signed-in user whose verified email equals the invite's
      email. The comparison ignores case.
    - The invite must be open, sent and not expired.
    - A new user first sets a password, with the AC 3 rules.
    - **Display name.** The new owner types a display name when accepting. The field is
      prefilled with "Owner".
    - "Accept" calls `accept_invite(invite_id, display_name)`. In one transaction, this
      security definer function:
      - checks the caller's verified email;
      - checks the invite's state;
      - locks the invite row;
      - inserts the `tenant_members` row with role `owner`;
      - sets `accepted_at`;
      - writes an audit row.
    - **Existing members.** If the invitee is already a member of the tenant:
      - an owner stays as they are, and the invite is marked accepted;
      - any other role is promoted to owner in the same transaction, with an audit row.

      There is never a second membership row.
    - The admin list's owner state comes from an owner row in `tenant_members`, not from
      `accepted_at`.
    - **Refusals.** A mismatched email, or an invite that was revoked, expired or already
      accepted, is refused with a clear page and grants nothing.
    - **From the account page.** The signed-in user's account page lists their open
      invites, so an existing user can also accept from there.
    - **Concurrent delete.** An accept that runs at the same time as `admin_delete_tenant`
      ends in `23503`, which is already mapped to `tenant_not_empty`.
11. **Re-auth for admin writes (closes #97, Q-N decided).**
    - **Who may call.** `execute` on every `admin_*` function and on
      `set_tenant_currency` is revoked from `public`, `anon` and `authenticated`, and
      granted to `service_role` only.
    - **New signatures.** Each function takes `p_admin_user_id` and checks
      `private.is_platform_admin(p_admin_user_id)`, a new overload.
      - The migration **drops** the old signatures, so no overloads remain.
    - **Where the admin id comes from.** Admin Server Actions and loaders call these
      functions through the `server-only` service client
      (`lib/supabase/service.ts`).
      - They call only after `requireAdminResult()` or `requireAdmin()`, which have
        checked the session, the admin role and the re-auth token.
      - `p_admin_user_id` is always the user id from `auth.getUser()` inside that
        guard. It is never taken from input.
    - **ADR.** The service role is used only behind `requireAdminResult()`, in
      `server-only` files.
      - This narrows the CLAUDE.md rule rather than reversing it.
      - It is the only service-role use for actions a user triggers.
      - No new env var: `SUPABASE_SERVICE_ROLE_KEY` is already one of CI's three
        exported variables.
    - pgTAP:
      - an admin session calling any `admin_*` function directly gets `42501`;
      - a catalog test proves that no public function named `admin_%` or
        `set_tenant_currency` is executable by `anon` or `authenticated`.

### Tests
12. **pgTAP:**
    - `user_settings` isolation;
    - `verify_my_password` and its attempt limit;
    - the demo trigger and both reset paths;
    - `accept_invite`: an email mismatch, the states, an existing member, no double
      membership, a waiter accepting an owner invite becoming owner with still one row,
      and an accepted invite never re-usable;
    - grants, as in AC 11;
    - the absence of the Q-M fixture function from production is checked in CI, not in
      pgTAP. `supabase test db` runs with the fixtures already seeded, so a CI step
      checks with grep that `e2e_drop_tenant` appears nowhere in
      `supabase/migrations`.
13. **E2E.**
    - **Mail in CI.** Mailpit is removed from `SUPABASE_EXCLUDE` in `ci.yml`, and the
      e2e reads messages from its HTTP API on `localhost:54324`. No env var is needed.
    - **Email rate limit.** `[auth.rate_limit] email_sent` in `supabase/config.toml` is
      raised enough for a full run. One run sends at least 4 auth emails: a reset, an
      invite, a sign-in link and a resend.
    - **Profile.** A waiter of a non-demo fixture tenant changes their display name, and
      the header shows it. Their password change with a wrong current password is
      refused.
    - **Demo account.** Its display name and password are read-only, and forgot password
      sends nothing.
    - **Forgot password** for a real fixture account: the email arrives, the link works
      in a fresh browser context, it sets a new password, and sign-in works. The test
      restores the fixture password afterwards.
    - **New owner.** The admin creates a `run-` restaurant, invites a new email and sends
      the invite.
      - The invitee opens the link in a fresh browser context, sets a password, types a
        display name and accepts.
      - They land on the owner's home page, `/r/<slug>/manage`, the same rule as sign-in (Q-O, decided 2026-12-25).
      - The admin's list shows "Has owner".
    - **Existing user.** An existing user accepts from their account page.
    - **Cleanup.** The test restaurant is removed at the end through the Q-M fixture
      function.
    - **Theme.** The theme setting switches `data-theme`.

## Out of scope

- Deleting an account.
- Changing the email.
- Two-factor authentication.
- Avatars.
- Self-serve sign-up (Q-F).
- Inviting roles other than owner. Staff invites by owners and managers come in spec
  006, phase 9.

## Data

| Entity | Change | Read | Write |
| --- | --- | --- | --- |
| `user_settings` | new: `user_id` pk, `theme` | own row | own row |
| `tenant_members` | none | as today | the own `display_name` through `update_my_display_name(tenant_id, name)`; `accept_invite` inserts |
| `tenant_invites` | uses `sent_at` and `expires_at` | the invitee, through `my_open_invites()` (definer, matching the verified email) | `admin_send_invite`, `accept_invite` |
| `auth.users` | trigger `before update of encrypted_password`, function in `private`: demo-only accounts can't change their password except through the reset paths | — | — |
| `private.demo_password_hashes` | new: the seeded hash per demo account, for the trigger | definer only | migration and seed |
| `private.password_checks` | new: attempt log for `verify_my_password` | definer only | `verify_my_password` |
| admin functions | old signatures dropped; new ones take `p_admin_user_id`; `execute` for `service_role` only | — | — |
| `public.e2e_drop_tenant(slug)` | **fixture only**, created in `seed-fixtures.sql`, never in migrations; `execute` for `service_role` only; refuses slugs without `run-` and any demo tenant | — | e2e cleanup |

## Decisions

- **Q-N, decided 2026-12-25.** Admin writes use the service role behind
  `requireAdminResult()`, as AC 11 describes.
- **Q-M, decided 2026-12-25.** The e2e cleanup is a fixture-only function:
  - It is `public.e2e_drop_tenant(slug)`, in `public` because `private` isn't exposed
    through PostgREST.
  - It is created only in `supabase/seed-fixtures.sql`, so it never exists in
    production.
  - `execute` is revoked from `public`, `anon` and `authenticated`, and granted to
    `service_role`.
  - It refuses slugs without the `run-` prefix and any demo tenant.
  - It deletes the tenant's rows in foreign-key order.
  - The e2e already has the service-role key.
