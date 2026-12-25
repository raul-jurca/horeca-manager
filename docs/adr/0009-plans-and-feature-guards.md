# 0009. Plans and feature guards

- Status: Accepted
- Date: 2026-12-25

## Context

Restaurants have one of three plans: Menu, Service or Full (spec 013). The plan decides
which features a restaurant can use. Tiers may change after launch. A locked feature must
not leak its data through any path, and a plan change must show on staff pages within
seconds. The demo visitor switches plans live ([ADR 0008](0008-demo-tenant.md)).

## Decision

- **Plans are data.** `plans` (code, name, sort order) and `plan_features` (plan, feature,
  limits) are migration data. Clients can read them and cannot write them.
  `tenants.plan_code` points at a plan. The feature keys are checked in the database and
  listed once, in `packages/shared/src/plans.ts`. A tier change is a data change, not a
  code change.
- **Three guard layers.** Each layer reads the same plan.
  1. **Proxy.** `gateTenantRequest` maps each staff route to its feature. A locked route
     is rewritten to `/r/<slug>/not-in-plan/<feature>` with status 403. The feature is a
     path segment, not a query string. A route handler behind a rewrite sees the original
     URL, so a rewritten `?feature=` was lost and the page answered 404.
     A Server Action POST (`Next-Action` header) skips only this feature rewrite, so the
     action's own guard returns the "Not in your plan" result instead of unparseable 403
     HTML. The header is client-controlled and grants nothing: the auth and role gates still
     run, and every action re-checks membership, role and feature on the server.
  2. **Server.** `requireFeature` runs in every gated layout, page and route handler.
     `requireFeatureResult` is for Server Actions. It returns the locked feature as a
     value, so an action already in flight can show "Not in your plan (Service)".
  3. **Database.** `private.tenant_has_feature` guards the read policies of orders, order
     lines, payments and payment lines, and the Realtime policy. `pos_require_role` takes
     the feature as an argument and runs before a function validates input or looks up rows.

  All three are needed. Only the proxy can set a status before the page streams
  ([ADR 0002](0002-tenant-resolution.md), [ADR 0004](0004-cache-components.md)). The
  database covers direct API calls that never reach the app.
- **One plan read per request.** `public.member_context(tenant_id)` returns the caller's
  role, display name, plan code and feature keys in one call. The proxy and `requireMember`
  both use it. It is never cached: not the 30 s tenant-id cache and not a `"use cache"`
  loader. Those serve public pages only.
- **Demo plan switch.** `set_demo_plan` checks membership and `is_demo`, and allows one
  change per 5 seconds per tenant (an atomic upsert on `private.demo_plan_changes`; a
  refused change raises `demo_plan_rate_limited`, PL003). The Server Action then drops the
  tenant's cache tags, and only then calls `notify_demo_plan`. That broadcasts
  `{plan_code}` on `tenant:<id>:plan`. Clients never refresh into stale data. The service
  role stays out of the request path.
- **Live refresh.** The `/pos` and `/manage` layouts mount a plan listener that calls
  `router.refresh()` on a message. The guards then check the next action.
- **No-JS switch on the locked page.** The demo's locked page has a plain form that posts
  to the not-in-plan route handler. A route handler has no built-in CSRF protection, so
  the handler requires an Origin that matches the Host. The tenant comes from the route.
  The handler checks membership and `is_demo`, runs the same switch, and answers 303 to a
  same-tenant return path.
- **Join-time Realtime authorization.** Realtime checks the policy when a client joins. A
  joined client keeps receiving until it rejoins. This is harmless: the message carries
  only the plan code, and the server checks every guard again. The listener also refreshes
  after a reconnect.

## Alternatives considered

- **Feature flags in environment variables.** Rejected. One deployment serves many
  restaurants, so it cannot hold a plan for each one.
- **Plans as code constants.** Rejected. A tier change would need a deploy, and the
  database could not enforce it.
- **Guards in the app only.** Rejected. The anon key reaches Postgres through the API.
- **Guards in the database only.** Rejected. The database cannot set the HTTP status of a
  page, and the locked page needs 403.
- **Plan in the proxy's tenant cache.** Rejected for staff pages: a change could take 30 s
  to show.
- **Service-role broadcast, or client polling.** Rejected. The first puts the service key
  on a request path. The second is slower and reads more.

## Consequences

- Downgrades never delete data. A locked feature's rows stay in the database and can't be
  read while locked. After an upgrade they are back as they were.
- The demo rate limit is per tenant, 5 s. One visitor can block the next one for up to
  5 seconds. This is accepted for a demo.
- Staff pages follow a plan change within about 2 s. Public pages follow it within 30 s
  per server instance (spec AC 12).
- The UI hides locked navigation, but the guards decide access.
- A new feature is data plus guards: the migration and its plan rows, the key in
  `packages/shared`, a guard in each function or policy that uses it, and the proxy map.
  Each part gets a test.
- `max_staff` and `max_areas` are stored now. Phases 5 and 9 enforce them through
  `private.tenant_limit`.
