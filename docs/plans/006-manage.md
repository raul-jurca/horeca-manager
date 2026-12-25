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
- **Deviations as built (2026-12-25).**
  - No `service_ends_at` column. The queue's `expires_at` holds the merged period end, computed
    by `private.qu_service_end` (which calls `private.hours_period_end`). A whole week of touching
    rows gives the 12-hour cap of the plan.
  - The case table is `packages/shared/src/hours-cases.ts`, not `lib/domain/hours/cases.ts`. The
    TypeScript `periodEnd` is in `apps/web/lib/domain/hours/periods.ts`, and the SQL twin is
    `private.hours_period_end`. `supabase/tests/019_manage_settings_menu.test.sql` runs every case
    against SQL, and `packages/shared/src/hours-cases.test.ts` checks its embedded copy against the file.
  - Two definers were added to U10: `manage_get_profile` (owner and manager read the country,
    which has no client select grant) and `manage_set_item_featured` (the star alone, so a tap
    cannot overwrite a concurrent edit of name or price).
  - A closed week on the public page shows "Opening hours are not available yet." (tech-lead
    decision).
  - Drag reorders categories only (AC 9). Items reorder with the up and down buttons.
  - Design screens: the canvas has no settings screen, so the settings page follows the form
    pattern of the spec. Availability is shown as a word ("Unavailable today"), not a colour. Prices
    use the tenant's format.
  - Recorded in [ADR 0015](../adr/0015-settings-and-menu-writes-through-definers.md).

### 006e: the menu on the public page (~20 files)
- **E1 · db-architect.** `public_page_menu`, the publish definer (MG009, own non-archived ids),
  the public read joining on `id` and `tenant_id`, demo seed and reset, pgTAP.
- **E2 · frontend.** Screen 13b with draft, publish, discard and the leave confirmation; the
  public page section; accent-insensitive search.
- **E3 · qa.** Playwright for criteria 1–9 and 11.
- **Deviations as built (2026-12-25).**
  - An id that is foreign, unknown or archived is refused at publish with MG010 (detail
    `item_ids`). MG009 is only for a fifth dish.
  - Stale ids stay in `item_ids`. The public read skips them until the next publish replaces
    the list. Archiving or deleting a dish does not rewrite the list.
  - Before the first publish, the admin view starts with the switch on (`shown: true`), so a
    first publish shows the section.
  - Layout: one column below a 768 px container width. The design shows a fixed two-column
    layout at 1280 px.
  - Copy is English, as the spec says. The design is in Romanian.
  - No "Tot meniul" link and no dish links in the section. The "See the menu" button already
    exists.
  - A fourth empty state for a tenant with no products. The spec lists three.
  - The browser Back button is not intercepted by the leave confirmation. In-app links and
    `beforeunload` are.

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
- **Deviations as built (2026-12-25).**
  - A booking holds its table until `ends_at`, not only while it is in the future (AC 16). A late
    guest keeps the table. Tech-lead decision: it protects a late guest.
  - Fixed abuse caps: 20 areas, 100 active tables per restaurant and 100 map elements per area. The
    spec had none. The plan's `max_areas` is still checked first (PL002).
  - `dining_tables.area_id` is nullable, for an archived table whose area is deleted. An active table
    always keeps its area.
  - Two definers were added: `manage_move_area` (reorder) and `manage_move_map_element` (the drag of
    a map element).
  - An archived table is refused with detail `archived` in Seat, Call, `res_check_table`,
    `reservation_arrived` and change.
  - The `tenant:<id>:tables` topic is readable by every active member, with no feature check (U13).
  - Design: screen 14 is a list with QR codes. The spec's drag editor follows prototype 14b. There is
    no per-table QR code, because this spec does not ask for one.
  - The schema has the shapes square, rectangle and stool, sized in whole grid cells. Prototype 14b
    uses metres and round tables; this part does not.
  - The editor also works on a phone. M16 says tablet and computer.
  - In-use errors are generic per holder kind. They show no booking time and no party size.
  - In-use copy is "This table is in use. <holder>.", with the table named in the dialog title,
    instead of AC 16's "Table N is in use" (tech-lead decision).

### 006d: stats (~25 files)
- **D1 · db-architect.** `stats_day`, `stats_range`, indexes, demo closed orders for today,
  pgTAP with two currencies and a voided payment.
