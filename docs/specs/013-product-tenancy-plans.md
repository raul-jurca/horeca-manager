# Spec 013: product tenancy, the demo tenant and subscription plans

Author: product owner (owner direction 2026-12-25; Q-I and Q-J approved), drafted by tech lead from `docs/plans/product-plan-2026-12-25.md` §1, §3 and §4 · Status: approved (product owner + tech reviewer agents, 2026-12-25)
Phase 4 (see `docs/ROADMAP.md`)

## Problem

Horeca Manager becomes a real multi-tenant product with one demo restaurant inside it.
Today, demo behaviour is switched on for the whole app by an environment variable,
`DEMO_MODE`. It covers one-click logins, the banner and the nightly reset. Every tenant
can use every feature.

From now on:
- the demo is one tenant;
- each restaurant has a subscription plan that decides which features it can use;
- the plans are enforced in the database, on the server and in the proxy.

Visitors to the demo can switch the demo tenant's plan and see the guards change live.

## Users

- **Real restaurant staff** (owner, manager, waiter, host): they use what their plan
  includes, and see "Not in your plan" for the rest.
- **Demo visitors**: they sign in to the demo restaurant with one click, and can switch
  its plan.
- **Guests**: public pages show only what the restaurant's plan includes.
- **Who assigns a real tenant's plan** is pending Q-H (expected: the platform admin, in
  phase 5). Tenants are created only by the platform admin (Q-F). This spec builds no writer for real tenants.

## Acceptance criteria

### A. The demo tenant replaces `DEMO_MODE`
1. **`tenants.is_demo`** is a boolean, `not null`, default `false`. It is readable by anon
   and authenticated through the column grants. Only migrations and the seed write it.
   - The seed marks `bistro` as the demo tenant.
   - `barul-vechi` becomes a normal test tenant, with seeded passwords and no one-click
     logins.
2. **`DEMO_MODE` is removed** from the code, `.env.example`, CI and the docs. Every check
   reads the tenant instead:
   - `lib/auth/demo.ts` becomes `isDemoTenant(tenant)`;
   - the login page and actions, and `DemoBanner`, change the same way.

   A grep for `DEMO_MODE` in `apps/`, `packages/`, `e2e/` and `.github/` finds nothing.
3. **One-click logins** (waiter, manager, kitchen, host) appear only:
   - on the demo tenant's login page;
   - on the platform landing page, as "Try the demo", which links to the demo tenant.

   The demo login action refuses any tenant that isn't `is_demo`, on the server.
4. **The demo banner** ("Demo restaurant, data resets every night") shows only on the
   demo tenant's public and staff pages.
5. **Demo accounts are locked.** A member of the demo tenant cannot change their
   password, email or display name. Phase 6 builds those screens; this spec adds the
   server-side guard `assertNotDemoAccount()`, plus a Vitest test.
