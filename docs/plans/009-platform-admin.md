# Plan 009: platform admin (phase 5)

Specs: `docs/specs/009-platform-admin.md` (approved), amendment 1 (approved) and
amendment 2 (in review). This plan covers **009b1** now. 009b2 is planned once
amendment 2 is approved. 009a shipped in 003c1.

## Delivery
- **009b1**: the role, admin sign-in, re-auth, the `/admin` gate, the tenant list with
  read-only details, `set_tenant_currency`, e2e on `e2e-format`, and an ADR. Integration
  branch `feat/009b1-platform-admin`.
- **009b2**: amendment 2 (create, update and delete restaurants, owner invites, plan
  assignment, audit).

## Decisions (L)
- **L1. Admin session.**
  - Supabase Auth (email and password) is reused.
  - `adminSignIn` signs in and then requires `private.is_platform_admin()`. A
    non-admin is signed out and gets the same error as a wrong password, so the form
    doesn't reveal who is an admin.
  - The re-auth token is a separate httpOnly cookie, `hm_admin`, scoped to path
    `/admin`, with a 10-minute idle timeout. It is HMAC-signed with a server secret, the
    same way as the `/manage` token in phase 9. If that helper doesn't exist yet, 009b1
    builds it in `lib/auth/reauth-token.ts`, so 006 can reuse it.
  - The secret is a new env var, `REAUTH_TOKEN_SECRET`. It is server-only, and CI gets
    a fixed test value.
  - Leaving `/admin` doesn't revoke the token, because the cookie path already limits
    it. It expires on idle.
- **L2. Gate.**
  - `proxy.ts` handles `/admin` on the root host only:
    - signed out: 307 to `/admin/login`;
    - signed in but not an admin: 403 through the existing access-denied rewrite;
    - no valid re-auth token: 307 to `/admin/reauth`.
  - It reuses the staff gate's canonical path normalisation.
  - `admin.<root>` answers 308 to `<root>/admin`.
  - The proxy's admin check calls one RPC, `public.is_platform_admin()`, a definer
    wrapper with no arguments that returns a boolean for the caller only.
- **L3. Server guard.** `requireAdmin()` (server-only) checks the session, then
  `is_platform_admin()`, then the re-auth token. Every admin page and action calls it.
- **L4. Data.**
  - `private.platform_admins (user_id pk references auth.users on delete cascade)`.
  - The seed adds one admin, `admin@platform.test`, in `seed-fixtures.sql` only, so
    local and CI get it and production doesn't.
  - The README gives the production SQL that adds the first admin.
- **L5. Admin reads.** A definer function, `admin_list_tenants()`, returns name, slug,
  timezone, the money format, plan and `is_demo` for every tenant. It touches no
  operational tables.
- **L6. Currency.** `set_tenant_currency(tenant_id, currency)` follows amendment 1
  point 3:
  - it takes the order-counter lock first;
  - it refuses while an order is open (`open_orders`);
  - it updates `tenants.currency` first, then relabels `menu_items`;
  - it resets the symbol to the ISO code;
  - it is audited from 009b2 on. 009b1 creates `private.admin_audit` early if that is
    cheap.

## Tasks
- **A1 · db-architect.** Migration: `platform_admins`, `is_platform_admin` (private
  and public wrapper), `admin_list_tenants`, `set_tenant_currency`. Fixture seed for
  the admin and the `e2e-format` tenant (one category, two items, one closed RON order).
  pgTAP for spec 009 AC 12 plus amendment 1 point 7. Shared Zod schemas and types.
- **A2 · backend.** Proxy `/admin` gate and the 308 from `admin.<root>`,
  `requireAdmin`, `adminSignIn`, the re-auth token helper and its actions,
  `setTenantCurrency` with `updateTag` on `tenant:<slug>`, `tenant:<id>:menu` and
  `tenants`. Vitest, including the path-normalisation cases.
- **A3 · frontend.** `/admin/login`, `/admin/reauth`, `/admin` (tenant list) and
  `/admin/tenants/[id]` (read-only details plus the currency form with a live preview
  and the warnings). Design tokens, tablet first.
