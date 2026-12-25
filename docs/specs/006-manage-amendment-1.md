# Spec 006, amendment 1: restaurant activity log (part 006f)

Author: product owner (scope of 2026-12-25), drafted by the tech lead · Status: approved
(product owner + tech reviewer agents, 2026-12-25) · Amends `docs/specs/006-manage.md`,
delivered as part 006f after 006d (the last part of phase 9)

## Problem

Owners and managers can't see who did what on the floor. Examples: who voided a line, who
took a payment and with what tip, who cancelled an order, who moved or archived a table.
They need one screen with a trustworthy log of every order and table change. No write path
may skip it, including definer functions added later.

## User stories

- As an owner or manager, I see every change to orders, payments and tables, with who made
  it, when and what changed.
- As an owner or manager, I open one order's full timeline from the log or from the bill.
- As a waiter, host or kitchen user, I don't see the log.

## What the schema has today (constrains this amendment)

- **Orders and lines.**
  - `orders` has `status` open, closed or cancelled, `number`, `guest_count`,
    `bill_requested_at`, and the split fields `split_parts`, `split_base_minor` and
    `split_seq`.
  - `order_lines` has `status` draft, sent, preparing, ready, served or voided, plus
    `quantity`, `note`, `void_reason`, `send_batch` and `bumped_at`.
- **Payments.**
  - `payments` has `amount_minor`, `tip_minor`, `method`, `kind` and a void, plus the split
    part. `payment_lines` holds paid items.
  - A payment void is the only refund.
- **Not built yet.**
  - There are no discounts and no reopen, so the log has nothing to record for them. When a
    later spec adds one, it adds its action here.
  - Moving an order between tables is spec 011. Its action, `order_moved`, is reserved now.
  - "Bills" are the order plus its payments and split; there is no bills table.
- **Table status is not stored.** `dining_tables` has no status column. "Seated", "free" and
  "reserved" come from orders, reservations and queue entries, so the log records those
  underlying events:
  - order opened, closed and cancelled;
  - the reservation event `arrived` (written by `public.reservation_arrived`);
  - the queue event `seated` (written by `public.queue_seat`).
- **Existing event tables.** `reservation_events` and `queue_events` already exist. They have
  an actor (a user id, `guest` or `system`), an action and details, and never hold the guest's
  personal data. They are not copied.
- **Demo flag.** `app.demo_reset` is the existing transaction GUC that the demo reset sets.
- **Platform admins.** `private.platform_admins` holds only `user_id` and `created_at`; there
  is no admin profile with a name today.

## Acceptance criteria

1. **Who and where.**
   - `/manage/activity` is a page in the Admin shell, with feature `pos` (Service and Full).
   - It is for owner and manager, behind `requireManagePage` (re-auth token). Every read
     function re-checks role and feature on the server.
   - Waiter, host and kitchen get 403, and the Admin nav shows the entry only when the plan
     has `pos`.
   - On the Menu plan the page shows "Not in your plan". A downgrade hides the page and keeps
     every row.
   - **Errors.** The feed and timeline functions follow every other manage function: a
     caller who is not an active owner or manager gets `42501` (`forbidden`), and a plan
     without `pos` gets `PL001` (`feature_not_in_plan`, detail `pos`, from
     `PLAN_ERROR_CODES`). Only two codes are new. They start at MG015, the next code free on
     `main` and on 006b's open branch (`feat/b1-settings-menu-db` uses MG010 for "not found"
     and ends at MG014). The TS map `MANAGE_ERROR_CODES` in
     `packages/shared/src/constants.ts` gains:

     | Code | Key | When | UI |
     | --- | --- | --- | --- |
     | MG015 | `activity_invalid_filter` | a filter or cursor the function rejects (bad range, range over 12 months, unknown group, malformed cursor) | "Those filters aren't valid" and reset to defaults |
     | MG016 | `activity_order_not_found` | the timeline's order is not in the tenant (or never existed) | 404 |

     Existing codes, unchanged: `42501` → 403 page; `PL001` (detail `pos`) → "Not in your
     plan".

     The implementer checks every open branch's `constants.ts` again before the migration and
     takes the next free codes if these are taken.

