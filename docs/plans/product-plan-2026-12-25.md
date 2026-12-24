# Product plan 2026-12-25: a real product, a demo tenant, and subscription plans

Author: product owner agent · For: tech lead (drafts the specs) · Status: plan, not a spec
Supersedes: the phase order in `product-plan-2026-12-24.md`. Its requirement blocks D2–D6
still apply, except where this plan says otherwise.

## The owner's direction (2026-12-25)

> "This platform will not be built in demo mode anymore, it will be built as a fully
> functional product. With a demo organization/restaurant. The demo organization should
> also include an optional dropdown that allows the person who goes through the demo to
> select the subscription plans, and the specific permissions and guards will be updated
> instantly and the page refreshes for all logged-in users."

### What this means

- **The product.** Horeca Manager is a real multi-tenant product, with real restaurants,
  real accounts and real data.
- **The demo.** The demo is one tenant inside it, marked as the demo tenant.
- **Plans.** Subscription plans decide which features each tenant may use. The checks run
  on the server and in the database.
- **Unchanged non-goals.** Fiscal receipts, printers, Twilio/SMS and real payments (Stripe)
  stay out until the owner lifts them (Q-A, Q-H).

---

## 1. What changes from "demo mode"

The `DEMO_MODE` environment flag goes away. A tenant column, `tenants.is_demo`, replaces
it. Every demo behaviour applies to that tenant only.

| Assumption today | From now on |
| --- | --- |
| `DEMO_MODE=true` switches demo behaviour for the whole app (`lib/auth/demo.ts`, `DemoBanner`, CI env) | **Changes.** It becomes `tenants.is_demo`. Every check reads the tenant, not an environment variable. The variable is removed in phase 4 |
| One-click logins (waiter, manager) on every tenant's login page | **Stays, for the demo tenant only.** The buttons show on the demo tenant's login page and on the platform landing page ("Try the demo"). Real tenants' login pages never show them |
| The demo banner "data resets every night" on every page | **Stays, for the demo tenant only**, on its public pages and staff pages. It also hosts the plan dropdown (§4) |
| "All data is fictional" (README, seed) | **Changes.** Only the demo tenant's data is fictional. Real tenants hold real data, and guest names, phones and emails are personal data (§2, legal flags) |
| Shared demo users (`manager@`, `waiter@`, `kitchen@`, host) | **Stays.** They are members of the demo tenant only. A demo user cannot change its password, its email or its display name |
| The nightly reset of "the data" | **Changes.** It resets **only the demo tenant(s)**: orders, payments, reservations, queue, the plan, money settings, counters and demo account passwords. It refuses to run if its target tenant is not `is_demo`. It never touches real tenants |
| The platform admin's one-click demo button (spec 009 AC 11) | **Removed.** The platform admin is a real privileged role, so there is no one-click login and no demo admin. Visitors never reach `/admin` |
| "No forgot password in the shared demo" (Q10) | **Changes.** Forgot password and password change exist for every real account (phase "accounts", now before launch). They are disabled only for the demo tenant's accounts |
| Q-D "demo emails to an outbox" | **Re-worded.** Real tenants send real email. The demo tenant's notifications go to a visible outbox and are never really sent. This also keeps the public demo booking form from becoming a spam relay |
| E2E: `DEMO_MODE=true` in CI, tests use the demo logins on `bistro` and `barul-vechi` | **Changes.** The seed has the demo tenant (`bistro`, `is_demo`), and `barul-vechi` becomes a normal test tenant with seeded passwords. E2E signs in with plain email and password; only the demo-login tests use the demo buttons. Tests that need a fixed plan use their own test tenants, never the demo tenant, whose plan visitors can change |
| README: "portfolio project, all data fictional" | **Changes.** It becomes "a multi-tenant product with a demo restaurant". It is still a public portfolio repo. Production-architecture notes stay |
| Rate limiting "in demo mode" | **Changes.** It covers every public form of every tenant (phase "launch") |

---

## 2. What a real product needs (scope decisions and owner questions)

| Need | Decision or recommendation | Owner question |
| --- | --- | --- |
| How a restaurant gets an account | **Recommend:** the platform admin creates the tenant (name, slug, timezone, currency, plan) and invites its owner by email. There is no self-serve sign-up yet, which avoids abuse and billing questions. Self-serve can come later | Q-F |
| Organization above restaurants | **Recommend:** one level for now: organization = restaurant = tenant. Every table already scopes by `tenant_id`, so a parent `organizations` table can be added later without touching tenant data. The demo is "the demo restaurant" | Q-G |
| Who sets a real tenant's plan, and billing | **Recommend:** the platform admin assigns the plan by hand in `/admin`. There is no in-app billing, and Stripe stays a non-goal (README "production architecture" describes it) | Q-H |
| Plan tiers and contents | §3; the names and contents need confirming | Q-I |
| Transactional email (auth emails, notifications) | Needed for invites, forgot password and booking emails. Supabase's built-in mail is not for production, so this needs an SMTP or email provider. That is a new dependency, with a one-line reason in its PR | Q-D |
| **Legal and privacy (flag only)** | Real guest data (names, phones, emails in bookings and the queue) needs: terms of service, a privacy policy, a data retention period, deletion and export on request, and a cookie notice. **Not designed here.** The owner must supply or approve the texts and the retention rule before real tenants go live (phase "launch") | Q-K |