6. **The demo reset** is a security-definer function, `private.reset_demo_tenant(tenant_id)`,
   with a server entry point that is not exposed to clients.
   - It refuses to run unless the target tenant has `is_demo = true`.
   - It deletes the tenant's orders, order lines, payments and `payment_lines`, and
     clears `private.demo_plan_changes`.
   - It restores, as seeded:
     - the plan (Full);
     - the order counter;
     - `menu_items.available`;
     - the money display fields;
     - the members' display names;
     - the demo accounts' passwords.
   - Before 013a merges, the plan checks that the function's owner can update
     `auth.users` on hosted Supabase. If it can't, the password restore moves to the
     server entry point, which uses the service role in a `server-only` file.
   - **Rule for later phases.** Every later phase that adds tenant data (reservations,
     queue, guest requests, the notification outbox) extends `reset_demo_tenant` and its
     pgTAP. Its spec says so.
   - Phase 10 schedules it nightly. This spec builds and tests it.
   - **Sample floor** (product owner decision, 2026-12-25; built in 013b). The reset
     reseeds a small fixed set of sample orders through a single SQL function,
     `private.seed_demo_orders(tenant_id)`, which `seed.sql` also calls.
     - The set is about 4 open orders:
       - one table seated, with lines sent;
       - one table with food Ready (Attention);
       - one table with the bill partly paid, by an `items` payment (amendment 4);
       - one stool, if the area has a bar.

       Every other table is Free.
     - Times are relative to the reset ("sent 12 minutes ago"), and order numbers
       continue from the restored counter.
     - Two resets give the same rows. pgTAP compares them, and checks that other tenants
       are untouched.
     - On Menu, the sample orders are locked and unreadable. On Service or Full, they
       show unchanged.
     - E2E never relies on the sample orders and never changes them.
     - The sample orders hold no guest personal data.
   - **Full restore** (product owner decision, 2026-12-25). The reset restores the demo
     restaurant as seeded, with the same ids, before it reseeds the sample floor. That
     covers the menu (names, descriptions, categories and availability), the tables,
     the areas, the map elements, the hours and the profile. pgTAP proves that an edited
     menu item, a deleted table and a changed hour all come back, and that other tenants
     are untouched. A visitor's edits stay visible until the next reset; that is an
     accepted limit of the demo, recorded in the ADR.
   - pgTAP proves it refuses a tenant that isn't the demo, and that it leaves other
     tenants' rows untouched.

### B. Plans and features are data
7. **Reference tables.** Both are seeded, readable by `authenticated` and `anon`, and have
   no client writes:
   - `plans (code, name, sort_order)`;
   - `plan_features (plan_code, feature, max_staff, max_areas)`.

   Tiers and limits are data, so changing them later is a migration or seed edit, not a
   code change.
8. **The approved tiers (Q-I):**

   | Feature key | Feature | Menu (free) | Service | Full |
   | --- | --- | --- | --- | --- |
   | `public_page` | Public page, QR menu, menu QR codes (002) | ✓ | ✓ | ✓ |
   | `menu_admin` | Menu, hours, profile and money display admin (006) | ✓ | ✓ | ✓ |
   | `pos` | Table map, orders, bills, splits, tips, orders list, sold-out switch (003) | — | ✓ | ✓ |
   | `kds` | Kitchen and bar display (003b), kitchen role | — | ✓ | ✓ |
   | `tables_admin` | 2D map editor (006) | — | ✓ | ✓ |
   | `stats_basic` | Today's numbers (006) | — | ✓ | ✓ |
   | `pos_extras` | Move an order, staff search (011) | — | ✓ | ✓ |
   | `reservations` | Bookings (004) | — | — | ✓ |
   | `queue` | Queue (005) | — | — | ✓ |
   | `guest_requests` | Call the waiter, ask for the bill (008) | — | — | ✓ |
   | `stats_full` | Week and month stats (006) | — | — | ✓ |
   | `floor_extras` | Join tables, Hot and Cold stations, 3D map (011) | — | — | ✓ |
   | Limits | `max_staff` / `max_areas` | 3 / 1 | 15 / 3 | unlimited (null) |

   Login, accounts and every language are available on every plan, with no feature key.
   The feature keys are listed once, in `packages/shared/src/plans.ts`.
9. **`tenants.plan_code`** is `not null` and references `plans`.
   - The default for new tenants is `menu`.
   - The migration puts existing tenants on `full`, so a database that already has data
     doesn't lock its POS.
   - The seed puts the demo tenant and the test tenants on their plans.
   - It is readable by anon and authenticated through the column grants.
   - In this spec only `set_demo_plan` (demo tenant) writes it. Who writes it for real
     tenants is pending Q-H (expected: the platform admin, in phase 5).

