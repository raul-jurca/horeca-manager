# Roadmap

The platform is a fully working multi-tenant product with a demo restaurant inside it.
Subscription plans decide which features each restaurant has (phase 4).

Each phase is one spec in `docs/specs/` and ends with one or more pull requests, merged
by the tech lead once CI is green and the required reviews have passed; the product
owner may also merge. After a phase is merged, the tech lead drafts the next spec from
this roadmap and marks it `Status: draft`. The product owner and tech reviewer agents
then review it, and planning starts once it is approved.

Spec numbers are identifiers, and the **Phase** column is the delivery order.

| Phase | Spec | Scope |
| --- | --- | --- |
| 1 | `001-foundation.md` | Done |
| 2 | `002-public-menu.md` | Done |
| 3 | `003-pos.md` (+ amendments 1–5) | Done: 003a, 003b and 003c merged (003c1 and 003c2). Table map from data, orders, kitchen and bar display, bills with stored splits, paid items and a tip on every way of paying. 003c1 also carries 009a (money format data and formatter) |
| 4 | `013-product-tenancy-plans.md` | Done. 013a and 013b merged. `is_demo` replaces `DEMO_MODE`. Plans Menu, Service and Full (Q-I approved; tiers and limits are data), features and guards in the database, server and proxy. Phases 2 and 3 are mapped to plans and their guards retrofitted. A plan dropdown for any signed-in demo member (at most one change per 5 s, reset to Full nightly), with live refresh. The nightly reset is limited to the demo tenant. e2e moves off `DEMO_MODE` |
| 5 | `009-platform-admin.md` (+ amendments 1 and 2) | Done. 009b1 and 009b2 merged. Platform admin: set the currency; tenant list and details; create, edit and delete empty restaurants; owner invites (stored now, sent and accepted in phase 6); plan assignment with an over-limit warning; audit log. Only the platform admin creates tenants and invites their owner; there is no self-serve sign-up or join button anywhere (Q-F). Q-H (owner, 2026-12-25): the platform admin assigns plans and there is no billing; Stripe comes after launch, outside this roadmap, and will call the same admin plan-change function. No demo admin button |
| 6 | `010-accounts.md` | Done. 010a and 010b merged. My account: profile, password change, forgot password (disabled for demo accounts), theme. Admin sends owner invites by email (Send and Resend, at most 5 per invite an hour); an invitee accepts at `/invite/<id>` or from their account page, a new user setting a password first. Email links work in any browser through `/auth/confirm`. Admin writes now run through the service role behind `requireAdminResult()` (ADR 0011), which closes #97. Hosted Auth settings are tracked in #117 |
| 7 | `004-reservations.md` | Done. Guests book at `/book` (party, day, time; unavailable times shown with a reason: Past, Too soon, Closed, Full), up to the auto-confirm limit instantly and larger parties as requests that staff confirm or decline. A private link per booking (hashed token, `noindex`, no referrer) with an .ics file and cancel; it keeps working after a plan downgrade. Staff at `/pos/reservations` (owner, manager, host, waiter): the day list, To confirm, Messages, new booking, confirm, decline, change table or time, cancel, Arrived (a waiter's opens the order on the table, a host's only seats; an occupied table is refused) and No-show from start + 15 minutes, a "Reserved" badge on the table map, live updates and a settings form for owners and managers. Every message is a row of the notification outbox, sent by a server-only `deliver` through `after()` (ADR 0012); nothing leaves the system yet: the demo and email stay `held` until the provider of phase 10, phone is a logged stub, and staff are told to call. Demo bookings and the nightly reset are included. Playwright runs in the `reservations` projects on desktop and tablet. Feature `reservations` |
| 8 | `005-queue.md` | Done. PRs #142, #143, #144, #145 and this PR (e2e and docs). Online and walk-in queue at `/r/<tenant>/queue` (join, a live page polled every 10 s, a private link, no-show, leave); the phone is optional and only for staff; one ETA function (`lib/domain/queue/eta.ts`) over `queue_eta_inputs`, with server time; staff at `/pos/queue` (owner, manager, host, waiter): walk-in with a tracking QR, call, seat (one definer call; a host's seat opens no order), no-show, remove, move, settings; public entrance screen at `/queue/screen` (first word of each name, polled every 5 s, no phones); optional Web Push through the outbox and `deliver` (ADR 0012, "Queue push"), off without the VAPID keys; iPhone push waits for the installed web app of phase 10. Demo queue included and reset nightly. Feature `queue` |
| 9 | `006-manage.md` | 006a done (#153, #154, #155). 006k done (#159). 006b done (PRs #166, #169, #170 and #171). Database-enforced re-auth (#167) done (#172). 006e done (#179). 006c done (PRs #186, #187 and #188). 006d done (PRs #194 and #195: stats dashboard, Today and Week/Month, per currency). 006f done (PRs #201 and #204: the activity log, amendment 1). Phase 9 is done. Next is phase 9b (design system, #202 and spec 014), then phase 10. Spec approved 2026-12-25 (Q-T to Q-Z decided; amends 003 (amendment 6), 004 and 005). Parts in order: 006a access and staff, 006k kitchen role, 006b settings and menu, then the database-enforced re-auth (#167), 006e public-page menu (screen 13b), 006c tables, 006d stats, 006f restaurant activity log (amendment 1, approved 2026-12-25). `/manage` re-auth; menu, tables (2D editor) and staff admin (`max_staff`); stats that never add up different currencies; kitchen role; money display settings. Features `menu_admin`, `tables_admin`, `stats_*` |
| 9b | `014-loading-states.md` + issue #202 | Design-system completion and loading states, between phase 9 and phase 10 (product owner 2026-12-25). #202: shared DataTable, Select, Notice, Tabs, EmptyState and form pieces in `components/ui`, screens moved onto them, lint rules for the component layers. Spec 014 (approved 2026-12-25): skeleton primitives and composed skeletons, a `loading.tsx` for every route, a pulse animation with tokens, reduced motion, `aria-busy` and a status label, CLS of 0.1 or less, and no skeleton on polling, Realtime or POS actions |
| 10 | `009-platform-admin-amendment-3.md` | Not yet drafted (owner scope 2026-12-25; defaults confirmed: overdue is a badge only, "without subscription" means complimentary). Manual subscriptions (billing period, next billing date, Mark as paid, complimentary; Stripe later calls the same admin function), deactivate and reactivate (soft delete; public page "temporarily closed"; staff can't sign in; not the demo), usage per tenant over 7/30/90 days (never summing currencies) with a nightly `tenant_usage_daily` snapshot and an /admin overview |
| 11 | `007-pwa-demo-launch.md` | PWA and offline order queue; the demo tenant's nightly reset (built in phase 4, scheduled here); rate limiting on every public form; production email (Q-D: the recommendation, accepted 2026-12-25); legal pages (texts and retention: the Q-K recommendation, accepted 2026-12-25); deploy; README |
| 12 | `008-guest-requests.md` | Guests call the waiter or ask for the bill from a per-table QR code; a "to resolve" inbox. Feature `guest_requests` |
| 13 | `011-floor-and-pos-extras.md` | Move an order, join tables, Hot and Cold stations, a read-only 3D map, staff search. Features `pos_extras`, `floor_extras` |
| 14 | `012-i18n.md` | Multi-language UI. **Always the last phase** |

All owner questions (Q-A to Q-K) were answered on 2026-12-25. Deploy (Vercel, Supabase cloud, secrets) happens at the end, before testing the final product.
Each answer is applied as a one-line edit.

**Phase 14 (multi-language, `012-i18n.md`) is always the last phase.** This phase is
always the last one. Any phase or feature added later goes before it.

Sources: `docs/specs/roadmap-change-2026-12-24.md` and `roadmap-change-2026-12-25.md`,
`docs/plans/product-plan-2026-12-24.md` and `product-plan-2026-12-25.md`.

Out of scope for every phase: fiscal receipts, printers, Twilio, Stripe.
