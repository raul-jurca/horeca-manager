# 0010. The platform role is separate from tenant roles

- Status: Accepted
- Date: 2026-12-25

## Context

Spec 009 adds a platform operator above the restaurants. It sets a restaurant's currency
now, and creates restaurants and invites owners later (amendment 2). Tenant access rests
on `tenant_members` and RLS ([ADR 0003](0003-rls-multi-tenancy.md)). A tenant member would
get a restaurant owner's policies, and the tenant sign-in signs out non-members.

## Decision

- **Own table, no membership.** `private.platform_admins (user_id)` lists the operators.
  Only a migration, the seed or SQL run by the project owner writes it. It has no client
  grant and RLS with no policy. An admin is not a `tenant_members` row, so no tenant policy
  matches it.
- **Definer functions only.** `private.is_platform_admin()` checks the caller. Each admin
  function is `security definer`, `search_path = ''`, and checks the role first. They read
  `admin_list_tenants()` and write through `set_tenant_currency()`. Neither touches
  operational tables.
- **Root host only.** `/admin` is never under `/r/[tenant]`. `admin.<root>` answers 308 to
  `<root>/admin` from a route handler, because a proxy redirect to the server's own host
  comes out relative and loops. Other hosts get a 404.
- **Three gates, as in [ADR 0009](0009-plans-and-feature-guards.md).**
  1. `proxy.ts` (`gate-admin.ts`): signed out gets 307 to `/admin/login`; signed in but not
     an admin gets 403; no valid re-auth token gets 307 to `/admin/reauth`. It reuses the
     staff gate's path normalisation, so `/%61dmin` and `/admin.rsc` fail closed.
  2. `requireAdmin()` (pages) and `requireAdminResult()` (Server Actions) repeat the checks.
  3. Each SQL function checks `is_platform_admin()` and raises `42501` otherwise.
- **Re-auth token** (`lib/auth/reauth-token-core.ts`). `base64url(payload).base64url(HMAC-SHA256)`,
  payload `{sub, scope, iat, last}`. Cookie `hm_admin` is httpOnly, `SameSite=lax`,
  `Secure` in production, host-only, path `/admin`. Idle timeout 10 minutes, slid by the
  proxy. Absolute cap 8 hours after `iat`. `adminSignIn` issues it straight after the
  password check, since the password was just verified. `/admin/reauth` serves an expired
  token. Scope `admin` now; `manage` is for spec 006. The secret is `REAUTH_TOKEN_SECRET`,
  at least 32 bytes, required in production. Elsewhere a fixed dev value is used if unset.
- **Sign-in.** `adminSignIn` signs in with Supabase Auth, then checks `is_platform_admin()`.
  A non-admin is signed out and gets the same error as a wrong password, so the form does
  not reveal who is an operator.
- **Currency changes.** `set_tenant_currency(tenant, currency)` takes the per-tenant counter
  lock that `pos_open_order` takes, so no order opens between the check and the change. It
  is refused (`open_orders`) while an order is open. It updates `tenants` first, so the
  currency trigger accepts the relabel, then sets `menu_items.currency`. It converts no
  price, never touches `order_lines` (closed orders keep their currency), resets
  `currency_symbol` to the ISO code, and does nothing when the currency is unchanged.
  `enforce_tenant_currency` takes `for share` on the tenant row, so a racing insert waits.
- **Audit.** A currency change writes `private.admin_audit` in the same transaction.
  `tenant_id` has no foreign key, so a row outlives a deleted tenant. No client can read it.

## Alternatives considered

- **Admin as a tenant owner.** Rejected. Every restaurant's orders, payments and
  reservations would open to it through the normal policies.
- **A role flag in Supabase Auth metadata.** Rejected. SQL rules cannot list, audit or
  enforce it with the rest.
- **A separate admin app or Supabase project.** Rejected. It costs more, and the operator
  would log in twice.
- **Admin on an `admin.<root>` host.** Rejected. Cookies and the token would sit on a second
  host. The 308 keeps one host.
- **Reuse the tenant sign-in, or the service role for reads.** Rejected. The first signs out
  non-members. The second puts the service key on a request path
  ([ADR 0003](0003-rls-multi-tenancy.md)).

## Consequences

- An admin cannot read orders, payments, reservations or queue entries. This holds for new
  tenant policies too, because none names the role.
- The owner runs the first admin's SQL (see the README). No screen creates admins.
- Each admin request makes several auth round trips (proxy, then `requireAdmin()`). The area
  has little traffic, so this is accepted.
- A currency change shows to every visitor at once. Prices are never converted, so it cannot
  fix a price.
- Limits:
  - `adminSignIn` has no login rate limit yet. Only Supabase Auth's limit applies. Issue #89
    tracks it.
  - The token holds the user id, not the session id. A token from an earlier sign-in of the
    same admin passes until its idle or 8-hour limit. Binding it to the session is open.

## 2026-12-25: onboarding

Spec 009 amendment 2 (AC 13 to 19) lets the platform admin create restaurants, invite owners,
assign plans and undo an empty restaurant. The functions are in
`supabase/migrations/20261230000000_admin_onboarding.sql`.

- **Admin only (Q-F).** There is no self-serve sign-up or join. Each onboarding function checks
  `is_platform_admin()` first and raises `42501`. A restaurant's own owner gets `42501` too.
- **Create.** `admin_create_tenant` sets `is_demo = false` and the plan the admin picks (no
  default). RON keeps "lei". Any other currency uses its ISO code as the symbol.
- **Update and delete.** `admin_update_tenant` changes the name and timezone, never the slug.
  `admin_delete_tenant` deletes only an empty restaurant. Empty means no members, no accepted
  invite and no rows in any tenant-owned table. The order counter counts only after it has
  issued a number. The demo tenant is never empty.
- **Invites.** `admin_invite_owner` stores a row in `tenant_invites`. The invite is not sent
  and grants no access. Sending and acceptance wait for spec 010 (Q-L). Co-owners are allowed.
  There is one open invite per tenant and email. An expired one is revoked before a new one is
  inserted. Spec 010 must match the signed-in verified email to the invite's email.
- **Plans.** `admin_set_tenant_plan` writes the plan and sends one broadcast through
  `private.notify_plan`, the same path as the demo switch. A downgrade over the limits is
  allowed. Existing staff and areas stay, and only new ones are refused. `admin_plan_usage`
  feeds the warning on the form.
- **Reserved slugs.** One list, `private.is_reserved_slug`. It holds the proxy's reserved hosts
  plus `r`, `auth`, `login`, `demo` and the `e2e-` prefix. A Vitest test checks that the
  proxy's list is a subset of it.
- **Audit.** Each write adds one `private.admin_audit` row in the same transaction. `tenant_id`
  has no foreign key, so a row survives a delete. No client can read the table. `details`
  holds no secrets.
- **Empty restaurants.** Until one menu item is available, the public pages are `noindex` and
  the sitemap leaves the restaurant out.
- **Limits.**
  - The admin SQL functions check `is_platform_admin()` but not the re-auth token. Issue #97
    closes this before spec 010.
  - `adminSignIn` has no rate limit yet. Issue #89 tracks it.
