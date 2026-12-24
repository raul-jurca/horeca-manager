# Plan 013: product tenancy, the demo tenant and subscription plans

Spec: `docs/specs/013-product-tenancy-plans.md` (approved 2026-12-25) · Phase 4 · Tech lead

## Delivery

| PR | Branch | Tasks | Content |
| --- | --- | --- | --- |
| 013a | `feat/013a-plans-guards` | P1, P2, P3 | Plans data, `is_demo`, `plan_code`, guards in the database, server and proxy, the "Not in your plan" page, `set_demo_plan`, `notify_demo_plan`, `reset_demo_tenant` |
| 013b | `feat/013b-demo-tenant` | P4, P5, P6 | `DEMO_MODE` removed, demo logins and banner per tenant, the plan dropdown and live refresh, the seed split, the e2e move, ADR and README |

013a lands first. It leaves `DEMO_MODE` in place, so `main` stays green. 013b removes
`DEMO_MODE`.

## Decisions

- **L1, the guard helper.** `private.pos_require_role(tenant, roles)` is replaced with a
  three-argument form, `(tenant, roles, feature text default 'pos')`. The migration drops
  the two-argument function and creates the new one. Two-argument calls then resolve to
  the default.
  - The station functions are recreated with `'kds'`.
  - Every gated function calls the guard first, before it validates input or looks up
    rows (spec AC 10). `set_menu_item_available` is reordered.
  - Functions that 003b and 003c recreate keep calling the helper, so they keep the
    guard.
- **L2, one RPC for the gate.** The proxy and `requireMember` already make one
  membership call per request. It becomes `private.member_context(tenant_id)` (or an
  extension of the existing lookup), which also returns `plan_code` and the feature
  keys. It is never cached (spec AC 11).
- **L3, error codes.** `PL001` `feature_not_in_plan`, `PL002` `limit_reached`, `PL003`
  `demo_plan_rate_limited` and `PL004` `not_demo_tenant`. They are mapped in the shared
  error contract next to POS01–POS10. In actions, `feature_not_in_plan` shows "Not in
  your plan (<lowest plan>)".
- **L4, migrations and production data.** `plans` and `plan_features` are migration data.
  Existing tenants migrate to `full`. The demo tenant reaches production through the
  idempotent reset entry point (spec AC 6, AC 23), which runs once by hand after deploy.
- **L5, password restore.** Before 013a merges, P1 checks on a hosted-like setup whether
  `postgres`, as the function owner, can update `auth.users`. If it can't, P3's
  `server-only` entry point restores passwords with the service role. That is the only
  service-role use, and it is in a job, not a request path.
  - Decision (2026-12-25): keep this fallback ready in 013b, and verify on the hosted
    project at deploy (phase 10).
- **L8, the sample floor.** `private.seed_demo_orders` is built in P4 (013b). Its
  partly-paid order needs 003c1's `payment_lines`, so P4 runs after 003c1 merges.
- **L6, merge order with phase 3.** 003b and 003c may merge before or after 013a.
  - Whichever lands second merges `main` and resolves the migration order. A migration
    that recreates a `pos_*` function must keep the helper call.
  - The tech lead checks every `create or replace function public.pos_` in later diffs
    for the guard call.
- **L7, the local database.** One agent at a time uses `pnpm db:reset`. The tech lead
  decides the order.

## Tasks

### P1 (#66) · db-architect · plans data, demo flag, guards in the database (013a)
- **Migration:**
  - `plans`, `plan_features` (seeded in the migration), `tenants.is_demo` and
    `tenants.plan_code` (default `menu`; existing tenants become `full`);
  - column grants;
  - `private.tenant_has_feature`, `private.tenant_limit` and `private.member_context`;
  - the three-argument `pos_require_role` (L1), with the station functions passing
    `'kds'`;
  - read policies: `orders` and `order_lines` accept `pos` or `kds`; `payments` and
    `payment_lines` (if present) accept `pos`;
  - the `realtime.messages` policy: `pos` or `kds` for `:orders`, plus members on
    `:plan`;
  - `set_demo_plan` with the atomic rate limit, `notify_demo_plan`, and
    `private.demo_plan_changes`;
  - `private.reset_demo_tenant`.
- **Seed:** `bistro` has `is_demo`. Fixtures for the test tenants `e2e-menu` (Menu) and
  `e2e-service` (Service), plus a kds-only test plan in the pgTAP fixtures.
- **pgTAP:** every case in spec AC 21, plus the catalog test over `pos_%`.
- **Shared:** `pnpm db:types`; `packages/shared/src/plans.ts` with the feature keys,
  limits and lowest-plan helper; the error codes.

### P2 (#67) · backend · server and proxy guards (013a)
- `requireFeature(slug, feature)` and the `member_context` reader (L2).
- `STAFF_AREAS` gets a `feature` field: `/pos` needs `pos`, `/pos/kitchen` and `/pos/bar`
  need `kds`, `/manage/qr` needs `menu_admin`.
- The proxy answers 403 for a locked feature.
- Every gated layout, page and Server Action calls `requireFeature`.
- `set_demo_plan` action: `set_demo_plan`, then `updateTag`, then `notify_demo_plan`.
- Mapping for `PL001`–`PL004`.
- Vitest tests.

### P3 (#68) · frontend · "Not in your plan" page (013a)
- A 403 page for locked staff routes. It names the lowest plan and links back.
- Navigation hides locked sections.
- Copy in `lib/copy/plans.ts`.
- Component tests.

### P4 (#69) · backend + frontend · the demo tenant replaces `DEMO_MODE` (013b)
- `isDemoTenant`. One-click logins only on the demo tenant's login page and in "Try the
  demo"; the server refuses them for any other tenant.
- The banner per tenant, and `assertNotDemoAccount`.
- `DEMO_MODE` removed from code, `.env.example`, CI and docs.
- The reset entry point (`server-only`).

### P5 (#70) · frontend · the plan dropdown and live refresh (013b)
- The dropdown in the demo banner on staff pages, with the rate-limit message.
- A `tenant:<id>:plan` listener in the `/pos` and `/manage` layouts, which calls
  `router.refresh()` on a message.

### P6 (#71) · qa · e2e (013b)
- The seed split (demo and production seed, plus test fixtures).
- Tests move to `emailLogin`; bistro staff tests are serial.
- `e2e-menu` and `e2e-service` route checks.
- The demo dropdown test, with an in-flight action refused.
- Demo-login visibility.

### P7 (#72) · docs-writer · ADR and README (013b)
- An ADR on plans and guards, the demo tenant, and join-time Realtime authorization.
- README: "a multi-tenant product with a demo restaurant".
