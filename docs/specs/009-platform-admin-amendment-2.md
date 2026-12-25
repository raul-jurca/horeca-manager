# Spec 009, amendment 2: the platform admin creates restaurants, invites owners and assigns plans

Author: product owner (owner decisions Q-F and Q-H, 2026-12-24/25, drafted by tech lead) · Status: approved (product owner + tech reviewer agents, 2026-12-25) · Amends `docs/specs/009-platform-admin.md` and amendment 1 (both approved)

## Problem

The platform is now a product with plans (spec 013). The owner decided that only the
platform admin creates restaurants and invites their owner, and that there is no
self-serve sign-up or join button anywhere (Q-F). Who assigns plans is pending Q-H. The
product owner's recommendation, applied until the owner answers, is that the platform
admin assigns the plan, with no billing. Spec 009 kept the admin to viewing restaurants
and setting the currency. This amendment adds the three powers that a real onboarding
needs.

## Delivery

Phase 5 ships spec 009b in two PRs:
- **009b1**: spec 009 AC 7–10 and AC 12, with amendment 1: the role, sign-in, the gate,
  the tenant list, `set_tenant_currency`, and the ADR.
- **009b2**: this amendment, AC 13–19.

## Changes to spec 009

1. **Out of scope.** The line "Platform admin powers beyond viewing tenants and setting
   the money format, such as creating or suspending tenants, or billing" becomes:
   - Out of scope: suspending or deleting tenants, billing and payments, impersonating
     a tenant user, and editing a tenant's menu, tables or staff.
   - Also out of scope: renaming a slug after creation.
2. **First admin in production.** The `private.platform_admins` list is written by
   migration or seed only. Production gets its first admin through a documented SQL
   statement run by the project owner in the Supabase SQL editor after deploy. The
   statement looks up the user by email, and the README gives it. No route or UI
   creates admins.

## New acceptance criteria (009b2)

13. **Create a restaurant.**
    - The `/admin` tenant list gets a "New restaurant" form with these fields:
      - name: 1–80 characters;
      - slug: `^[a-z0-9]+(-[a-z0-9]+)*$`, 3–40 characters;
      - timezone: an IANA zone from a fixed list, default `Europe/Bucharest`;
      - currency: ISO 4217, default `RON`;
      - plan: Menu, Service or Full. There is no default; the admin picks one.
    - Reserved slugs are refused. They are `www`, `dashboard`, `api`, `admin` and
      `app` (CLAUDE.md), plus `r`, `auth`, `login` and `demo`, and any slug starting
      with `e2e-`. A slug already taken is refused too. The errors are `slug_reserved`
      and `slug_taken`.
    - The seed inserts its tenants (the demo and the `e2e-*` fixtures) directly, so the
      reserved list doesn't block them.
    - One Vitest test checks that every reserved host in `tenant-host.ts` is also in the
      SQL list in `admin_create_tenant`. It is a subset check, not an equality check:
      `demo` and the `e2e-` prefix are in the SQL list only. `tenant-host.ts` lists the
      hosts the proxy passes through, so adding them there would stop `demo.<root>` and
      `e2e-*.<root>` from resolving.
    - `admin_create_tenant(name, slug, timezone, currency, plan_code)` is security
      definer with `search_path = ''`. It checks `is_platform_admin()`, validates every
      field, and inserts a real tenant (`is_demo = false`).
    - The money display fields of the new tenant follow its currency:
      - RON gets the defaults, "42,00 lei".
      - Any other currency gets the ISO code as its symbol (Q-E), with the other
        defaults.
    - The new restaurant has no members, menu, tables or hours.
      - Its public page shows the name and "The menu is coming soon".
      - Until it has at least one available menu item, it is left out of the sitemap,
        and its public pages are `noindex`.
    - Saving refreshes the `tenants` cache tag, so the proxy resolves the new slug
      within its cache window.