### C. Guards in three places
10. **Database.**
    - `private.tenant_has_feature(tenant_id, feature)` and
      `private.tenant_limit(tenant_id, limit)`. Both are security definer, stable, and
      set `search_path = ''`.
    - **One guard helper for write functions.** `private.pos_require_role(tenant, roles)`
      becomes `pos_require_role(tenant, roles, feature text default 'pos')`. It checks the
      role and the feature, and raises `feature_not_in_plan` when the feature is missing.
      - Every `pos_*` function and `set_menu_item_available` already call it, so they
        check `pos`.
      - The station functions pass `'kds'`: `pos_set_ticket_status`, `pos_bump_ticket`,
        `pos_unbump_ticket`, and `pos_set_line_status` for the station transitions.
      - Functions that 003c and later amendments redefine with `create or replace` keep
        the guard, because they keep calling the helper.
      - A pgTAP catalog test proves that every public `pos_%` function raises
        `feature_not_in_plan` for a member of `e2e-menu`.
      - To make that test meaningful, every gated function calls the guard first, before
        it validates input or looks up rows. `set_menu_item_available` and any other
        function that looks something up first are reordered in 013a. The test can then
        call each function with dummy arguments.
    - **Read policies.** RLS read policies add the feature check, wrapped in `select` so
      it runs once per query:
      - `orders` and `order_lines`: `pos` or `kds`, because a plan with only `kds` still
        shows tickets;
      - `payments` and `payment_lines`: `pos` only.

      While a feature is locked, its data can't be read through the API. pgTAP covers a
      plan with `kds` only, using a test plan in the pgTAP fixtures.
    - **Realtime.** The `realtime.messages` policy checks `pos` or `kds` for `:orders`
      topics. Its topic regex is extended to accept `tenant:<id>:plan` for members.
      - Realtime authorizes when a client joins, so a client that already joined keeps
        receiving events until `router.refresh()` unmounts it. That is harmless, and the
        ADR records it.
    - **Limits.** `max_staff` and `max_areas` are stored and readable now. They are
      enforced in the functions that add staff or areas, which come in phases 5 and 9.
      Those specs must call `tenant_limit`.
11. **Server. The plan is always read fresh.**
    - `requireFeature(slug, feature)` runs in every gated layout, page and Server Action,
      next to `requireMember`.
    - The proxy gate maps staff routes to features: `/pos` needs `pos`, and `/pos/kitchen`
      and `/pos/bar` need `kds`. It extends `STAFF_AREAS` with a `feature` field.
    - On staff routes, the proxy and `requireFeature` read `plan_code` and its features
      at request time, uncached. They are joined into the gate's existing per-request
      membership query, as one RPC. They are never read from `lookupTenantId`'s 30-second
      cache or from the `"use cache"` tenant loader, which serve public pages only.
    - After `set_demo_plan` commits, the next proxy request, layout render and Server
      Action all see the new plan.
    - A `feature_not_in_plan` error from an action already in flight shows "Not in your
      plan (Service)", through the shared error contract.
    - A locked staff route renders a "Not in your plan" page with status 403. The page
      names the lowest plan that includes the feature, and has a link back.
12. **Public routes.** A public route whose feature is locked returns 404, and its links
    disappear from the public page.
    - Public routes read the plan through the cached tenant loader, refreshed by
      `updateTag`, and through the proxy's tenant cache.
    - They therefore follow a change within the proxy cache's lifetime, at most 30 seconds
      per server instance. The promise of about 2 seconds applies to signed-in staff
      pages.
    - None exists yet. 004, 005 and 008 must follow this rule.
    - `public_page` is on every plan, so 002's routes keep working.
13. **UI.** Navigation hides locked sections, and the locked page shows the plan that
    unlocks them. The UI never replaces the guards.
14. **Downgrades never delete data.** On a lower plan, the locked data stays in the
    database, unreadable while locked. After an upgrade it is back exactly as it was. Open
    orders stay open, and locked.

### D. The demo plan dropdown (Q-J)
15. **Where and who.** The dropdown is in the demo banner, on the demo tenant's staff
    pages, for any signed-in member of the demo tenant. Real tenants never render it, and
    guests who aren't signed in don't see it.
