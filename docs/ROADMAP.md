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
| 5 | `009-platform-admin.md` (+ amendments 1 and 2) | Done. 009b1 and 009b2 merged. Platform admin: set the currency; tenant list and details; create, edit and delete empty restaurants; owner invites (stored now, sent and accepted in phase 6); plan assignment with an over-limit warning; audit log. Only the platform admin creates tenants and invites their owner; there is no self-serve sign-up or join button anywhere (Q-F). Who assigns plans, and billing, is pending Q-H (recommended: the platform admin assigns the plan, with no billing). No demo admin button |
| 6 | `010-accounts.md` | Done. 010a and 010b merged. My account: profile, password change, forgot password (disabled for demo accounts), theme. Admin sends owner invites by email (Send and Resend, at most 5 per invite an hour); an invitee accepts at `/invite/<id>` or from their account page, a new user setting a password first. Email links work in any browser through `/auth/confirm`. Admin writes now run through the service role behind `requireAdminResult()` (ADR 0011), which closes #97. Hosted Auth settings are tracked in #117 |
| 7 | `004-reservations.md` | Spec approved 2026-12-25 (Q-P instant up to 6, larger parties requested; Q-Q outbox sent by a server-only deliver). Booking with slot availability, confirmed instantly; staff cancel; table assignment in `/pos`; no-shows; the phone is required; notified by email (the default) or phone. The phone channel is pending Q-A, and the demo outbox is pending Q-D. Feature `reservations` |
| 8 | `005-queue.md` | Online and walk-in queue; the phone is optional and only for staff (pending Q-B); ETA; public queue screen; Web Push. Feature `queue` |
| 9 | `006-manage.md` | `/manage` re-auth; menu, tables (2D editor) and staff admin (`max_staff`); stats that never add up different currencies; kitchen role; money display settings. Features `menu_admin`, `tables_admin`, `stats_*` |
| 10 | `007-pwa-demo-launch.md` | PWA and offline order queue; the demo tenant's nightly reset (built in phase 4, scheduled here); rate limiting on every public form; production email (pending Q-D); legal pages (texts and retention pending Q-K); deploy; README |
| 11 | `008-guest-requests.md` | Guests call the waiter or ask for the bill from a per-table QR code; a "to resolve" inbox. Feature `guest_requests` |
| 12 | `011-floor-and-pos-extras.md` | Move an order, join tables, Hot and Cold stations, a read-only 3D map, staff search. Features `pos_extras`, `floor_extras` |
| 13 | `012-i18n.md` | Multi-language UI. **Always the last phase** |

Lines marked pending follow the product owner's recommendation until the owner answers.
Each answer is applied as a one-line edit.

**Phase 13 (multi-language, `012-i18n.md`) is always the last phase.** This phase is
always the last one. Any phase or feature added later goes before it.

Sources: `docs/specs/roadmap-change-2026-12-24.md` and `roadmap-change-2026-12-25.md`,
`docs/plans/product-plan-2026-12-24.md` and `product-plan-2026-12-25.md`.

Out of scope for every phase: fiscal receipts, printers, Twilio, Stripe.