- **A4 · qa.** E2E in the serial project:
  - on `e2e-format`, switching to EUR shows "1.234,50 EUR" on the public menu with
    JSON-LD `priceCurrency` EUR, while the closed RON order still shows RON;
  - a tenant owner gets 403 on `/admin`;
  - signed out redirects to the login page;
  - `/%61dmin` is gated;
  - `admin.<root>` redirects with 308.

  Setup, teardown and each admin test reset `e2e-format` to the seeded format (RON,
  "lei") with the service-role client, as `pos-setup` already does. CI already exports
  `SUPABASE_SERVICE_ROLE_KEY` to the e2e job, so no new env var is needed. The helper
  refuses any Supabase URL that isn't local. The admin UI can't restore "lei", because
  `set_tenant_currency` resets the symbol to the ISO code.
- **A5 · docs-writer.** ADR 0010 "platform role versus tenant roles", the README
  (admin area, first-admin SQL, env var) and the ROADMAP.

## Risks
- **Cookie scope on subdomains.** The admin is served on the root host only. Test the
  308 and the cookie path.
- **PR size.** If 009b1 goes over 50 files, A3 and A4 move to a second PR.

## 009b2 (amendment 2, approved 2026-12-25)

Integration branch `feat/009b2-admin-onboarding`. Spec:
`docs/specs/009-platform-admin-amendment-2.md`, AC 13–20.

### Decisions
- **M1. Functions.** Each function is security definer, with `search_path = ''`, and
  calls `is_platform_admin()` first (`42501`). Each writes one `private.admin_audit` row
  in the same transaction. The functions are:
  - `admin_create_tenant`, `admin_update_tenant` and `admin_delete_tenant`;
  - `admin_invite_owner` and `admin_revoke_invite`;
  - `admin_set_tenant_plan`;
  - `admin_tenant_audit` and `admin_list_invites`.
- **M2. Reserved slugs.** The list lives in one SQL function,
  `private.is_reserved_slug(slug)`. Vitest checks that every reserved host in
  `tenant-host.ts` is also in that list; it is a subset check. `demo` and the `e2e-`
  prefix are in the SQL list only.
- **M3. Plan broadcast.** `private.notify_plan(tenant_id)` sends one plan message on
  `tenant:<id>:plan`. `notify_demo_plan` and `admin_set_tenant_plan` both call it.
  `notify_demo_plan` keeps its 10 s notify window.
- **M4. Empty tenant.** `admin_delete_tenant` locks the tenant row. It checks
  `tenant_members`, accepted invites and `tenant_has_rows`, a private helper that
  probes each tenant-owned table. It deletes the invites, then the tenant, and turns a
  `23503` into `tenant_not_empty`.
- **M5. Public pages of an empty tenant.** The tenant loader exposes `has_menu`: at
  least one available item. When it is false, the public pages render
  `robots: noindex` and the sitemap leaves the tenant out. The cache tag is unchanged,
  because `tenant:<id>:menu` already covers the menu.
- **M6. Over-limit warning.** `admin_plan_usage(tenant_id)` returns the tenant's current
  staff and area counts with the target plans' limits. The form compares them before
  saving.

### Tasks
- **B1 (#92) · db-architect.** The migration for M1–M4 and M6, the `tenant_invites`
  table with RLS (no member policy), and pgTAP `012` for AC 20. Shared schemas.
- **B2 (#93) · backend.** Actions, loaders, M5 and the M2 Vitest test.
- **B3 (#94) · frontend.**
  - The "New restaurant" form.
  - The details page: edit name and timezone, plan with the over-limit warning,
    invites, audit log, delete.
  - List columns, search and paging.
- **B4 (#95) · qa.** The amendment 2 AC 20 e2e: slug `run-<id>`, cleanup through the
  delete action.
- **B5 (#96) · docs-writer.** An ADR 0010 addendum, the README and the ROADMAP.
