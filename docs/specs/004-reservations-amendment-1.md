# Spec 004, amendment 1: server-only guest writes

Author: product owner (brief approved 2026-12-26, tech review edits applied) · Status: approved 2026-12-26 · Amends `docs/specs/004-reservations.md`, delivered with issue #255 (the 007b rate-limit bypass follow-up). The same change amends spec 005 (`docs/specs/005-queue-amendment-1.md`).

## Amendment: server-only guest writes

The two guest write functions of this spec:
- `reservation_create_guest`
- `reservation_cancel_guest`

are no longer executable by `anon` or `authenticated`. Execute is revoked from `public`, `anon` and `authenticated`, and granted to `service_role` only.

The booking and cancel Server Actions call them through one server-only helper, `lib/guest/guest-rpc.ts`. It imports `server-only` and reuses the service-role client of `lib/supabase/service.ts`; its function-name parameter is the union of the five guest write functions of specs 004 and 005, and no other name. A Server Action has no route params, so it takes the slug as an argument. Each action runs these steps, in this order:
1. parse the input, the slug with `tenantSlugSchema`;
2. take the 007b rate limits, with `ipTenantKey` built from that one parsed slug;
3. only then call the function, with the same parsed slug as `p_slug`, so the tenant that is counted is always the tenant that is written.

Where a limit is keyed on the IP alone (guest cancel), it may come before the parse, as 007b already does: no unparsed value reaches its key. Either way the limit comes before the call.

The function bodies, their arguments, the error codes and the guest-facing behaviour do not change. The guest token checks stay inside the functions.

Reads stay on `anon`, so the cached public pages keep working without a server hop: `reservation_availability`, `reservation_public_config` and `reservation_lookup` (and, for the queue and the menu, the reads listed in spec 005 amendment 1). They stay callable with the anon key at any rate; ADR 0021 records this as a known gap for phase 15.

Tests:
- pgTAP: the functions refuse `anon` and `authenticated` and accept `service_role`; a catalog guard fixes the set of public SECURITY DEFINER functions that `anon` can execute at the nine reads.
- Vitest: each action calls the helper only after the limiter allows it, and never when the limiter refuses.
- e2e: the guest flows pass unchanged; a direct PostgREST call with the anon key gets 42501.
