# 0002. Tenant resolution by subdomain or path

- Status: Accepted
- Date: 2026-12-18

## Context

Each restaurant is a tenant with its own public page, QR menu, POS and admin area.
Guests should open `bistro.example.com`. The project must also run on
`localhost` with no DNS setup, so the same tenant must also work as
`localhost:3000/r/bistro`.

## Decision

- A tenant comes from a valid single-label subdomain of `ROOT_DOMAIN`
  (`bistro.example.com`) or from the path `/r/<slug>`.
- `apps/web/proxy.ts` rewrites a tenant subdomain request to `/r/<slug>/...`.
  Pages read only `params.tenant`.
- A tenant subdomain never serves `/r/...`. That request gets a 404.
- Reserved names are never tenants: `www`, `dashboard`, `api`, `admin`, `app`.
  The check exists in three places: the DB check constraint, `tenantSlugSchema`
  in `packages/shared`, and the proxy.
- A slug is a DNS label: lowercase letters, digits and hyphens, 2 to 63 characters,
  no leading or trailing hyphen, and no `xx--` prefix (so no `xn--` punycode).
- Path slugs are case-sensitive and are not percent-decoded. Paths are canonicalised
  (repeated slashes, `.` and `..`, percent-encoding) before the `/r` guard runs.
- Unknown slugs get a real 404. The proxy rewrites them to an internal path that
  matches no route (ADR 0004 explains why the status must come from the proxy).
- `/api/*` is never rewritten. Route Handlers take the tenant from a validated
  parameter and a membership check, never from `Host` or `X-Forwarded-Host`.
- Supabase and manage cookies are host-only (no `Domain=`). A session on
  `bistro.example.com` is not sent to `example.com/r/bistro`.
- In production, an unset `ROOT_DOMAIN` turns subdomain resolution off. The path
  form still works. It does not fall back to `localhost`.

## Alternatives considered

- **Path only.** Simple, but the subdomain form is what guests will see on a QR code.
- **Subdomain only.** Needs wildcard DNS for every local test and a cookie on the
  parent domain, which would share sessions between tenants.
- **Tenant id in the URL.** Harder to read, and it exposes internal ids.
- **Trust the `Host` header for tenant identity in Route Handlers and actions.**
  Rejected. A client can send any host.
- **A `Domain=` cookie on the parent domain.** Rejected. A session would be sent to
  every tenant.

## Consequences

- A visitor who switches between the subdomain form and the path form signs in
  again. Both forms are covered by Playwright tests.
- Static-looking paths on a subdomain (`/menu.json`, `/robots.txt`) are not
  rewritten yet. Per-tenant files need the `/r/<slug>/...` form or a matcher change.
  This is deferred to spec 002.
- Tenant lookups are cached in the proxy per instance: 30 seconds for hits, 5 seconds
  for misses. A slug change could take up to 30 seconds to show. Clients cannot
  change a slug, because the column grant allows only `name` and `timezone`.
- **Open:** the 307 redirect to login copies the visitor's `Host` (and
  `X-Forwarded-Proto`) into `Location`. The value is checked only against a plain
  `host[:port]` pattern. It is not yet limited to `ROOT_DOMAIN`. The redirect goes
  back to the same host, so it does not pick a tenant. Restricting it is open
  follow-up #18(b).
- **Open:** unknown-slug lookups are not rate limited yet. That is phase 7.
