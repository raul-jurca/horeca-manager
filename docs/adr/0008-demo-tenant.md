# 0008. The demo tenant

- Status: Accepted
- Date: 2026-12-25

## Context

The portfolio needs a public demo that visitors can change, that resets itself, and that
production can create without a seed (`supabase db push` runs none). Spec 013 AC 6 and
AC 23 decide what a reset restores.

## Decision

- The demo is a tenant (`tenants.is_demo`), not an environment flag. It goes through the
  same RLS, plans and guards as any restaurant. Functions that act on it refuse a tenant
  that is not `is_demo`.
- The reset restores the demo restaurant as seeded, with the same ids, then reseeds the
  sample floor. `private.reset_demo_tenant` deletes orders, payments, tables, areas, map
  elements, menu and hours, then calls `private.seed_demo_tenant()` and
  `private.seed_demo_orders()`. The plan goes back to Full and the money format to RON.
  Members, users and passwords are handled as before. Other tenants are never touched.
- One function per data set (`seed_demo_tenant`, `seed_demo_orders`), so a production
  deploy creates the demo through `private.ensure_demo_tenant()` ("create or reset"),
  reached by the server-only `public.demo_create_or_reset()` (service role only).
  `supabase/seed.sql` only calls these functions.
- Later phases that add demo data extend `seed_demo_tenant` and `reset_demo_tenant` in a
  new migration. pgTAP compares a stable projection of the restored data with the
  post-seed state.

## Consequences

- A visitor's edits stay visible until the next reset (nightly). This is an accepted
  limit of the demo.
- `member_context` is a public RPC. Plan reads are uncached, so a plan change shows at
  once.
- Demo password changes through Supabase Auth must be blocked by a trigger on
  `auth.users` before phase 6 AC 5. Tracked; the reset restores passwords meanwhile.
- The E2E fixture area (`seed-fixtures.sql`, local and CI only) is not demo data and is
  removed by a reset. E2E tests never call the reset.
- L5, a check against the hosted Supabase project, is done at phase 10.