2. **The table `tenant_activity`.**
   - **Columns:**
     - `id bigint generated always as identity`;
     - `tenant_id` references `tenants` on delete cascade;
     - `occurred_at timestamptz not null default now()`;
     - `actor_user_id uuid` (nullable, no foreign key, so it survives a removed member);
     - `actor_kind`: `member`, `admin`, `system` or `guest`;
     - `actor_role` and `actor_name`: snapshots at write time (both nullable, AC 6);
     - `action` (checked text, AC 5) and `entity`: `order`, `order_line`, `payment`,
       `table`, `area` or `map_element`;
     - `order_id`, `table_id` and `entity_id` with no foreign keys, so history survives
       deletes and archives;
     - `table_label text`: a snapshot of the table's label at write time, read from the
       table's current row (or the deleted row for `table_deleted`);
     - `summary jsonb`.
   - **Indexes:**
     - `(tenant_id, occurred_at desc, id desc)`;
     - `(tenant_id, order_id, occurred_at)` where `order_id` is set;
     - `(tenant_id, table_id, occurred_at)` where `table_id` is set;
     - `(tenant_id, actor_user_id, occurred_at)`.
   - **Tenant delete.** `private.tenant_has_rows` skips `public.tenant_activity`, as it
     already skips `private.admin_audit`, so a log alone never blocks a platform delete; the
     cascade removes the log.
     - pgTAP: a tenant whose only rows are log rows can be deleted (no AD005).

3. **Append-only, read only through functions.**
   - `revoke all` (insert, update, delete, truncate, references, trigger and select) on
     `tenant_activity` from `public`, `anon`, `authenticated` and `service_role`.
   - RLS is enabled with **no policy**.
   - All reads go through `manage_activity_feed` and the timeline function
     `manage_order_timeline`. Both are security definer, check role and feature inside, and
     are called by the server after `requireManagePage`. A direct PostgREST select would skip
     `/manage`'s re-auth token, so there is none; stats are read the same way.
   - Rows are written only by the trigger functions (security definer, `search_path ''`, not
     executable by clients).
   - **Known limit.** The table owner (`postgres`) and superusers can always write. The log is
     append-only for every application role; it is not tamper-proof against the database
     owner.
   - pgTAP: a direct select, insert, update, delete or truncate fails for `anon`,
     `authenticated` and `service_role`; rows are deleted only through
     `private.prune_tenant_activity`, `private.reset_demo_tenant` and the tenant-delete
     cascade.

