# 0003. Row-Level Security for multi-tenancy, with checks in the app

- Status: Accepted
- Date: 2026-12-18

## Context

Many restaurants share one Postgres database. A single missing `where tenant_id = ...`
must not leak one restaurant's rows to another. The browser holds the public anon
key, so the database must enforce the rules even when the app code does not.

## Decision

Database (migrations in `supabase/migrations/`):

- Every tenant-owned table has `tenant_id uuid not null references tenants(id)`, an
  index that starts with `tenant_id`, and `created_at` and `updated_at`.
- RLS is enabled on every table.
- Policies call two helpers in the non-exposed `private` schema:
  `private.is_member(tenant_id)` and `private.has_role(tenant_id, roles[])`. Both are
  `security definer`, `stable`, with `search_path = ''`. They read `tenant_members`
  without recursing into its own policies.
- Default privileges for `anon` and `authenticated` are revoked on new objects in
  `public`. Each grant is explicit.
- Column-level grants: anonymous users can read only `id, slug, name, timezone` from
  `tenants`. Clients can update only `name` and `timezone`. Keys and `created_at`
  are immutable for clients.
- Composite foreign keys `(tenant_id, x_id)` stop a row from pointing at another
  tenant's area or category.
- Public read: the tenant's public columns, menu categories and menu items.
  Members read areas, tables and membership. Only `owner` and `manager` write the
  floor plan and the menu. Phase 1 has no client writes to `tenant_members`.
- `TRUNCATE` is revoked from clients.
- pgTAP tests in `supabase/tests/` prove that anonymous users, members of another
  tenant and waiters cannot read or write what they should not.

App (defence in depth):

- `apps/web/proxy.ts` answers before any page streams (`lib/routing/gate-tenant.ts`):
  404 for an unknown tenant, 307 to login for a signed-out visitor on a staff area,
  403 for a non-member or wrong role. Staff areas and their roles are in
  `lib/domain/staff-areas.ts` (`STAFF_AREAS`).
- `requireMember` (`lib/auth/require-member.ts`) runs in every staff layout and
  before every private data access. The proxy does not replace it.
- Staff pages must not prerender private content. They read private data at request
  time with the user's RLS-bound client.
- Every `"use server"` action calls `requireMember` itself. The proxy does not cover
  actions.
- A new top-level staff area (for example `/kds`) needs an entry in `STAFF_AREAS`
  and its own guarded layout.
- The service role key is not used anywhere in the app today.

## Alternatives considered

- **Checks in application code only.** Every query filters by `tenant_id`. One
  forgotten filter leaks data, and nothing catches it.
- **One database or one schema per tenant.** Strong separation, but migrations run
  once per tenant and the Free plan does not cover that load.
- **Service role in request paths with manual filters.** Bypasses RLS. Rejected for
  request paths.

## Consequences

- Every new table needs a pgTAP isolation test and explicit grants in the same
  migration. Migrations are the only way to change the schema.
- `security definer` helpers run with the owner's rights. They live in a private
  schema, have a fixed `search_path`, and are granted only to `authenticated`.
- Layout guards alone do not protect a page's static output. That is why staff pages
  must read private data at request time (see ADR 0004).
- Column grants mean a new column on `tenants` or on the menu needs a grant change.
  Menu queries still use `select("*")` in `get-menu.ts`. The plan defers narrowing
  it to spec 002, before any private menu column exists.