---

## 3. Subscription plans: model and guards

### Model

- `plans` (code, name, sort order) and `plan_features` (plan code, feature key, limits)
  are reference data: seeded, and read by members. Clients cannot write them.
- `tenants.plan_code` holds each tenant's current plan. It is written only through
  functions: the platform admin for real tenants, and the demo function for the demo
  tenant (§4).
- **Feature keys** map to the roadmap features (table below). There are two limits:
  `max_staff` (active members) and `max_areas`.

### Proposed tiers

Q-I: the names and contents need the owner's confirmation.

| Feature key | Roadmap feature | **Menu** (free) | **Service** | **Full** |
| --- | --- | --- | --- | --- |
| `public_page` | Public page, QR menu, menu QR codes (002) | ✓ | ✓ | ✓ |
| `menu_admin` | Menu, hours and profile admin, money display (006) | ✓ | ✓ | ✓ |
| `pos` | Table map, orders, bills, split, tips, open orders list, sold-out switch (003) | — | ✓ | ✓ |
| `kds` | Kitchen and bar display (003b), kitchen role | — | ✓ | ✓ |
| `tables_admin` | 2D map editor (006) | — | ✓ | ✓ |
| `stats_basic` | Today's numbers (006) | — | ✓ | ✓ |
| `reservations` | Online booking, staff screen, notifications (004) | — | — | ✓ |
| `queue` | Queue, public queue screen, Web Push (005) | — | — | ✓ |
| `guest_requests` | Call the waiter and ask for the bill (008) | — | — | ✓ |
| `stats_full` | Week and month stats (006) | — | — | ✓ |
| `floor_extras` | Join tables, Hot and Cold stations, 3D map (011) | — | — | ✓ |
| `pos_extras` | Move an order, staff search (011) | — | ✓ | ✓ |
| Limits | `max_staff` / `max_areas` | 3 / 1 | 15 / 3 | unlimited |

These are not gated: multi-language (012), accounts, and login. Language is accessibility,
not a paid feature. The recommendation is that every plan gets every language.

### Guards: enforced in three places, never only in the UI

1. **Database.** `private.tenant_has_feature(tenant_id, feature)`, security definer with
   `search_path = ''`.
   - Every write function of a gated feature checks it. For example, `pos_open_order`
     checks `pos`, and the bump function checks `kds`. A missing feature raises a fixed
     error (`feature_not_in_plan`, SQLSTATE `POS11` or a new class).
   - RLS read policies on gated tables (`orders`, `order_lines`, `payments`,
     `reservations`, `queue_entries`, …) add the same check. A locked feature's data is
     unreadable through the API, not just hidden.
2. **Server.**
   - `requireFeature(slug, feature)` runs in every gated layout and Server Action, next to
     `requireMember`.
   - The proxy maps staff routes to features (an extension of `STAFF_AREAS`). A locked
     route renders a "Not in your plan" page with status 403, naming the plan that unlocks
     it.
   - Public gated routes, such as the booking page or the queue join page, return 404 when
     the feature is locked, and their links disappear from the public page.
3. **UI.** Navigation hides locked sections, and locked features show the plan that
   includes them. The UI is a convenience, never the guard.

### Acceptance (applies to every phase from now on)

1. Given a tenant on Menu, when a waiter opens `/pos`, then the response is 403 "Not in
   your plan (Service)". Calling `pos_open_order` directly fails with
   `feature_not_in_plan` (pgTAP).
2. Given a tenant on Service, when anyone opens its booking page, then it is 404, and the
   public page shows no "Reserve" button.
3. Given a tenant on Menu with 3 active staff, when a manager invites a fourth, then the
   invite is refused with the limit named.
4. Given a downgrade, then **no data is deleted.** The locked features' data is kept,
   unreadable while locked, and back exactly as it was after an upgrade. Open orders stay
   open and locked.
5. Given every later spec (004 onward), then it names its feature key and includes the
   guard tests above for its own routes and functions.

---

## 4. The demo tenant's plan dropdown

- **Where.** In the demo banner, on the demo tenant's staff pages (`/pos`, `/manage`). It
  shows only when `tenants.is_demo` is true. Real tenants never see it.
- **Who.** **Recommend: any signed-in member of the demo tenant**, which in practice is
  every visitor who used a one-click login. Public guests who aren't signed in don't see it
  (Q-J).
- **What happens:**
  - A choice calls `set_demo_plan(plan_code)`. It is security definer, checks `is_demo`
    and membership, and is rate limited to one change per 5 seconds per tenant, so visitors
    can't make the plan flap.
  - It updates `tenants.plan_code`, so every guard reads the new plan on the very next
    request.
  - It broadcasts on the private topic `tenant:<id>:plan`. Every signed-in client of that
    tenant runs a router refresh within about 2 seconds. Navigation, locked pages and
    buttons update on all devices.
  - It refreshes the tenant's public cache tags, so the public page's Reserve and queue
    links follow the plan.