4. **Triggers, so no path skips the log.**
   - **Where.** `orders`, `order_lines`, `payments`, `payment_lines`, `dining_tables`, `areas`
     and `map_elements`.
   - **Shape.** One `AFTER … FOR EACH STATEMENT` trigger per table per event (INSERT, UPDATE
     and DELETE separately, up to 21), each with `REFERENCING` transition tables and no column
     list. Postgres refuses `REFERENCING` on a trigger with more than one event or with
     `UPDATE OF`.
   - **Nothing to log, nothing written.**
     - A trigger returns without writing when its transition table is empty (for example
       `ON CONFLICT DO NOTHING`, or an update that matched 0 rows).
     - An UPDATE whose logged fields didn't change writes nothing: a change of `version` only,
       `bumped_at` only, or `ready_at`/`served_at` alone.
     - `INSERT … ON CONFLICT DO UPDATE` fires both the INSERT and the UPDATE triggers; each
       logs only its own transition rows.
   - **One row per change, not per line.** One batch of lines sent or bumped writes one row
     per order and station.
   - **Every writer is covered:** definers, the service role, and spec 006c's table editor.
   - **TRUNCATE is revoked** on the seven source tables from `anon`, `authenticated` and
     `service_role` (statement triggers don't see a truncate). pgTAP proves each fails.
   - **Seeding is skipped.** `app.demo_reset` or a new `app.seeding` GUC set to `on` mutes the
     triggers **only when `current_user` is neither `anon` nor `authenticated`**.
     `supabase/seed.sql` and `seed-fixtures.sql` set `app.seeding`.
     - pgTAP: an `authenticated` session that sets `app.seeding = on` still writes rows.
     - No public function may call `set_config` on `app.seeding` or `app.demo_reset`.

5. **Actions.** Each action is mapped to the real columns. The summary holds only the changed
   fields, as before and after values.

   | Source | Actions (summary) |
   | --- | --- |
   | `orders` | `order_opened` (table, guests) · `guests_changed` · `bill_requested` / `bill_request_cleared` · `split_set` (parts, base) / `split_cleared` · `order_closed` (total, paid, tips) · `order_cancelled` · `order_moved` (reserved for spec 011) |
   | `order_lines` | `lines_added` (count, names, quantities, unit prices) · `line_changed` (quantity; "note changed" without the text) · `line_removed` (draft) · `lines_sent` (station, batch, count) · `lines_status` (station, from → to, count: preparing, ready, served) · `ticket_bumped` / `ticket_recalled` · `line_voided` (name, quantity, amount, reason) |
   | `payments`, `payment_lines` | `payment_recorded` (amount, tip, method, kind, split part, items count) · `payment_voided` (amount, tip, reason) |
   | `dining_tables` | `table_created` · `table_renamed` · `table_moved` (area, x, y) · `table_resized` (shape, w, h) · `seats_changed` · `table_archived` · `table_deleted` |
   | `areas`, `map_elements` | `area_created` / `area_renamed` / `area_resized` / `area_deleted` · `element_added` / `element_moved` / `element_removed` |

   - **Amounts** are in minor units, with the order's currency.
   - **Excluded:** names of guests, phones, emails and line notes.
   - **Included:** void reasons, which are staff text of at most 200 characters.
   - **Menu edits are out of this log.** Owners and managers make them, and their cache tags
     already show the effect.

6. **Actor.**
   - **Where the uid comes from.** `auth.uid()` reads `request.jwt.claims`, which a chain of
     definer functions doesn't change, so a trigger sees the user who called the outer
     function.
   - **Member:** the uid is an active member of the row's tenant. `actor_kind = 'member'`;
     the role and display name are snapshots at write time.
   - **Admin:** the uid is a platform admin (`private.platform_admins`) and not an active
     member of the tenant. `actor_kind = 'admin'`, `actor_role` null, `actor_name`
     is the fixed label "Platform admin" (there is no admin profile with a name).
   - **Other uid:** any other uid with no active member row (for example turned off in the
     same transaction). `actor_kind = 'member'`, `actor_user_id` kept, role and name null.
   - **System:** no uid: the service role (no `sub`) and jobs.
   - **Guest:** only in reservation and queue rows (AC 7). No guest writes orders today.
   - **Display.**
     - The snapshot name and role are shown.
     - If the user is no longer an active member, "(former staff)" is added.
     - With no name (snapshot null, or a reservation or queue row whose user was removed),
       the row shows "Former staff".
     - The staff filter matches by user id, not by name.
   - pgTAP covers member (the role snapshot survives a later role change), admin, other uid
     and system.

7. **Reservations and queue in the same feed.**
   - One security-definer read function, `manage_activity_feed`, returns the union of
     `tenant_activity`, `reservation_events` and `queue_events`, mapped to the same columns.
   - **Details allowlist.** `reservation_events.details` and `queue_events.details` pass
     through an allowlist: `table_id`, `party`, `from` and `to` times, `direction`, `reason`,
     `order_id`. Every other key is dropped. The rows never carry a name, phone, email, note
     or push subscription.
   - **Names** for reservation and queue rows come from current membership (those tables keep
     no snapshot), with the display rules of AC 6.
   - It is a function, not a view, so the role and feature checks sit in one place.
   - **Bookings and queue are Full only.** On Service, the reservation and queue rows are left
     out, because those features aren't in the plan.
   - **Errors** are those in AC 1: `42501`, `PL001` (detail `pos`), MG015 and MG016.

8. **The screen.**
   - **Filters:**
     - table, listed by label; rows show the `table_label` snapshot, the label the table had
       then; archived tables are listed as "T4 (archived)";
     - order number;
     - staff member, including removed members from the snapshots, matched by user id;
     - action group, all shown by default:
       - Orders;
       - Lines: `lines_added`, `line_changed`, `line_removed`, `lines_sent`, `line_voided`;
       - Kitchen: `lines_status`, `ticket_bumped`, `ticket_recalled`;
       - Payments, Tables, Bookings, Queue;
     - a date range in the tenant's timezone, last 7 days by default.
   - **Filter mapping across sources.**
     - Staff: `actor::text` equals the user's uuid (for activity rows, `actor_user_id`).
     - Table: for reservation and queue rows, `details->>'table_id'` or the reservation's or
       entry's `table_id`.
   - **Paging.**
     - Keyset on `(occurred_at desc, source, id::text desc)`, with `source` in `activity`,
       `reservation` or `queue`; 50 rows per page.
     - The cursor is opaque to the client and validated by a Zod schema before it reaches the
       function; a bad cursor raises the invalid-filter code (AC 1).
     - New indexes `(tenant_id, at desc, id desc)` on `reservation_events` and `queue_events`.
     - The feed returns only rows from the last 12 months, from every source.
   - **Each row shows:** time, who (AC 6, or "System" or "Guest"), the action in words, the
     table, the order number, and the before and after summary.
   - **Order timeline.** It opens from the log and from the POS bill.
     - The bill link shows for owner and manager only.
     - It goes through `/manage`'s re-auth like any `/manage` page.
     - It lists the order's own rows plus the reservation or queue rows that seated it.
     - **The link.** 006f recreates `public.reservation_arrived` (spec 004) and
       `public.queue_seat` (spec 005) from their latest bodies at implementation time, so the
       `arrived` and `seated` events write `details.order_id` when they open the order. The
       timeline joins on it.
     - Rows written before 006f have no `order_id` and aren't linked to their order.

9. **Retention.**
   - Rows older than 12 months are deleted by `private.prune_tenant_activity()`, which the
     nightly job of spec 007 calls. Until 007 schedules it, nothing is pruned, but the feed
     never shows older rows (AC 8).
   - Q-K (legal texts and retention) was accepted with its recommendation but gives no number
     for staff activity. The 007 privacy text states the 12 months.
   - pgTAP: a row of 13 months is pruned and a row of 11 months stays.

10. **Demo.**
    - 006f does `create or replace` of `private.reset_demo_tenant` from its latest body at
      implementation time (today `20270106000100_kitchen_role.sql`; 006b's
      `20270107000200` if PR #166 merges first).
    - The demo tenant's log is deleted while `app.demo_reset` is on.
    - A believable recent log is then inserted, after the seeded orders and tables, with ids
      taken from them: a few lines, a void, payments with tips and a table move.
    - pgTAP: after a reset the demo log is non-empty, dated today, and every row's order exists.

11. **Failure, performance and concurrency.**
    - **Failure: closed.** If the log insert fails, the source write rolls back, because a
      missing row would make the log untrustworthy.
      - The trigger functions only insert. They read nothing a client controls beyond the
        transition rows, and pgTAP covers every action, so a failure means a bug that tests
        catch.
    - **Overhead.** One insert per statement on hot POS paths. A 20-line send is measured with
      and without the triggers, and the overhead is recorded in the plan (task F1).
    - **Concurrency.** The log takes no locks beyond its own insert. Rows written in the same
      transaction are ordered by `id`.

12. **Tests.**
    - **pgTAP:**
      - every action in AC 5, written through the real definers;
      - no row for empty transition tables and for unlogged-field updates;
      - the actor kinds (member, admin, other uid, system);
      - append-only and no direct read for `anon`, `authenticated` and `service_role` (AC 3);
      - TRUNCATE refused on the seven source tables;
      - the seeding GUC ignored for `authenticated`;
      - isolation: tenant A's owner reads none of tenant B's rows through the feed;
      - waiter, host and kitchen get `42501`; a plan without `pos` gets `PL001`;
      - a bad filter or cursor gets MG015; an unknown or other tenant's order gets MG016;
      - the feed's details allowlist, and no bookings or queue on Service;
      - the timeline links through `details.order_id`;
      - retention, the demo reset, seeding writing nothing, and a log-only tenant delete.
    - **Playwright:**
      - the screen with each filter, groups and paging;
      - the order timeline from the log and from the bill (owner sees the link, waiter
        doesn't);
      - 403 for waiter, host and kitchen;
      - Menu-plan gating.

## Out of scope

- Logging menu, settings, hours, money display and staff changes. Staff changes have their
  own rules, and the platform's `admin_audit` covers admin actions.
- Logging the sold-out switch (left for later).
- Exporting the log.
- Undo.
- Alerts.
- Discount and reopen actions, which have no feature yet.

## Data

| Table / function | Change | Read | Write |
| --- | --- | --- | --- |
| `tenant_activity` (new) | AC 2; all grants revoked, RLS with no policy | only through the two functions below | trigger functions only; deleted by retention, demo reset, tenant delete |
| `manage_activity_feed` (new) | union with `reservation_events`, `queue_events`; allowlist; filters; keyset | owner, manager (`pos`; bookings and queue on Full) | — |
| `manage_order_timeline` (new) | one order's rows plus the linked `arrived` / `seated` events | owner, manager (`pos`) | — |
| 21 statement triggers (new) | AC 4 | — | — |
| `orders`, `order_lines`, `payments`, `payment_lines`, `dining_tables`, `areas`, `map_elements` | TRUNCATE revoked from `anon`, `authenticated`, `service_role` | — | — |
| `reservation_events`, `queue_events` | index `(tenant_id, at desc, id desc)` | — | — |
| `reservation_arrived`, `queue_seat` | recreated; write `details.order_id` | — | — |
| `private.tenant_has_rows` | skips `tenant_activity` | — | — |
| `private.prune_tenant_activity` (new) | deletes rows older than 12 months | — | nightly job (spec 007) |
| `private.reset_demo_tenant` | deletes and reseeds the demo log | — | — |
| `seed.sql`, `seed-fixtures.sql` | set `app.seeding` | — | — |
| `MANAGE_ERROR_CODES` | MG015, MG016 (`42501` and `PL001` reused) | — | — |

## Open questions

None. The owner's defaults are applied: owner and manager, Service and Full, 12 months, and
a demo log reset nightly. U16 already covers the bill link into `/manage/activity`.
