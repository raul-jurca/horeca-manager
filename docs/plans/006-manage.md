# Plan 006: manage (phase 9)

Spec: `docs/specs/006-manage.md` (approved 2026-12-25; Q16 and Q17 on their recommended
defaults), with spec 003 amendment 6, spec 004 amendment 1 and spec 005 amendment 1.
Integration branch: `feat/006-manage`. Parts go to `main` in this order: 006a, 006k, 006b,
006e, 006c, 006d. Each part is its own PR of at most 50 files; a part that grows past that
splits into a db PR and an app PR, the db PR first.

## Decisions (U)
- **U1. Manage token.**
  - Payload `{ sub, tid, scope: "manage", iat, last }`; `tid` is the tenant id.
  - `verifyReauthToken` takes the expected tenant id, resolved on the server from the route
    (`params.tenant` → tenant id), never from the cookie.
  - Re-issued on every `/manage` request (sliding 10-minute idle); a hard cap of 8 hours from
    `iat`.
  - Cookie `hm_manage`, path `/`, httpOnly, `secure` in production, `SameSite=Lax`.
  - A test-only idle TTL (`MANAGE_IDLE_MS_FOR_TESTS`) is honoured only when `CI` or
    `NODE_ENV=test` is set, never in production.
- **U2. Revocation in the proxy.** *(Superseded by U16: Next strips the router prefetch headers
  in production.)* A pure helper `isRealNavigation(request)` in
  `lib/routing/` returns false for `Next-Router-Prefetch`, `Next-Router-Segment-Prefetch`, and
  `Purpose`/`Sec-Purpose: prefetch`. The proxy clears `hm_manage` only on a real navigation to
  a staff path outside `/manage`.
- **U3. Server guard.** `requireManage(slug, feature)` runs: session → active member → owner
  or manager → feature → token (bound to the tenant). Every `/manage` Server Action and Route
  Handler calls it first and returns `{ ok: false, error: "reauth_required" }` without a
  token.
- **U4. Turned-off members.** `tenant_members.active`. `private.is_member` and
  `private.has_role` add `and m.active`. Nothing else changes in the policies; pgTAP proves the
  effect on a policy, a definer and a Realtime topic.
- **U5. Staff limits.** `private.staff_lock(tenant)` = `pg_advisory_xact_lock(hashtextextended(
  'staff:' || tenant_id, 0))`. `private.staff_count(tenant)` = active members + open invites.
  Used by `manage_invite_staff`, `accept_invite` and `manage_set_member_active`.