- **D2 · backend.** `lib/domain/stats/` helpers and loaders.
- **D3 · frontend.** Dashboard (screens 12, M14), Week and Month gating.
- **D4 · qa.** Playwright: today's numbers on a fixture day, gating, two currencies.
- **D5 · docs-writer.** README, ROADMAP phase 9 done, ADR for archive and the stats known
  limit.

**Deviations as built (006d).**
- The service day is per opening-hours row (AC 30, U15), not the merged open period. The ADR
  is ADR 0017.
- Week and Month are the last 7 and the last 30 service days (spec AC 31), not calendar weeks.
- The averages (per bill, per cover) are computed in the database by `stats_day` and
  `stats_range`. The TypeScript helpers in `lib/domain/stats/` group, format and mark the hour
  in progress.
- The existing partial index `orders_tenant_closed_idx` (`tenant_id, closed_at` where closed) is
  reused. The new index is `payments_tenant_created_idx`.
- The demo has five closed, paid orders today. The open orders keep the numbers 1 to 4.
- Design disagreements, decided for the spec or the design README:
  - No "Servire" (serving time) figure. The spec does not ask for it.
  - Tips, covers and average per cover are shown, because spec AC 30 lists them.
  - Tables occupied now is a card of its own.
  - Figures use Geist Mono, not the serif of the screen, as `docs/design/README.md` sets it
    for prices and numbers.
  - The active tab has the brand fill.
  - The hour in progress has a dashed outline and the text "In progress", not colour alone.
  - The copy is English.
  - The existing `/manage` shell is kept.
  - "Up to HH:MM" shows the compute time, per AC 30.

## Risks
- **Grant revocation breaks a caller we didn't find.** The inventory runs in each part; CI's
  e2e is the backstop.
- **`is_member` change** touches every policy at once. Run the full pgTAP and e2e suites in
  006a before merging.
- **The enum migration** can't share a transaction with its uses; keep it alone and first.
- **Open periods across DST** need careful cases; the parity table covers both changes.
- **Drag on touch** is the riskiest UI; check it on a real 10" viewport in Playwright.
- **PR size.** 006b and 006c are near 50 files and may split into db and app PRs.

### 006f: activity log (~40 files; may split db/app)

Spec: `docs/specs/006-manage.md` amendment 1 (approved 2026-12-25). Goes to `main` after
006d. Base branch: `feat/006-manage`. If F1 grows past ~25 files, the db PR (F1) goes first
and F2–F5 follow in an app PR.

#### Decisions (U)
- **U17. Log by triggers, not by definers.** One `AFTER … FOR EACH STATEMENT` trigger per
  source table per event (up to 21), each with `REFERENCING` transition tables and no column
  list (Postgres refuses `REFERENCING` with several events or `UPDATE OF`). Each trigger
  function is a security definer with `search_path ''`, not executable by clients; it returns
  at once on an empty transition table and writes nothing when only unlogged fields changed
  (`version`, `bumped_at`, `ready_at`/`served_at` alone). One shared
  `private.activity_actor()` resolves the actor once per statement (AC 6). Fail closed.
- **U18. No client access to the table.** `revoke all` on `tenant_activity` from `public`,
  `anon`, `authenticated`, `service_role`; RLS on with no policy. Reads only through
  `manage_activity_feed` and `manage_order_timeline`, called by the server after
  `requireManagePage` (as stats). The database owner can still write: a documented limit.
- **U19. Seeding mute.** `app.seeding` / `app.demo_reset` mute the triggers only when
  `current_user not in ('anon', 'authenticated')`. No public function calls `set_config` on
  them; a catalog pgTAP greps `pg_proc` bodies of `public` functions to prove it.