14. **Invite the owner.**
    - A restaurant's detail page has "Invite owner", with an email field.
    - `admin_invite_owner(tenant_id, email)` inserts a row in the new `tenant_invites`
      table.
      - The row holds `tenant_id`, `email` (lower-cased), `role` ('owner' here),
        `invited_by`, `created_at`, `sent_at`, `expires_at`, `accepted_at` and
        `revoked_at`.
      - `sent_at` and `expires_at` stay null until spec 010 sends the invite. Sending
        sets `expires_at` = `sent_at` + 7 days.
      - **One open invite per tenant and email.** This is a partial unique index on
        `(tenant_id, email) where accepted_at is null and revoked_at is null`.
        `now()` can't be used in an index predicate, so expiry is not part of it.
      - **Re-inviting after expiry.** `admin_invite_owner` first revokes an expired open
        row for the same tenant and email, then inserts the new one.
    - **Co-owners are allowed.** "Invite owner" works whether or not the restaurant
      already has an owner. A restaurant may have more than one owner, as spec 001's
      roles already allow.
    - The detail page lists the restaurant's invites with their state. The states are:
      - "Open, not sent yet", with no expiry, until 010;
      - "Open, expires <date>" after 010 sends it;
      - Accepted;
      - Expired;
      - Revoked.
    - The admin can revoke an open invite. They can also re-issue one, which revokes the
      old row and creates a new one.
    - **Sending and accepting (Q-L, decided).** Sending the invite email and accepting
      the invite (setting a password and joining as owner) belong to spec 010, accounts,
      which is phase 6. Phase 5 only stores and lists invites.
      - Phase 6 also brings back the local mail catcher for CI e2e.
      - No real restaurant goes live before launch (phase 10), so nothing is lost.
    - An invite never grants access by itself. Only the acceptance in 010 creates the
      `tenant_members` row.
      - Recorded for 010: acceptance requires the signed-in user's verified email to
        match the invite's email.
15. **Assign the plan.**
    - A restaurant's detail page shows its plan, with a "Change plan" select.
    - `admin_set_tenant_plan(tenant_id, plan_code)` checks `is_platform_admin()` and
      updates `tenants.plan_code`.
    - It then sends one plan broadcast through the same path as the demo switch:
      `private.notify_plan(tenant_id)`, which `notify_demo_plan` also uses after a
      refactor. Open `/pos` and `/manage` screens therefore refresh, as in spec 013.
    - The server action refreshes the same cache tags as the demo switch.
    - **Order of effects.** `realtime.send` runs inside the transaction and is delivered
      after commit, so the broadcast can arrive before `updateTag` runs.
      - This doesn't break spec 013's ordering rule. Staff pages read the plan fresh
        (013 AC 11), and public pages follow within the cache window.
    - **Downgrade over limits.** Downgrading below the restaurant's current usage is
      allowed. Existing staff and areas are kept, and only new ones are refused (spec 013,
      PL002). Before saving, the form lists every limit the new plan would exceed.
    - The demo tenant's plan can also be set here. Its visitors can switch it again.
16. **Undo a restaurant created by mistake.**
    - `admin_delete_tenant(tenant_id)` deletes a restaurant only while it is empty.
      Otherwise it is refused with `tenant_not_empty`.
    - **Empty** means: no members, no accepted invite, and no rows in any tenant-owned
      table other than `tenant_invites`. Areas, tables, hours and the order counter all
      count.
    - The function deletes the invites, then the tenant. If the delete hits a
      foreign-key error (`23503`), it raises `tenant_not_empty` instead.
    - The delete is audited. The audit row survives it, because `admin_audit.tenant_id`
      has no foreign key and `details` keeps the slug and name.
    - The action refreshes the `tenants` cache tag, and the slug becomes free again.
    - Deleting a restaurant that has data stays out of scope.
17. **Edit the name and timezone.** The detail page edits a restaurant's name and
    timezone after creation, through `admin_update_tenant(tenant_id, name, timezone)`,
    which is audited. The slug can't be changed.