- **U6. Kitchen enum.** `alter type public.tenant_role add value 'kitchen'` alone in the first
  migration of 006k (it can't be used in the same transaction). Role lists elsewhere name
  roles explicitly. The catalog test reads `pg_proc` source for `has_role`/`pos_require_role`
  arrays of every public writer of POS, reservation and queue tables.
- **U7. Open periods.**
  - The pure function `openPeriods(rows, from, days = 7)` and `periodEnd(rows, instant)` live
    in `lib/domain/hours/periods.ts`. Half-open rows; a row ending 00:00 ends at 24:00;
    touching rows merge, across midnight and Sunday → Monday; a whole week of touching rows
    returns "no end"; the search stops after 7 days.
  - The SQL twin is `private.hours_period_end(p_tenant_id, p_at timestamptz)` (null = no end),
    used by spec 004's end-by-close check and spec 005's join (`service_ends_at`, or
    `joined_at + 12 hours` when null).
  - A shared case table `lib/domain/hours/cases.ts` with pgTAP markers and a parity Vitest, as
    in phase 8: overnight, touching rows, all day, Sunday → Monday, a whole week, a gap of one
    minute, DST days.
- **U8. Hours writer.** `manage_replace_hours(p_tenant_id, p_rows jsonb)`: delete, insert,
  then `private.hours_validate(tenant)` once (MG001, detail: weekday). No per-row trigger.
- **U9. Archive.** `archived_at` on `menu_items` and `dining_tables`; "active" =
  `archived_at is null`. The full `unique (tenant_id, label)` becomes a partial unique index
  `where archived_at is null`. `private.item_has_history` and `private.table_has_history`
  (any foreign-key reference). `private.table_in_use(tenant, table)` covers open orders,
  future `requested`/`booked` and future-ending `seated` reservations, `called` entries, and
  entries seated in the current open period (detail names the holder).
- **U10. Definer names.**
  - 006a: `manage_list_staff`, `manage_invite_staff`, `manage_set_member_role`,
    `manage_set_member_name`, `manage_set_member_active`, `manage_remove_member`,
    `touch_member_seen`, and the changed `accept_invite`.
  - 006b: `manage_update_profile`, `set_tenant_money_display`, `manage_replace_hours`,
    `manage_upsert_category`, `manage_move_category`, `manage_delete_category`,
    `manage_upsert_item`, `manage_move_item`, `manage_delete_item` (archives when it has
    history).
  - 006e: `manage_get_public_menu`, `manage_publish_public_menu`, `public_page_menu(slug)`.
  - 006c: `manage_upsert_area`, `manage_delete_area`, `manage_upsert_table`,
    `manage_move_table`, `manage_delete_table` (archives when it has history),
    `manage_upsert_map_element`, `manage_delete_map_element`.
  - 006d: `stats_day`, `stats_range`.
- **U11. Error codes.** `private.manage_raise(code, detail)` maps: MG001 hours overlap · MG002
  category not empty · MG003 area not empty · MG004 map overlap or off-grid · MG005 stale
  version · MG006 table in use · MG007 last active owner · MG008 timezone change blocked ·
  MG009 more than 4 public dishes. PL001/PL002 from spec 013. Shared `MANAGE_ERROR_CODES` in
  `packages/shared` with a parity test.
- **U12. Grant revocation inventory.** Each part revokes only its own tables and, in the same
  PR, moves every direct write it finds:
  - 006b: `menu_categories`, `menu_items` (every column-level update grant, including
    hardening's and `available`), `opening_hours`. Inventory:
    `rg -n "from\(\"(menu_categories|menu_items|opening_hours)\"\)\.(insert|update|upsert|delete)" apps/web e2e`,
    listed in the PR description.
  - 006c: `areas`, `dining_tables`, `map_elements`. The same inventory for those tables.
  - The hardening pgTAP is rewritten in each part for its tables (expect 42501 for every role).
- **U13. Realtime.** `tenant:<id>:tables` (event `tables`, payload `{ id, kind, action }`),
  readable by active members; the `realtime.messages` policy regex gains `:tables`. The POS map
  refreshes on it.
- **U14. Cache tags.** `updateTag` in each Server Action: profile and money display →
  `tenant:<slug>`, `tenant:<id>`; menu, items, categories and 13b → `tenant:<id>:menu`; hours →
  `tenant:<id>:hours`.
- **U15. Stats.** `stats_day`/`stats_range` group by currency; service day from the row a time
  falls in (not the merged period); indexes `orders (tenant_id, closed_at)` and
  `payments (tenant_id, created_at)`. Pure helpers in `lib/domain/stats/`.
- **U16.** The proxy revokes and slides the manage token only on top-level document navigations (Sec-Fetch-Mode navigate + Sec-Fetch-Dest document, never with prefetch/Purpose headers), because Next strips the router prefetch headers in production; a client component revokes on client-side exits and slides through /api/manage/stay. (Tech lead, 2026-12-25.)

## Parts and tasks

### 006a: access and staff (~45 files)
- **A1 · db-architect.** `active`, `last_seen_at`; `is_member`/`has_role` with `active`;
  invite roles; `max_staff` with the lock; the staff definers; `accept_invite` (role from the
  invite, no re-activation, the limit); demo member guards; demo reset of members and invites;
  pgTAP (isolation, roles, Q-Z rules, MG007, PL001 for roles off the plan, PL002 on invite,
  accept and turn-on, turned-off waiter on a policy, `pos_open_order` and a topic).
- **A2 · backend.** Token payload with `tid` and the guards (U1–U3), the proxy rule, the
  staff actions, staff invite emails through the service role (ADR 0011 addendum), the gate
  message for turned-off members, `touch_member_seen` after the response.
- **A3 · frontend.** Re-auth form (screens 11, M13, demo note), the `/manage` shell and
  navigation (links to `/pos/reservations` and `/pos/queue` settings), "Close now", the staff
  page (screens 15, M17).
- **A4 · qa.** Playwright: re-auth, revocation, prefetch keeps the token, tenant binding,
  staff flows (Mailpit), `max_staff`, last owner.
- **A5 · docs-writer.** README, ADR 0011 addendum, ADR for turned-off members.

### 006k: kitchen role (~20 files)
- **K1 · db-architect.** The enum migration alone, then the station functions' role lists,
  the payments and payment_lines read policies without `kitchen`, the seed and demo reset
  change, the catalog test.
- **K2 · backend.** `STAFF_AREAS` per-route rule, the `/pos` redirect, `TenantRole` and role
  labels.
- **K3 · qa.** Playwright: lands on `/pos/kitchen`, 403 on the map and `/manage`, can bump.

### 006b: settings and menu (~48 files; may split db/app)
- **B1 · db-architect.** `manage_update_profile` (owner-only fields, MG008),
  `set_tenant_money_display`, hours with U7 and U8, the 004 and 005 amendments
  (`service_ends_at`, the end-by-close rule), menu definers with archive, `featured`,
  archived-item exclusions (`pos_add_line`, public loaders' functions), grant revocation for
  menu and hours, the hardening pgTAP, demo reset.
- **B2 · backend.** `lib/domain/hours/periods.ts` and its case table, actions with cache tags,
  the public and POS loaders excluding archived items, the QR menu badge.
- **B3 · frontend.** Settings page (profile, hours editor with "Open all day", money display
  with preview), menu admin (screens 13, M15).
- **B4 · qa.** Playwright: settings, hours, "€ 42,00", menu, archive under an open order;
  the 004 and 005 all-day cases.

### 006e: the menu on the public page (~20 files)
- **E1 · db-architect.** `public_page_menu`, the publish definer (MG009, own non-archived ids),
  the public read joining on `id` and `tenant_id`, demo seed and reset, pgTAP.
- **E2 · frontend.** Screen 13b with draft, publish, discard and the leave confirmation; the
  public page section; accent-insensitive search.
- **E3 · qa.** Playwright for criteria 1–9 and 11.

### 006c: tables (~45 files)
- **C1 · db-architect.** Areas, tables and map element definers (`max_areas`, MG003–MG006,
  seats under a booking, `table_in_use`), archive and the partial unique index, the
  exclusions in `pos_open_order`, spec 004 availability and assignment, spec 005
  `queue_eta_inputs`, free tables and Seat; the `:tables` topic; grant revocation for tables;
  pgTAP.
- **C2 · backend.** Actions, the Realtime hook, the POS map refresh.
- **C3 · frontend.** The 2D editor (screens 14, M16): drag with snapping, touch and keyboard,
  side panel.
- **C4 · qa.** Playwright on the tablet: drag, limits, delete vs archive, in use, seats,
  live map.

### 006d: stats (~25 files)
- **D1 · db-architect.** `stats_day`, `stats_range`, indexes, demo closed orders for today,
  pgTAP with two currencies and a voided payment.
- **D2 · backend.** `lib/domain/stats/` helpers and loaders.
- **D3 · frontend.** Dashboard (screens 12, M14), Week and Month gating.
- **D4 · qa.** Playwright: today's numbers on a fixture day, gating, two currencies.
- **D5 · docs-writer.** README, ROADMAP phase 9 done, ADR for archive and the stats known
  limit.

## Risks
- **Grant revocation breaks a caller we didn't find.** The inventory runs in each part; CI's
  e2e is the backstop.
- **`is_member` change** touches every policy at once. Run the full pgTAP and e2e suites in
  006a before merging.
- **The enum migration** can't share a transaction with its uses; keep it alone and first.
- **Open periods across DST** need careful cases; the parity table covers both changes.
- **Drag on touch** is the riskiest UI; check it on a real 10" viewport in Playwright.
- **PR size.** 006b and 006c are near 50 files and may split into db and app PRs.
