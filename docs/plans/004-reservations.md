# Plan 004: reservations (phase 7)

Spec: `docs/specs/004-reservations.md` (approved 2026-12-25). Integration branch:
`feat/004-reservations`. Each part goes to `main` as its own PR of at most 50 files.

## Delivery
1. **Part 1, database and domain** (E1, E2).
   - E1, the schema: functions, RLS, Realtime, demo seed and reset, `tenants.country`,
     pgTAP.
   - E2, the pure slot logic, with Vitest.
   - E1 and E2 run in parallel; E2 doesn't touch SQL.
2. **Part 2, server** (E3). Loaders, actions, `deliver`, the guest token page server side,
   the outbox adapters and ADR 0012.
3. **Part 3, guest UI** (E4). `/r/[tenant]/book`, the confirmation and the link page, and
   the "Book a table" link on the public page.
4. **Part 4, staff UI** (E5). `/pos/reservations`: the day list, To confirm, Messages,
   the actions, the settings form, the table-map badge and live updates.
5. **Part 5, e2e and docs** (E6, E7).

## Decisions (R)
- **R1. Availability is computed in SQL as well.**
  - The pure TS functions (`lib/domain/reservations/slots.ts`) build the grid and the
    reasons for the UI. They also serve as the reference tested by Vitest.
  - The definer function `reservation_availability(tenant_slug, day, party)` returns the
    times with their reasons. It uses the same rules in SQL, because the database is the
    authority at create time.
  - A parity test runs both against the same fixtures: Vitest calls the SQL function
    through the local database in an integration test, or pgTAP checks the same cases.
    E1 and E2 agree on the case table first; see the coordination note below.
- **R2. The service day** is the opening-hours row a slot starts in (spec AC 2).
  Overnight rows (`closes_at < opens_at`) end on the next calendar day.
- **R3. Lock key.** `pg_advisory_xact_lock(hashtextextended('reservations:' || tenant_id, 0))`
  is taken by every writer.
- **R4. Exclusion constraint.**
  - It needs `btree_gist`, a Supabase extension in the `extensions` schema.
  - E1 checks that the CLI and the hosted project allow it. Hosted is added to #117.
- **R5. Notifications.**
  - The definer functions insert the outbox rows and return their ids.
  - `lib/notifications/deliver.ts` is `server-only` and uses the service client. It
    claims rows with `status = 'queued'`, then picks an adapter (`lib/notifications/adapters/*`):
    - the demo tenant is held;
    - phone is a stub, which logs the template id and the reservation id only;
    - email is held until phase 10.
  - Messages are rendered from templates in `lib/notifications/templates.ts`, with the
    guest's name and note escaped and truncated.
  - The decision is recorded in ADR 0012, and the CLAUDE.md service-role line is
    updated.
- **R6. Realtime.** `private.notify_reservation(tenant, reservation_id, action, …)` sends
  on `tenant:<id>:reservations`. The `realtime.messages` policy regex is extended to
  `:reservations`, with the feature and the four roles.
- **R7. Arrived** calls `pos_open_order` inside the same definer function only when the
  caller's role may open orders. If the table already has an open order, it refuses with
  `RS0xx table_occupied`.
- **R8. Phone numbers.** E.164 normalisation lives in `packages/shared` and is a pure
  function with tests. No new dependency: a small rule set for the default country,
  plus `+` input taken as is.
- **R9. The `.ics` file** is generated on the server from the token page. No dependency.

## Tasks
- **E1 · db-architect.**
  - Migration: `reservations` (with the exclusion constraint), `reservation_events`,
    `reservation_settings`, `notifications`, `tenants.country`, and the `p_country`
    parameter on `admin_create_tenant` and `admin_update_tenant`.
  - Definer functions:
    - public: availability, create (guest), lookup by token, guest cancel;
    - staff: create, confirm, decline, assign or change the table, change the time or
      party, arrived, no-show, cancel, update settings;
    - the outbox insert and Realtime.
  - RLS with `has_role`, the demo seed, and `reset_demo_tenant`.
  - pgTAP 015, and shared schemas, types and error codes.
- **E2 · backend.** `lib/domain/reservations/`: the slot grid, the service day, DST, the
  reasons, table choice (smallest fit), the abuse-limit helpers and E.164 in shared. All
  with Vitest.
- **E3 · backend.**
  - Loaders and Server Actions for guests and staff.
  - `deliver` with `after()`, the adapters and templates.
  - Plan guards: the feature on `/book` and `/pos/reservations`, but not on the token
    page.
  - ADR 0012 and the CLAUDE.md line.
- **E4 · frontend.** Guest pages: design screens 20 and 21, the token page with
  `noindex` and `no-referrer`, and the demo notice and prefill.
- **E5 · frontend.** Staff `/pos/reservations` (design screen 08), the map badge, live
  updates, Messages, and the settings form for owners and managers.
- **E6 · qa.** Playwright per spec AC 19, in a reservations project.
- **E7 · docs-writer.** README and ROADMAP (phase 7 done).

**Coordination.** E1 and E2 share a case table for availability. E2 writes
`lib/domain/reservations/cases.ts` first, and E1 mirrors it in pgTAP.

## Risks
- **Hosted setup.** `btree_gist` must be enabled on the hosted project; tracked in #117.
- **Time zones and DST.** The tests pin Europe/Bucharest dates for both DST nights.
- **Size.** E1 and E3 may each need more than one PR to stay within 50 files.
