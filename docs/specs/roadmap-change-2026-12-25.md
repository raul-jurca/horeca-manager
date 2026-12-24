# Roadmap change 2026-12-25: full product with plans, and the new phase order

Author: product owner (drafted by tech lead from `docs/plans/product-plan-2026-12-25.md` §5) · Status: approved (product owner + tech reviewer agents, 2026-12-25)
Amends the approved roadmap change of 2026-12-24 and the roadmap section of spec 009. The
D2–D6 blocks of `docs/plans/product-plan-2026-12-24.md` still apply; its phase order is
replaced.

## Direction

The platform is a fully working multi-tenant product, with a demo restaurant inside it.
- `tenants.is_demo` replaces `DEMO_MODE`, and all demo behaviour applies only to that
  tenant.
- Subscription plans (Menu, Service, Full; approved, Q-I) decide which features a tenant has. They are
  enforced in the database, on the server and in the proxy.

## The phase table in `docs/ROADMAP.md`

Spec numbers are identifiers, and the **Phase** column is the delivery order. No spec is
renamed.

| Phase | Spec | Scope |
| --- | --- | --- |
| 1 | `001-foundation.md` | Done |
| 2 | `002-public-menu.md` | Done |
| 3 | `003-pos.md` (+ amendments 1–5) | Table map from data, orders, kitchen and bar display, bills with stored splits, paid items and a tip on every way of paying. 003c1 also carries 009a (money format data and formatter). In flight, with no plan guards |
| 4 | `013-product-tenancy-plans.md` | `is_demo` replaces `DEMO_MODE`. Plans Menu, Service and Full (Q-I approved; tiers and limits are data), features and guards in the database, server and proxy. Phases 2 and 3 are mapped to plans and their guards retrofitted. A plan dropdown for any signed-in demo member (at most one change per 5 s, reset to Full nightly), with live refresh. The nightly reset is limited to the demo tenant. e2e moves off `DEMO_MODE` |
| 5 | `009-platform-admin.md` (+ amendment 1; amendment 2 planned) | Platform admin: set the currency; tenant list and details. Only the platform admin creates tenants and invites their owner; there is no self-serve sign-up or join button anywhere (Q-F). Who assigns plans, and billing, is pending Q-H (recommended: the platform admin assigns the plan, with no billing). No demo admin button |
| 6 | `010-accounts.md` | My account: profile, password change, forgot password (for real accounts; disabled for demo accounts), user settings, accepting an invite. Scope pending Q-C |
| 7 | `004-reservations.md` | Booking with slot availability, confirmed instantly; staff cancel; table assignment in `/pos`; no-shows; the phone is required; notified by email (the default) or phone. The phone channel is pending Q-A, and the demo outbox is pending Q-D. Feature `reservations` |
| 8 | `005-queue.md` | Online and walk-in queue; the phone is optional and only for staff (pending Q-B); ETA; public queue screen; Web Push. Feature `queue` |
| 9 | `006-manage.md` | `/manage` re-auth; menu, tables (2D editor) and staff admin (`max_staff`); stats that never add up different currencies; kitchen role; money display settings. Features `menu_admin`, `tables_admin`, `stats_*` |
| 10 | `007-pwa-demo-launch.md` | PWA and offline order queue; the demo tenant's nightly reset (built in phase 4, scheduled here); rate limiting on every public form; production email (pending Q-D); legal pages (texts and retention pending Q-K); deploy; README |
| 11 | `008-guest-requests.md` | Guests call the waiter or ask for the bill from a per-table QR code; a "to resolve" inbox. Feature `guest_requests` |
| 12 | `011-floor-and-pos-extras.md` | Move an order, join tables, Hot and Cold stations, a read-only 3D map, staff search. Features `pos_extras`, `floor_extras` |
| 13 | `012-i18n.md` | Multi-language UI. **Always the last phase** |

Lines marked pending follow the product owner's recommendation until the owner answers.
Each answer is applied as a one-line edit.

The rule under the table, word for word: "This phase is always the last one. Any phase or
feature added later goes before it."

The roadmap intro changes from "merged by the product owner" to: "merged by the tech lead
once CI is green and the required reviews have passed; the product owner may also merge".
The "POS UI is human-owned" text is removed.

## Changes to earlier approved text

- In the roadmap change of 2026-12-24, "008-i18n" and "010-i18n" become "012-i18n". The
  rule's wording and the money line don't change.
- The roadmap section of spec 009 is replaced by this table.
- In specs approved before 2026-12-25, "phase N" refers to the old order. Read those
  references by spec number:

  | Old phase | Spec | New phase |
  | --- | --- | --- |
  | 4 | 004 | 7 |
  | 5 | 005 | 8 |
  | 6 | 006 | 9 |
  | 7 | 007 | 10 |
  | 8 | 008 | 11 |
  | 9 | 009 | 5 |
- These earlier "no" answers are reversed by the owner's decisions, and now belong to
  phase 12:
  - Q7, moving an order;
  - Q8, joining tables;
  - Q9, Hot and Cold stations;
  - Q12, the 3D map;
  - Q15, staff search.
- Q10 is narrowed. There is still no staff PIN and no user switching. Forgot password
  arrives in phase 6, for real accounts.
- `DEMO_MODE` behaviour that already exists (phases 1 and 2) stays until phase 4. No new
  behaviour that depends only on `DEMO_MODE` is added before then.

## Applied by

003a's docs task T6 applies this to `docs/ROADMAP.md` once it is approved, together with
the two line changes already approved.