- **U20. TRUNCATE.** Revoked on the seven source tables from `anon`, `authenticated`,
  `service_role` (statement triggers don't fire on it), alongside the grant inventory of U12.
- **U21. Feed keyset.** Key `(occurred_at desc, source, id::text desc)`, `source` in
  `activity | reservation | queue`. The cursor is base64url JSON `{ t, s, id }`, parsed by a
  Zod schema in `packages/shared` and passed as typed arguments, never as raw SQL. 50 rows a
  page; every source limited to the last 12 months. New indexes
  `(tenant_id, at desc, id desc)` on both event tables.
- **U22. Details allowlist.** The feed builds reservation and queue `details` with
  `jsonb_build_object` from the allowed keys only (`table_id`, `party`, `from`, `to`,
  `direction`, `reason`, `order_id`), never by removing keys from the original.
- **U23. Actor display.** Snapshot name and role; "(former staff)" when no longer active;
  "Former staff" with no name; "Platform admin" for `actor_kind = 'admin'`; staff filter by
  user id. Labels in `lib/domain/activity/labels.ts` (pure, with Vitest).
- **U24. Errors.** Forbidden role → `42501` (`forbidden`); feature off → `PL001`
  (`feature_not_in_plan`, detail `pos`). Two new codes in `MANAGE_ERROR_CODES`, after
  rechecking every open branch's `constants.ts`: MG015 `activity_invalid_filter` (filter or
  cursor), MG016 `activity_order_not_found` (unknown order). Note: edit 11 named codes from
  MG015; the tech lead kept 42501/PL001 for consistency with every other manage function,
  2026-12-25.
- **U25. Timeline link.** `reservation_arrived` and `queue_seat` are recreated from their
  latest bodies at implementation time and write `details.order_id`; older events aren't
  linked.