16. **What it does.** A choice calls `set_demo_plan(tenant_id, plan_code)`:
    - The function is security definer. It checks that the tenant is `is_demo` and that
      the caller is a member.
    - It allows at most one change per 5 seconds per tenant, atomically:
      `insert into private.demo_plan_changes … on conflict (tenant_id) do update set
      changed_at = now() where changed_at < now() - interval '5 seconds' returning`.
      - When no row is returned, the change is refused with `demo_plan_rate_limited`.
      - The dropdown then shows "Wait a moment before switching again".
    - It updates `tenants.plan_code`.
    - Order matters. The Server Action runs `set_demo_plan`, then calls `updateTag` on the
      tenant's public cache tags, and only then broadcasts `{plan_code}` on the private
      topic `tenant:<id>:plan`. Clients therefore never refresh into stale data.
    - **Who sends the broadcast.** `public.notify_demo_plan(tenant_id)` is security
      definer, with execute for `authenticated`. It checks `is_demo` and membership, then
      calls `realtime.send(…, private => true)`. The action calls it after `updateTag`.
      - This keeps the service role out of request paths.
      - `realtime.messages` still has no insert policy.
      - pgTAP proves that a non-member, or a member of a real tenant, cannot call it.
17. **Live refresh.** Every signed-in client of the tenant listens on `tenant:<id>:plan`,
    through the existing channel hook. The listener is mounted in the `/pos` and
    `/manage` layouts. On a message, it calls `router.refresh()`, within
    about 2 seconds on every device. Navigation, locked pages and buttons all follow the
    new plan.
18. **The nightly reset** puts the demo tenant back on Full (AC 6).

### E. Retrofitting phases 2 and 3
19. **Feature map for routes already built:**
    - the public page, menu and item pages: `public_page`;
    - `/manage/qr`: `menu_admin`;
    - `/pos` and its order screens: `pos`;
    - `/pos/kitchen` and `/pos/bar`: `kds`;
    - `/pos/orders`, when 003c ships: `pos`.

    The 003 functions get the database checks from AC 10.
20. **Phase 3 work that merges after this spec** must use `requireFeature` and the
    database checks for any new route or function. The tech lead checks this when it
    merges main into the 003c branches.

### F. Tests
21. **pgTAP:**
    - a Menu tenant's `pos_open_order` fails with `feature_not_in_plan`;
    - a Menu tenant's orders are unreadable, and readable again after switching to
      Service, unchanged;
    - `set_demo_plan`:
      - succeeds for a demo member;
      - fails for a non-member, for a member of a real tenant, and on a real tenant;
      - a second call within 5 seconds is rate limited;
    - `reset_demo_tenant` refuses a tenant that isn't the demo;
    - `plans`, `plan_features` and `plan_code` can't be written by clients;
    - the realtime `:plan` topic is readable by members only.
22. **Vitest:**
    - `requireFeature`;
    - the route-to-feature map;
    - the lowest plan that includes a feature;
    - `isDemoTenant`;
    - the dropdown's rate-limit message.