18. **Tenant list.**
    - The list adds these columns: plan, a "Demo" label, owner state, and created date.
    - Owner state is one of: "Has owner", "Invite open", or "No owner".
    - The list has a search by name or slug.
    - It shows 50 rows per page, oldest first.
19. **Audit log.**
    - Every admin write appends a row to `private.admin_audit`. The writes are:
      currency, create, update, delete, invite, revoke and plan.
    - Each row holds `admin_user_id`, `action`, `tenant_id`, `at` and `details` (jsonb,
      with no secrets and no passwords).
    - The row is written in the same transaction as the change.
    - Clients can't read the log. The restaurant's detail page shows its last 20 entries
      through a definer function, `admin_tenant_audit(tenant_id)`.
20. **Tests.**
    - **pgTAP:**
      - every new function refuses non-admins with `42501`, including the tenant's own
        owner;
      - reserved and taken slugs are refused;
      - a new tenant has no members and is not a demo;
      - its money format follows its currency;
      - there is one open invite per tenant and email;
      - an unsent invite never shows as Expired, and an expired invite can be re-issued;
      - deleting an empty tenant succeeds, deleting a non-empty one is refused with
        `tenant_not_empty`, and a non-admin gets `42501`;
      - a tenant with only one area or one table is refused with `tenant_not_empty`;
      - the audit row survives a delete;
      - an invite gives no access to tenant data;
      - a plan change sends exactly one broadcast;
      - every write leaves one audit row;
      - `tenant_invites` and `admin_audit` have no client grants;
      - tenants are isolated from each other.
    - **E2E**, in the serial project, using a slug unique to the run: `run-<run id>`.
      It can't start with `e2e-`, because `admin_create_tenant` refuses that prefix with
      `slug_reserved`.
      - the admin creates a restaurant on the Menu plan, and its public page returns 200
        with "The menu is coming soon";
      - the admin changes its plan to Service, and its detail page shows the plan and
        an audit row;
      - an invite is listed as Open, and after revoking it shows Revoked;
      - an owner of another restaurant opening `/admin/tenants/new` gets 403.
      - **Cleanup.** The test deletes its own restaurant with the admin delete action
        (AC 16), which also tests that action.
        - There is no service-role teardown. CI's e2e job exports exactly 3 env vars,
          which is the reason spec 003 dropped the database-URL cleanup.
        - A run that fails before the delete leaves one restaurant behind. It has a
          slug unique to that run. CI starts from a fresh database, and locally
          `pnpm db:reset` clears it.

## Data

| Entity | Change | Read | Write |
| --- | --- | --- | --- |
| `tenants` | none (new rows only) | as today | `admin_create_tenant`, `admin_update_tenant`, `admin_set_tenant_plan`, `set_tenant_currency` (platform admin) |
| `tenants` (delete) | `admin_delete_tenant` (empty restaurants only) | — | platform admin |
| `tenant_invites` | new: `id`, `tenant_id`, `email`, `role`, `invited_by`, `created_at`, `sent_at`, `expires_at`, `accepted_at`, `revoked_at`; partial unique index on `(tenant_id, email)` where not accepted and not revoked | platform admin through definer functions; 010 adds the invitee's read for acceptance | `admin_invite_owner`, `admin_revoke_invite`; 010 sets `sent_at`, `expires_at` and `accepted_at` |
| `private.admin_audit` | new: `id`, `admin_user_id`, `action`, `tenant_id` (no foreign key, so rows survive a delete), `at`, `details` | `admin_tenant_audit` (platform admin) | admin functions only |

`tenant_invites` is a tenant-owned table, so it gets `tenant_id`, RLS enabled, no policy
for tenant members in phase 5, and the pgTAP isolation test that CLAUDE.md requires.

## Open questions

- **Q-H (owner, pending).** Applied here as recommended: the platform admin assigns
  plans, with no billing.
- **Q-L (decided by the product owner, 2026-12-25).** The invite email and its
  acceptance wait for spec 010, phase 6. Phase 5 stores and lists invites only.
