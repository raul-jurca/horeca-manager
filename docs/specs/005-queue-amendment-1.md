# Spec 005, amendment 1: server-only guest writes

Author: product owner (brief approved 2026-12-26, tech review edits applied) · Status: approved 2026-12-26 · Amends `docs/specs/005-queue.md`, delivered with issue #255 (the 007b rate-limit bypass follow-up). The same change amends spec 004 (`docs/specs/004-reservations-amendment-1.md`).

## Amendment: server-only guest writes

The three guest write functions of this spec:
- `queue_join`
- `queue_leave`
- `queue_subscribe_push`

are no longer executable by `anon` or `authenticated`. Execute is revoked from `public`, `anon` and `authenticated`, and granted to `service_role` only.

The join, leave and "Notify me" Server Actions call them through one server-only helper, `lib/guest/guest-rpc.ts`. It imports `server-only` and reuses the service-role client of `lib/supabase/service.ts`; its function-name parameter is the union of the five guest write functions of specs 004 and 005, and no other name. A Server Action has no route params, so it takes the slug as an argument. Each action runs these steps, in this order:
1. parse the input, the slug with `tenantSlugSchema`;
2. take the 007b rate limits (the join keys on `ipTenantKey` built from that one parsed slug);
3. only then call the function, with the same parsed slug as `p_slug`, so the tenant that is counted is always the tenant that is written.

Where a limit is keyed on the IP alone (guest leave and "Notify me"), it may come before the parse, as 007b already does: no unparsed value reaches its key. Either way the limit comes before the call.

The function bodies, their arguments, the error codes and the guest-facing behaviour do not change. The guest token checks stay inside the functions. The event actor stays `guest`.

Reads stay on `anon`, so the live queue page and the public queue screen keep working without a server hop: `queue_status`, `queue_areas`, `queue_eta_inputs`, `queue_live` and `queue_screen` (and `public_page_menu_section`). They stay callable with the anon key at any rate; ADR 0021 records this as a known gap for phase 15.

Tests: as in spec 004 amendment 1; pgTAP 016, 019, 027 and 029 and the queue concurrency script call the writes as `service_role`, and `e2e/queue.isolation.spec.ts` uses the service client for its cross-tenant `queue_leave` checks.
