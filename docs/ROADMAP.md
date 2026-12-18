# Roadmap

Each phase is one spec in `docs/specs/` and ends with one pull request merged by
the product owner. After a phase is merged, the tech lead drafts the next spec
from this roadmap, marks it `Status: draft`, and waits for the product owner to
approve it before planning.

| Phase | Spec | Scope |
| --- | --- | --- |
| 1 | `001-foundation.md` | Monorepo, DB with RLS, tenant resolution, auth, demo mode, CI, agent tooling |
| 2 | `002-public-menu.md` | Public restaurant page and QR menu: categories, item details, allergens, fast on mobile, SEO, QR code generation in `/manage` |
| 3 | `003-pos.md` | Table map, orders, bills (add items, split, close), kitchen/bar display. **POS UI is human-owned**: agents prepare domain logic, actions and tests |
| 4 | `004-reservations.md` | Online booking with slot availability, confirmation and table assignment in `/manage`, no-shows |
| 5 | `005-queue.md` | Online + walk-in queue, live position and ETA, public queue screen, Web Push notifications |
| 6 | `006-manage.md` | `/manage` password re-auth and temporary token, menu/tables/staff admin, basic stats |
| 7 | `007-pwa-demo-launch.md` | PWA with offline order queue, nightly demo reset, rate limiting, deploy to Vercel + Supabase, final README with screenshots |

Out of scope for every phase: fiscal receipts, printers, Twilio, Stripe.