- **Data a lower plan can't use:** kept, locked and unreadable while locked (§3,
  acceptance point 4). Switching back shows it again unchanged.
- **Nightly reset:** the demo plan resets to **Full**, so the next visitor first sees
  everything.
- **Acceptance:**
  1. Given two demo users on `/pos`, when one picks Menu, then within about 2 seconds both
     see the "Not in your plan" page, and the `/pos` actions fail on the server.
  2. Given Menu, when Full is picked again, then the open orders are exactly as before.
  3. Given a real tenant, then the dropdown is absent, and calling `set_demo_plan` fails
     (pgTAP).
  4. Given two changes within 5 seconds, then the second is refused with a clear message.

---

## 5. Updated phase order

Spec numbers are identifiers; the **Phase** column gives the order. No spec is renamed: new
specs take the next free numbers, and multi-language (`012-i18n`) stays last under the
owner's rule.

| Phase | Spec | Scope | Status |
| --- | --- | --- | --- |
| 3 | `003-pos.md` + amendments 1–4 (+ 009a in 003c1) | POS, station display, bills, tips on every method | In flight; **no redirection** |
| 4 | `013-product-tenancy-plans.md` (**new**) | `is_demo` replaces `DEMO_MODE`; plans, features and guards; mapping phases 002 and 003 to plans (retrofit guards in their functions, policies and routes); the demo dropdown with live refresh; the nightly reset scoped to the demo tenant; e2e moves off `DEMO_MODE` | New phase |
| 5 | `009-platform-admin.md` (approved; **amend and move up**) | Platform admin: create tenants, invite the owner, assign the plan, set the currency; tenant list and details; **no demo admin button** | Amendment to approved 009 |
| 6 | `010-accounts.md` (**moved up**) | My account: profile, password change, forgot password (all real accounts; disabled for demo accounts), user settings (holds the language later); accepting an invite | Not yet drafted |
| 7 | `004-reservations.md` | As before, plus D6 (phone required; email notifications; demo outbox); feature `reservations` | Not yet drafted |
| 8 | `005-queue.md` | As before (Q-B); feature `queue` | Not yet drafted |
| 9 | `006-manage.md` | Re-auth, menu, tables (2D editor), staff (with `max_staff`), stats, kitchen role, money display settings; features `menu_admin`, `tables_admin`, `stats_*` | Not yet drafted |
| 10 | `007-pwa-demo-launch.md` | PWA and offline queue, demo-tenant nightly reset (built in 4, scheduled here), rate limiting on every public form, production email, legal pages (Q-K), deploy, README | Not yet drafted |
| 11 | `008-guest-requests.md` | As before; feature `guest_requests` | Not yet drafted |
| 12 | `011-floor-and-pos-extras.md` | D3 and D4 from the 2026-12-24 plan; features `pos_extras`, `floor_extras` | Not yet drafted |
| 13 | `012-i18n.md` | Multi-language. **Always the last phase** | Not yet drafted |

### Why this order

- **Plans first (4).** Every later feature needs its guard, and phases 002 and 003 must be
  mapped while they are fresh. Building 004–008 first would mean retrofitting every one of
  them.
- **Platform admin next (5).** Real tenants can't exist without someone creating them and
  assigning a plan.
- **Accounts (6).** Invited owners need to accept an invite, set a password and reset a
  forgotten one before any real restaurant can use the product.
- **The rest keeps its relative order.** Launch (10) comes after the features restaurants
  need on day one. Guest requests, the extras and i18n follow, and i18n is last.

## 6. Changes to work in flight (phase 3)

| Work | Change | Why |
| --- | --- | --- |
| 003a part 2, 003b, 003c1, 003c2 | **None.** They keep using today's `DEMO_MODE` logins and have no plan guards | Phase 4 retrofits the guards and replaces `DEMO_MODE` in one place. Changing phase 3 now would redirect three PRs for no user benefit, because nothing ships to real tenants before phase 5 |
| Spec 009 (approved) | An amendment: currency only (2026-12-24 plan §2), **plus** tenant creation, owner invite and plan assignment; remove the demo admin (AC 11); the platform admin no longer owns the money display | It moves to phase 5 |
| 009a in 003c1 | None (the 2026-12-24 plan's AC 5 wording still applies) | — |
| Amendment 4 tip change (2026-12-24 plan D2) | Unchanged | — |
| Roadmap change of 2026-12-24 | Replaced by the phase table above. The "always last" rule is kept word for word | Docs only |

## 7. Owner questions (replaces the open list Q-A to Q-E)

See the worker report for the one-line versions:
- Q-A phone and SMS;
- Q-B queue phone;
- Q-C accounts;
- Q-D email;
- Q-E currency symbol;
- Q-F onboarding;
- Q-G organization levels;
- Q-H billing;
- Q-I plan tiers;
- Q-J who uses the demo dropdown;
- Q-K legal texts and retention.