23. **Playwright** uses dedicated test tenants with fixed plans, so no test depends on the
    demo tenant's plan:
    - `e2e-menu` on Menu: `/pos` is 403 "Not in your plan (Service)", and `/pos/kitchen`
      is 403.
    - `e2e-service` on Service: `/pos` works.
    - The demo dropdown runs in the serial project, against the demo tenant:
      - two contexts are signed in to `/pos`;
      - one picks Menu, and both show "Not in your plan" within about 2 seconds;
      - a `/pos` action from the second context, started before its refresh (adding a
        line), is refused with "Not in your plan", not just hidden;
      - picking Full brings back the same open orders.
      - The test restores Full in a `finally`.
    - A real tenant's login page has no one-click buttons. The demo tenant's login page
      has them.
    - The existing e2e moves off `DEMO_MODE` and signs in with email and password, except
      the demo-login tests. The barul-vechi tests move from `demoLogin` to `emailLogin`.
    - Every test on bistro's staff routes runs in the serial `pos` project, together with
      the dropdown test, with `workers: 1` for that project's files.
    - **Seed split.** The seed is split into a demo and production seed (the demo tenant,
      plans) and test fixtures (`barul-vechi`, `e2e-menu`, `e2e-service`, `e2e-format`).
      Only local runs and CI load the fixtures, so a real deployment's sitemap and admin
      list never show test tenants.
    - **How data reaches production.** A production `db push` runs no seed.
      - `plans` and `plan_features` are inserted by the migration as reference data.
      - The demo tenant, its members and its demo data are created by the reset entry
        point (AC 6) in its first run. It works as an idempotent "create or reset", and
        is run once by hand after deploy, then nightly.
24. **ADR:** an ADR records the plans and feature guards (data, database, server and proxy
    layers) and replacing `DEMO_MODE` with `is_demo`.

## Out of scope

- Billing and payments for plans (Stripe stays a non-goal).
- Assigning plans to real tenants. Who does it is pending Q-H (expected: the platform
  admin, in phase 5).
- Self-serve sign-up: none. Restaurants join only through the platform admin (Q-F, owner
  2026-12-25).
- Organizations above restaurants (Q-G).
- Gating languages.
- Enforcing staff and area limits. Those come with the screens that add staff or areas.

## Data

| Entity | Change | Read | Write |
| --- | --- | --- | --- |
| `tenants` | + `is_demo boolean not null default false`, + `plan_code text not null default 'menu' references plans` | anon, authenticated (column grants) | `is_demo`: migration and seed. `plan_code`: `set_demo_plan` (demo tenant only). The writer for real tenants is pending Q-H (expected: the platform admin, in phase 5) |
| `plans` | new: `code` (pk), `name`, `sort_order` | anon, authenticated | migration and seed |
| `plan_features` | new: `plan_code`, `feature`, `max_staff int null`, `max_areas int null`, pk (`plan_code`, `feature`) | anon, authenticated | migration and seed |
| `private.demo_plan_changes` | new: `tenant_id` (pk), `changed_at` | none | `set_demo_plan` |
| `orders`, `order_lines` | read policies add `pos` or `kds` | members while the plan has `pos` or `kds` | unchanged (`pos_require_role` checks the feature) |
| `payments`, `payment_lines` | read policies add `pos` | members while the plan has `pos` | unchanged |

New error codes: `feature_not_in_plan` (`PL001`), `limit_reached` (`PL002`),
`demo_plan_rate_limited` (`PL003`) and `not_demo_tenant` (`PL004`). They are mapped in
the shared error contract, alongside the POS codes.

## Delivery and size

The rough size is 45–60 files, so it ships as two PRs, each leaving `main` green:
- **013a, data and guards:** the migration (plans, `is_demo`, `plan_code`, the feature
  checks in functions and policies, `set_demo_plan`, `reset_demo_tenant`), the seed,
  pgTAP, shared types and keys, `requireFeature`, the proxy map and the "Not in your
  plan" page.
- **013b, demo:** replacing `DEMO_MODE`, the banner and dropdown, the live refresh, the e2e
  migration and the test tenants, and the ADR and README.

Recount of 013b, about 30–40 files:
- auth actions, the login page and the banner (about 5);
- the `/pos` and `/manage` layouts and the plan listener (about 4);
- `.env.example`, `ci.yml` and `README` (3), and the ADR (1);
- the Playwright config and helpers (3), and 8–10 e2e specs;
- the seed split (2–3).

If 013b goes over 50 files, the e2e migration becomes a third PR, 013c.

## Open questions

- None blocking.
- Still pending, but affecting later phases only: Q-G and Q-H (organization levels, and
  who assigns plans).