- **U26. Demo.** `reset_demo_tenant` recreated from its latest body at implementation time
  (`20270106000100_kitchen_role.sql`, or 006b's `20270107000200` once PR #166 merges);
  the log is deleted while `app.demo_reset` is on, then a fixed log is inserted after the
  seeded orders and tables, with their ids.

#### Tasks
- **F1 · db-architect.**
  - Migration: `tenant_activity` (AC 2 columns incl. `table_label`, the four indexes),
    grants and RLS (U18), `private.activity_actor()`, the trigger functions and up to 21
    triggers (U17, U19), TRUNCATE revokes (U20), indexes on the event tables (U21),
    `manage_activity_feed` and `manage_order_timeline` (U21, U22, U24), recreated
    `reservation_arrived` and `queue_seat` (U25), `private.tenant_has_rows` skipping
    `tenant_activity`, `private.prune_tenant_activity()`, recreated `reset_demo_tenant`
    (U26); `seed.sql` and `seed-fixtures.sql` set `app.seeding`.
  - pgTAP: every AC 5 action through the real definers; empty and unlogged-field updates
    write nothing; actor kinds (member, admin, other uid, system); direct select, insert,
    update, delete and truncate fail for the three roles; TRUNCATE on the source tables
    fails; `authenticated` with `app.seeding = on` still writes; no public function sets the
    GUCs; isolation through the feed; waiter, host and kitchen get `42501`, no `pos` gets `PL001` (detail `pos`), bad filter or cursor MG015, unknown order MG016; allowlist; Service
    without bookings and queue; timeline join on `order_id`; retention 13 vs 11 months; demo
    reset; a log-only tenant deletes without AD005.
  - **Measurement.** Time a 20-line `pos_send_order` (and `pos_add_line` ×20) with and
    without the triggers (`explain analyze` or `clock_timestamp()` over 50 runs on the local
    stack) and record the median and p95 overhead in this plan before the PR.
  - `pnpm db:types`.
  - **Measured overhead** (F1, 2026-12-25; local Supabase stack, Postgres 17, 400 runs each way, alternating on/off per
    run in one session, as the demo waiter through `pos_*`; the triggers off means `disable trigger` on all 17):

    | What | Triggers off (median / p95) | Triggers on (median / p95) | Overhead (median / p95) |
    | --- | --- | --- | --- |
    | `pos_send_order`, 20 draft lines, 2 stations | 1.43 / 1.85 ms | 2.22 / 2.75 ms | **+0.79 / +0.90 ms** |
    | 20 × `pos_add_line` (20 calls, one statement each) | 3.95 / 4.58 ms | 8.04 / 9.21 ms | **+4.08 / +4.63 ms** (about 0.2 ms a call) |

    Both stay under the ~5 ms median limit of the risk below, so the batching is not revisited. The send is one
    statement, so it writes two rows (one per station); each `pos_add_line` is its own statement, so 20 adds write 20
    rows. The script is a `DO` block over `clock_timestamp()`, rolled back at the end.
- **F2 · backend.**
  - Zod schemas in `packages/shared`: filters (table, order number, staff id, groups, range
    ≤ 12 months) and the opaque cursor (U21); `ACTION_GROUPS` constant (Orders, Lines,
    Kitchen, Payments, Tables, Bookings, Queue).
  - `lib/manage/activity.ts`: server-only loaders for the feed and timeline, called after
    `requireManagePage`, mapping `42501` → 403, `PL001` → "Not in your plan", MG015 → filter
    reset, MG016 → 404.
  - `lib/domain/activity/`: action-to-words, summary formatting (money via the money display),
    actor labels (U23), with Vitest.
- **F3 · frontend.**
  - `/manage/activity`: filters (table with "(archived)", order number, staff, groups all on,
    date range in tenant timezone, 7 days default), row list, "Load more" by cursor,
    empty and error states, tablet-first.
  - Order timeline page or panel; the bill link in the POS for owner and manager only.
  - Admin nav entry shown only with `pos`; Menu-plan "Not in your plan".
  - Read `docs/design/SCREENS.md` first; if no screen covers the log, stop and report.
- **F4 · qa.** Playwright: each filter, groups, paging past 50; timeline from the log and from
  the bill (owner sees the link, waiter doesn't); 403 for waiter, host and kitchen; Menu-plan
  gating; a void on the POS appears in the log.
- **F5 · docs-writer.** README (activity log, retention 12 months), ADR "Activity log by
  statement triggers" (U17–U20, fail closed, owner-can-write limit, measured overhead),
  ROADMAP phase 9 entry for 006f.

#### Rough file count
- F1: 1–2 migrations, 4–6 pgTAP files, seed files, types: ~12.
- F2: schemas, constants, loaders, domain helpers and tests: ~10.
- F3: page, components (filters, row, timeline), bill link, nav: ~10.
- F4: 2–3 specs and fixtures. F5: 3.
- **Total ~38–40**, under 50; split db/app only if F1's pgTAP grows.

#### Risks
- **Trigger count and correctness.** 21 triggers with per-field diffing are easy to get
  subtly wrong; the AC 5 pgTAP through real definers is the guard.
- **Hot-path overhead.** Measured in F1; if a 20-line send gains more than ~5 ms median,
  revisit the batching before merging.
- **Fail closed** turns a trigger bug into a POS outage; CI's full e2e on the POS runs before
  the merge.
- **Recreating shared definers** (`reservation_arrived`, `queue_seat`, `reset_demo_tenant`)
  races with 006b and other open parts; copy the latest body at implementation time and diff
  it in review.
- **Error-code collisions** with open branches; recheck before the migration.
- **Feed union performance** over three sources at 12 months; the keyset indexes and the
  12-month bound keep it to index scans; check with `explain` on the demo data.
- **No design screen** for the log may exist; F3 stops and reports rather than inventing one.

**Deviations as built (006f).**
- Kitchen bumps log only a change between unset and set (`bumped_at` set, then cleared). A
  change of the time alone writes nothing.
- The number of paid items is not a separate row. The payment-lines trigger adds it to the
  `payment_recorded` row of the same transaction.
- 17 triggers, not up to 21. No trigger logs a delete of an order or a payment, because neither
  table has a delete path.
- The reservation and queue allowlist (U22) has four more keys: `from_party`, `to_party`,
  `from_table_id` and `to_table_id`. The table filter matches them, so a table move or a party
  change shows under its table.
- `queue_seat` opens the order before it writes the `seated` event, so the event carries
  `order_id`.
- `manage_activity_actors` is added for the staff filter (spec AC 8 lists removed members too).
  Active members show their current name and role. Others show their latest snapshot in the log.
- "Load 50 more" is a link to the next page (by cursor), not an append to the list.
- No screen in the design canvas covers the log. The page is built from the spec and the README.
- An unknown order gets a real 404 from the proxy (`orderGate` in
  `apps/web/lib/routing/gate-tenant.ts`), not from the page. With `cacheComponents` the page's own
  `notFound()` would come after a 200 (ADR 0004).
- On the Menu plan the proxy's generic "Not in your plan" page answers. It names "the POS". The
  in-page card stays as a backstop.
- In a timeline, `arrived` or `seated` can sort before "Opened the order" when both have the same
  timestamp.
- A `run-` tenant (an e2e test tenant from `supabase/seed-fixtures.sql`) starts with two System rows
  in its log. Tests that count log rows must allow for them.
