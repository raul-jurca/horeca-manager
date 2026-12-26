# Spec 009, amendment 3: subscriptions by hand, deactivating a restaurant, and usage

Author: product owner (owner scope and confirmed defaults, 2026-12-25, drafted by tech lead) · Status: approved 2026-12-26, with the product-owner and tech-review edits applied · Amends `docs/specs/009-platform-admin.md` and amendments 1 and 2 (approved)

## Problem

The platform admin creates restaurants, invites owners and assigns plans (amendment 2),
but nothing records whether a restaurant pays. The admin also can't stop a restaurant
without deleting it, and deleting works only while it is empty. They can't see how much a
restaurant uses the product either.

The owner set the scope on 2026-12-25 and confirmed its defaults:
- overdue is a badge only;
- "without a subscription" means complimentary;
- deactivation is included.

There are no payments. Stripe comes later and must write the same fields through the
same function.

## Delivery

Phase 10 ships this amendment as part 009c, in three PRs (see "PR split"):
- **009c1:** the database.
- **009c2:** billing and deactivation in the app.
- **009c3:** usage, the overview, the e2e tests and the docs.

## Changes to spec 009 and amendment 2

1. **Out of scope** (amendment 2, change 1). "Suspending or deleting tenants, billing and
   payments" becomes "payments, invoices, billing emails, and deleting a restaurant that
   has data". Suspending (deactivating) and billing by hand are now in scope.
2. **AC 19 (audit).** The list of audited admin writes gains these actions:
   - `set_tenant_billing`;
   - `mark_tenant_paid`;
   - `deactivate_tenant`;
   - `reactivate_tenant`.
3. **AC 18 (tenant list).** The list gains these columns, filters and fields:
   - a billing column and the status filters below;
   - each row carries the billing state and `deactivated_at`.

   Search, paging (50 rows) and the order (oldest first) stay as they are.

## User stories

- As the **platform admin**, I record each restaurant's billing period and next billing
  date. I press "Mark as paid" when money arrives, and I see at a glance who is due or
  overdue.
- As the **platform admin**, I can make a restaurant complimentary: it keeps its plan
  and is never billed.
- As the **platform admin**, I deactivate a restaurant that stopped paying or asked to
  pause, without losing its data. Later I reactivate it.
- As the **platform admin**, I see how much each restaurant uses the product, and which
  restaurants are the most and the least active.
- As a **guest**, I see that a deactivated restaurant is temporarily closed, instead of an
  error.
- As **staff** of a deactivated restaurant, I'm told the restaurant is deactivated when I
  try to sign in. Screens I already have open stop working.

## Acceptance criteria

### A. Manual subscription (009c1, 009c2)

1. **Fields.** `tenants` gets these columns:
   - `billing_period`: `monthly` or `yearly`, null when not set;
   - `next_billing_on`: a date, null when not set;
   - `billing_anchor_day`: 1 to 31, null when not set. It is never typed by hand. Each
     caller of the write path passes it (AC 2): setting a date passes the day of that
     date, and Mark as paid passes the stored anchor unchanged. See AC 3 for why.
   - `complimentary`: boolean, not null, default false.

   **Constraints:**
   - complimentary rows have the other three fields null;
   - `billing_period`, `next_billing_on` and `billing_anchor_day` are either all set or
     all null.

   **Defaults for existing rows:**
   - after the migration every tenant is "Billing not set", except the demo tenant,
     which becomes complimentary;
   - `private.reset_demo_tenant` keeps the demo complimentary;
   - the seed makes the `e2e-*` tenants complimentary, apart from the ones the billing
     e2e uses.

   **Access:** no client grant on any of the four columns. Anon never reads them.
2. **One write path.**
   - `private.tenant_billing_apply(p_tenant_id, p_billing_period, p_next_billing_on,
     p_billing_anchor_day, p_complimentary, p_actor_id, p_source)` is the only code that
     writes the four fields.
     - It validates them, locks the tenant row and writes one `private.admin_audit` row.
     - That row's `details` holds `from`, `to` and `source`.
     - It is not executable by any client role.
     - The anchor is a parameter, never re-derived from the date. Otherwise Mark as paid
       on 31 Jan would store 28 Feb with anchor 28, and the next press would give 28 Mar.
       The AC 1 constraints stay: the anchor is 1 to 31, and all-or-nothing with the
       period and the date.
   - Two admin functions call it. Both are service-role only and take `p_admin_user_id`
     first, like every admin function since spec 010 (`adminRpc`):
     - `admin_set_tenant_billing(p_admin_user_id, p_tenant_id, p_billing_period,
       p_next_billing_on, p_complimentary)` passes the day of the typed date as the anchor;
     - `admin_mark_tenant_paid(p_admin_user_id, p_tenant_id, p_expected_next_billing_on)`
       passes the stored anchor.
   - Stripe, later, calls `tenant_billing_apply` from its server-only webhook with
     `p_source = 'stripe'` and its own anchor. Out of scope here; see "Notes for later".
   - **Plans get the same seam** (owner Q-H, 2026-12-25: "keep plan assignment in one
     place so a future Stripe webhook can call the same function").
     - New `private.tenant_plan_apply(p_tenant_id, p_plan_code, p_actor_id, p_source)`,
       with no client grant.
     - It validates the plan, locks the row, writes `tenants.plan_code`, calls
       `private.notify_plan`, and writes one audit row `set_tenant_plan` with `from`, `to`
       and `source`. Setting the same plan again is a no-op with no row, as today.
     - It is the only writer of `tenants.plan_code`, apart from the demo dropdown
       (`set_demo_plan`) and the demo reset (`reset_demo_tenant`), which touch only the
       demo tenant.
     - `public.admin_set_tenant_plan(p_admin_user_id, p_tenant_id, p_plan_code)` keeps its
       signature and behaviour, and calls it with `p_source = 'admin'`.
3. **Mark as paid advances one period.**
   - It needs a set, non-complimentary billing. Otherwise it fails with `invalid_input`,
     detail `billing`.
   - **Double-click guard.** The caller passes the date it showed. A mismatch fails with
     `stale_billing` (AD012), so a second click never moves the date twice.
   - The new date is one period after the **current `next_billing_on`, not after
     today**. An admin paid for one overdue period therefore still sees "Overdue" when two
     periods were missed.
   - **Month-end rule.** The day is `billing_anchor_day`, clamped to the last day of the
     target month.
     - Anchor 31, monthly: 31 Jan → 28 Feb (29 in a leap year) → 31 Mar → 30 Apr.
     - Anchor 29 Feb, yearly: 29 Feb 2028 → 28 Feb 2029 → 28 Feb 2030 → 28 Feb 2031 →
       29 Feb 2032.
     - The anchor is what stops the date from drifting. Plain `date + interval '1 month'`
       would turn 31 Jan into 28 Feb and then 28 Mar.
     - A pure function `nextBillingDate(date, period, anchorDay)` in
       `apps/web/lib/domain/billing/` does the same for the form preview ("Next: 31 Mar
       2027").
     - **Dates are strings.** `nextBillingDate` and `billingState` take and return ISO
       `"YYYY-MM-DD"` strings and never build a local-time `Date`. The server computes
       "today" per tenant with `Intl` in `tenants.timezone`, the same day SQL gets from
       `now() at time zone timezone`.
     - **One case table.** The cases live in one JSON fixture in `packages/shared`
       (for example `packages/shared/src/billing-cases.json`). Vitest reads it, and a
       Vitest check fails if the case rows in `supabase/tests/026_billing.test.sql` differ
       from it, so the TypeScript and the SQL can't drift apart.
     - pgTAP: three monthly Mark-as-paid presses from 31 Jan give 28 Feb (29 in a leap
       year), 31 Mar and 30 Apr, and the anchor stays 31.
4. **Billing state** is derived from the tenant's own local date (`now() at time zone
   tenants.timezone`). It is never stored, so it can't go stale. The states are:
   - `complimentary`, with the badge "Complimentary";
   - `not_set`, with the badge "Billing not set";
   - `overdue`, when today is after `next_billing_on`, with the badge "Overdue by N
     days" ("Overdue by 1 day" for 1), so the admin sees how late it is;
   - `due_soon`, when `next_billing_on` is today or within the next 7 days, with the
     badge "Due today" (0 days), "Due tomorrow" (1) or "Due in N days" (2 to 7);
   - `ok`, with no badge, only the date.

   The badges are `StatusPill`s with a word, never colour alone. A pure
   `billingState(today, tenant)` in `lib/domain/billing/` computes the state and the
   number of days. The SQL in `admin_list_tenants` computes the same states for the
   filters. The shared JSON fixture (AC 3) keeps the two the same and covers at least 0,
   1, 7 and 8 days ahead, and overdue by 1 day.
5. **Overdue locks nothing.** An overdue restaurant works exactly as before. The badge on
   the admin list and on the detail page is the only effect (owner default, 2026-12-25).
6. **Admin UI.**
   - **Detail page.** A Billing card shows the period, the next billing date with its
     badge, and the anchor day as "Bills on day 31", clamped. It has:
     - an Edit form: a Complimentary switch, a period select and a date. Turning
       Complimentary on hides and clears the other two.
     - a "Mark as paid" button with a confirmation that names the new date.
     - "Last marked paid: <date> by <admin>", from the latest `mark_tenant_paid` audit row,
       or "Never marked paid". There is no payment table, so this is the admin's only
       confirmation that a payment was recorded.
   - **List.** A "Billing" column with the badge and the date, and a billing filter: All,
     Due soon, Overdue, Complimentary, Not set.
   - **Created date.** The list already shows it (amendment 2, AC 18). The detail page
     shows it too.
   - The filter is a URL parameter, parsed in `lib/admin/list-params.ts`. A bad value
     falls back to All.
7. **Audit.** Each write is one audit row, with the old and new period, date and
   complimentary values.
   - Setting the same values again is a no-op and writes no row, like
     `admin_set_tenant_plan`.
   - The detail page's audit list (AC 19) shows these rows.

### B. Deactivate and reactivate (009c1, 009c2)

8. **Field and functions.**
   - `tenants.deactivated_at timestamptz`, null while active. Anon and authenticated get
     a select grant on it, because the public pages and the gate must read it.
     - `tenants` keeps its column-level grants (20270107000000). `deactivated_at` is the
       only new column with a client grant: a select grant. No client role gets update on
       any of the new columns, so an owner can't change them.
   - `admin_set_tenant_active(p_admin_user_id, p_tenant_id, p_active, p_reason)`:
     - service role only, audited as `deactivate_tenant` or `reactivate_tenant`;
     - `details` holds the optional reason, up to 200 characters;
     - setting the current state again is a no-op with no audit row.
   - **The demo tenant is refused** with `tenant_is_demo` (AD011). The nightly reset owns
     it.
   - Deactivating keeps every row: orders, menu, staff, bookings, queue entries and
     invites.
9. **Staff lose access at once.** This extends ADR 0014's "one place" rule from the member
   to the tenant.
   - A new `private.tenant_is_active(tenant_id)` is checked in the places that decide
     staff access:
     - `private.is_member` and `private.has_role`, which already cover every RLS policy,
       every definer built on them, `pos_require_role` and the `realtime.messages`
       policy;
     - `public.member_context`, so the gate gets no row;
     - every function that reads `tenant_members.active` directly instead of going
       through them. Today those are `private.manage_require`, `private.manage_access`,
       `public.manage_open_session`, `public.touch_member_seen` and
       `public.update_my_display_name`.
   - `private.tenant_is_active` is `stable`, `security definer`, with
     `search_path = ''`.
   - **Catalog check.** A pgTAP test scans `pg_proc.prosrc` for reads of the
     `tenant_members` `active` column under any table alias (not the literal text
     `m.active`). It fails on any reader that neither calls `tenant_is_active` nor is on
     an explicit allowlist. Each allowlist entry has a one-line reason. The list starts
     with these, which count members or edit staff, where the tenant state doesn't gate
     anything:
     - `private.staff_active_members`: counts active staff against the plan limit;
     - `public.admin_plan_usage`: platform admin count of the same;
     - `public.manage_list_staff`: lists staff for the manager, who is already gated;
     - `private.staff_target`: loads the member a staff edit targets;
     - `public.manage_set_member_active`: the staff edit itself;
     - `public.my_membership_off`: tells a turned-off member why, and must work for any
       tenant;
     - `public.accept_invite`: gated by IV011 (below) instead;
     - `public.manage_activity_actors`: the activity filter's actor list, behind gated
       access;
     - `private.seed_activity_log`: demo seed;
     - `private.reset_demo_tenant`: demo reset; the demo can't be deactivated;
     - the `private.manage_sessions_revoke` trigger: revokes sessions, never grants.

     The implementer checks each schema-qualified name against the latest migration and
     keeps the reasons true.
   - **Open /manage sessions.** In the same transaction, deactivating sets `revoked_at` on
     every live `private.manage_sessions` row of the tenant. A reactivation does not bring
     them back: owners and managers enter their password again.
   - **Open screens.** Deactivating and reactivating send one `private.notify_plan(tenant)`
     broadcast on `tenant:<id>:plan`, the same path as a plan change.
     - Open `/pos` and `/manage` screens already refresh on it (spec 013). After the
       refresh, the gate answers with the deactivated page.
     - A screen that misses the broadcast fails on its next action or Realtime join,
       because RLS and the definers already refuse.
     - A private Realtime channel that is already joined keeps receiving until it rejoins,
       so a guest-cancel broadcast can still reach such a screen. This is accepted: every
       write from it is refused.
   - **The gate.**
     - `lookupTenantId` also returns `deactivated_at`, with the same 30-second cache.
     - For a staff area of a deactivated tenant, the gate answers 403 with a new
       `tenant-off` route handler: "<Restaurant> is deactivated on this platform. Contact
       the platform administrator."
     - This happens before `member_context`, so even a member gets this page and not
       "access denied".
     - A `/manage` request also revokes the manage cookie.
   - **Sign-in.** The tenant sign-in action at `/r/<tenant>/login` refuses a deactivated
     tenant with the same message. It signs nobody in and does not burn the
     password-attempt limit.
     - The Supabase Auth session of a user who is already signed in is kept, because the
       user may belong to other restaurants.
     - `/r/<tenant>/account` is a staff area and answers with the same page.
   - **Invites.** `admin_invite_owner`, `admin_send_invite` and `manage_invite_staff`
     refuse a deactivated tenant with `tenant_deactivated` (AD010, or MG018 for
     `manage_*`). `accept_invite` refuses it with IV011.
10. **Public pages say "temporarily closed".**
    - For a deactivated tenant, the proxy rewrites every public path (home, menu, menu
      item, `/book`, `/queue`, `/queue/screen`) to a `tenant-closed` route handler. It
      answers:
      - **503** with `Retry-After: 86400`, so search engines keep the pages as a
        temporary outage;
      - `noindex`, as the `X-Robots-Tag: noindex` header, with `Cache-Control: no-store`;
      - "<Restaurant> is temporarily closed. Online menu, booking and queue are paused."
    - The service worker must not cache the 503. The `tenant-off` page (AC 9) sends the
      same two headers.
    - The sitemap leaves deactivated tenants out.
    - The page uses no tenant data other than the name.
11. **Guest links keep working, with a notice.**
    - The private booking link `/book/<token>` (`reservation_lookup`) and the queue live
      page `/queue/<token>` (`queue_live`) still show the guest's own booking or place.
      They are exempt from the AC 10 rewrite and still allow:
      - cancelling (`reservation_cancel_guest`);
      - leaving (`queue_leave`);
      - the `.ics` file.
    - **The notice.** Both pages show "The restaurant is temporarily closed online.
      Contact it directly: <phone>." With no phone set, the sentence ends at "directly."
      - The phone comes only from the exempt readers. `reservation_lookup` already returns
        `restaurant_phone`.
      - `queue_live` doesn't return it today. 009c1 drops and recreates it with a
        `restaurant_phone` column at the end, from `tenants.phone`. It is the restaurant's
        public number, not a guest's.
    - **Only the exempt readers.** For a deactivated tenant, these two pages call only
      `reservation_lookup`, `reservation_cancel_guest`, `queue_live` and `queue_leave`,
      plus the `.ics` route, and show no ETA.
      - They never call `queue_status`, `queue_areas`, `queue_eta_inputs` or
        `reservation_public_config`. Those go through `private.qu_public_tenant` or
        `private.res_public_tenant`, which raise QU010 or RS011 (below), so the exempt
        pages would break.
      - A pgTAP or Vitest case loads both pages' data for a deactivated tenant and passes.
    - Every new booking or join is refused: `private.res_public_tenant` and
      `private.qu_public_tenant` raise `tenant_deactivated` (RS011 and QU010). This covers
      `reservation_availability`, `reservation_create_guest`, `queue_join` and
      `queue_screen`.
    - **Decision: no automatic cancel.** Deactivating cancels no booking and no queue
      entry and sends no message, because the owner asked to keep the data. The
      confirmation dialog shows the counts (AC 13) so the admin can tell the restaurant.
      Owner choice Q1.
12. **Jobs and other effects.**
    - The demo reset can't meet a deactivated tenant (AC 8).
    - The activity-log pruning (`private.prune_tenant_activity`) and phase 11's guest-data
      erasure **do** run for deactivated tenants. Retention and GDPR don't pause.
    - The usage snapshot (AC 17) includes them, with `active = false`.
    - Queued outbox messages of a deactivated tenant are still delivered by `deliver`.
      Only guest-triggered ones can still appear (a guest cancel).
    - The plan, billing, name, timezone and currency can still be changed while
      deactivated.
    - `admin_delete_tenant` is unchanged. It deletes only an empty restaurant, active or
      not. A deactivated restaurant with data can't be deleted.
    - **Snapshots don't count as data.** `private.tenant_has_rows` scans every table with
      a `tenant_id` column, so after one nightly run every restaurant would hold
      `tenant_usage_daily` rows and could never be deleted (AD005). 009c1 replaces it from
      its latest body (`20270112000000_activity_log_schema.sql`) and excludes
      `private.tenant_usage_daily`, as `private.admin_audit` is already excluded.
13. **Admin UI.**
    - The detail page has "Deactivate restaurant", with a reason (optional) and a
      confirmation. The confirmation shows:
      - the open orders;
      - the bookings from today on (`requested` or `booked`);
      - the people waiting in the queue;
      - the active staff.
    - **The counts come from** `admin_tenant_deactivation_impact(p_admin_user_id,
      p_tenant_id)`.
      - It is service role only, with the platform-admin check, and returns counts only.
      - It returns open orders, bookings from today on in the tenant's timezone with
        status `requested` or `booked`, waiting queue entries, and active staff.
    - A deactivated restaurant shows a "Deactivated" `StatusPill` with the date, and a
      "Reactivate" button.
    - The list filters by status: **Active** (the default), Deactivated and All. A
      deactivated row shows the "Deactivated" pill.
    - Both actions refresh the `tenant:<slug>` and `tenants` cache tags. The proxy's
      30-second tenant cache is the known delay for public pages.
    - The demo tenant's detail page hides the button.

### C. Usage (009c1, 009c3)

14. **One admin-only definer for live counts.**
    - `admin_usage(p_admin_user_id, p_days, p_tenant_id default null)` is service role
      only.
      - `p_days` must be 7, 30 or 90; anything else is `invalid_input`, detail `days`.
      - It returns one row per tenant: every tenant when `p_tenant_id` is null, or that one
        tenant. An unknown id is `not_found`.
    - Each row holds:
      - **orders:** closed, paid orders in the window, counted with `private.stats_orders`
        by service day, the same rule as the /manage dashboard (ADR 0017). The window is
        the `p_days` service days ending today, in the tenant's timezone.
      - **revenue:** `jsonb` `{ "<currency>": minor }` from the same rows. It is never
        summed across currencies, and tips are excluded, as in the stats.
      - **reservations:** rows created in the window, any status.
      - **queue joins:** `queue_entries` joined in the window, online and walk-in.
      - **outbox messages:** `notifications` created in the window, total and per status.
      - **active staff:** active members, and the plan's `max_staff` (null means
        unlimited), counted the same way as `admin_plan_usage`.
      - **menu items** and **tables:** not archived.
      - **last activity:** the latest of these:
        - a member's `last_seen_at`;
        - `tenant_activity.occurred_at`;
        - a reservation's `created_at`;
        - a queue entry's `joined_at`.
      - **active:** whether the tenant is active, plus `is_demo`.
    - It reads no guest names, phones or emails, and no staff names. It returns counts and
      sums only.
15. **Usage tab.**
    - The detail page gets tabs (`LinkTabs`, `?tab=`): Overview (today's content), Billing
      and Usage.
    - Usage has a 7, 30 or 90 days switch (`?days=`). It shows the counts from AC 14 in a
      `DescriptionList`, plus one revenue line per currency, formatted with that
      currency's ISO code (the spec 009 amendment 1 rule for "another currency").
    - Active staff reads "3 of 5", or "3 (no limit)".
    - While it loads, the tab shows a spec 014 skeleton inside its own `Suspense`.
16. **Platform overview at `/admin`.**
    - Above the tenant list, for the last 30 days, from `admin_usage(…, 30)`:
      - the number of restaurants: active, deactivated, complimentary, overdue;
      - totals: orders, reservations, queue joins, and revenue per currency;
      - the **5 most active** and the **5 least active** restaurants.
    - **Active** means orders + reservations + queue joins in the window. The demo and
      deactivated restaurants are left out of both rankings.
      - Ties go to the oldest restaurant first.
      - A restaurant with zero activity appears among the least active.
    - Each ranked row links to its Usage tab.
    - The totals are computed in the server code from the definer's rows, never in the
      browser, and are summed per currency only.
17. **Nightly snapshot.**
    - **The table.** `private.tenant_usage_daily` has:
      - the key `(tenant_id, day)`;
      - `slug`, `name`, `plan_code`, `active`, `complimentary`, `is_demo`;
      - the counts from AC 14 for that one service day;
      - `revenue jsonb`;
      - `taken_at`.

      `tenant_id` has **no foreign key**, so the history survives `admin_delete_tenant`,
      and `slug` and `name` keep who it was. RLS is on, with no policy and no client
      grant.
    - **The job.** `private.snapshot_tenant_usage(p_day date default null)` is
      executable by `service_role` only.
      - For every tenant it upserts the row of `p_day`, or of the tenant's local
        yesterday when null.
      - It returns the number of rows written.
      - It is idempotent: a second run of the same day overwrites with the same values.
    - **The reader.** `admin_usage_history(p_admin_user_id, p_months)` takes 1 to 24
      months. It returns monthly totals per currency, including deleted restaurants, for a
      "Last 12 months" table on the overview. It leaves out rows with `is_demo`, because
      the nightly reset fills the demo with fake activity.
    - **How the job is called.** PostgREST doesn't expose the `private` schema, so the
      job can't be called through the API.
      - The phase 11 nightly GitHub Actions workflow runs it with `psql` and the
        database connection string, kept as the repository secret `SUPABASE_DB_URL`:
        `psql "$SUPABASE_DB_URL" -c "select private.snapshot_tenant_usage();"`.
      - Phase 11 calls `private.reset_demo_tenant` and `private.prune_tenant_activity` the
        same way. No public wrapper is added, so nothing new is reachable through the API.
      - That connection runs as the database owner, not as a client role. The
        `service_role` grant stays for server code.
      - Until then it isn't scheduled. The history table shows "No history yet", and the
        live figures (AC 14 to 16) don't depend on it.
      - The README documents the same SQL line, to run it by hand.
      - No pg_cron, no new service and no new dependency.

## Tests

18. **pgTAP** (new files `026_billing.test.sql`, `027_tenant_deactivation.test.sql`,
    `028_usage.test.sql`):
    - **Billing**
      - Every new `admin_*` function refuses a non-admin id and the tenant's own owner
        with `42501`. `authenticated` and `anon` have no execute grant.
      - `tenant_billing_apply` and `tenant_plan_apply` have no client grant.
      - The column constraints hold: complimentary with a date is refused, and so is a
        partly set billing.
      - The month-end case table runs, and `mark_tenant_paid` advances one period.
      - Three monthly Mark-as-paid presses from 31 Jan give 28 or 29 Feb, 31 Mar and
        30 Apr.
      - One admin plan change writes exactly one `set_tenant_plan` audit row with
        `source = 'admin'`. Setting the same plan writes none.
      - `stale_billing` on a wrong expected date.
      - A no-op writes no audit row, and each real write writes exactly one.
    - **Deactivation**
      - The demo is refused (AD011).
      - On a deactivated tenant:
        - `is_member`, `has_role` and `member_context` are false or empty for an
          active owner;
        - a POS definer (`pos_open_order`) and a manage definer refuse;
        - a live manage session is revoked;
        - `manage_open_session` refuses;
        - `queue_join` and `reservation_create_guest` raise QU010 and RS011;
        - `reservation_lookup` and `reservation_cancel_guest` still work;
        - `queue_live` (with `restaurant_phone`) and `queue_leave` still work.
      - `admin_tenant_deactivation_impact` refuses a non-admin, and returns the four
        counts for seeded rows.
      - One broadcast per state change.
      - Reactivating restores access, but not the revoked manage sessions.
      - The catalog check from AC 9.
      - Another tenant is unaffected (tenant isolation).
    - **Usage**
      - `admin_usage` refuses non-admins.
      - Revenue in two currencies stays two keys.
      - Counts match seeded rows.
      - `p_days` outside 7, 30 and 90 is refused.
      - `tenant_usage_daily` has no client grant and no foreign key.
      - A tenant with only a snapshot row is still empty: insert a snapshot row first,
        then `admin_delete_tenant` succeeds and the row survives.
      - `admin_usage_history` leaves out demo rows.
      - The snapshot job is idempotent and executable by `service_role` only.
19. **Vitest**
    - `nextBillingDate` and `billingState` against the shared JSON fixture, and a check
      that `026_billing.test.sql` holds the same case rows.
    - The badge wording: Due today, Due tomorrow, Due in N days, Overdue by N days.
    - The list-params billing and status filters.
    - The overview's per-currency totals and its ranking (ties, demo and deactivated left
      out).
    - The gate: a deactivated tenant's staff path goes to `tenant-off`, a public path to
      `tenant-closed`, and the private booking and queue links are not rewritten.
    - The sign-in action refuses a deactivated tenant.
    - The booking and queue guest pages load for a deactivated tenant through the exempt
      readers only, with the notice and the phone (or without the phone).
20. **Playwright**, in the serial admin project, on a restaurant the test creates
    (`run-<run id>`, as in amendment 2), on desktop and tablet:
    - **Billing.** The admin sets monthly billing with a date 3 days ahead, and the list
      shows "Due in 3 days". Mark as paid moves the date one month. Setting Complimentary
      shows the badge, and the "Complimentary" filter lists the restaurant.
    - **Deactivation.**
      - The admin creates the restaurant, invites and accepts an owner through the
        existing invite helpers, and deactivates it.
      - Its public page answers 503 with "temporarily closed".
      - The owner, signing in, sees the deactivated message.
      - An already open `/pos` page of the owner shows the `tenant-off` page after the
        broadcast.
      - Reactivating brings the public page back, and the owner can sign in.
      - The demo tenant's detail page has no Deactivate button.
    - **Usage.** On `e2e-format`, which has a closed RON order (spec 009, AC 12), the
      Usage tab for 30 days shows at least 1 order and a RON revenue line. The overview
      lists totals and the two rankings.
    - **Cleanup.** The test deletes its restaurant, which is possible only while empty.
      The owner membership makes it not empty, so the deactivation flow uses a second
      restaurant and leaves it deactivated. CI starts from a fresh database each time, and
      locally `pnpm db:reset` clears it, the same accepted rule as amendment 2.

## Out of scope

- Payments, Stripe, invoices, receipts, taxes, prices of plans, currency of the
  subscription itself.
- Emails or in-app messages about billing (due, overdue, paid) or about a deactivation.
- Locking anything when overdue (AC 5).
- Automatic deactivation, and cancelling bookings or queue entries on deactivation
  (AC 11, Q1).
- Deleting a restaurant that has data.
- Usage charts. The tab and the overview are numbers and tables.
- Usage for single days other than the three windows.
- Exporting usage.

## Screens and flows

`docs/design/SCREENS.md` has no platform admin screen. The admin area is built from the
`components/ui` design system, as in phase 9b:
- `DataTable`, `StatusPill`, `DescriptionList`, `LinkTabs`, `Select`, `Switch`, `Modal`;
- `Notice`, `EmptyState`, `PendingButton`;
- the spec 014 skeletons.

There is no conflict to report.

- **`/admin`:** the overview, with counts, totals per currency, the two rankings and the
  history table; then the tenant list with search, status filter, billing filter and pages.
- **`/admin/tenants/[id]`:** tabs Overview, Billing and Usage. The deactivation controls
  are on Overview.
- **New route handlers:** `/r/[tenant]/tenant-off` (403) and `/r/[tenant]/tenant-closed`
  (503), next to `access-off` and `not-in-plan`.

## Data

| Entity | Change | Read | Write |
| --- | --- | --- | --- |
| `tenants` | + `billing_period`, `next_billing_on`, `billing_anchor_day`, `complimentary` (AC 1) | platform admin through `admin_list_tenants` and detail definers; no client grant | `private.tenant_billing_apply` only (via `admin_set_tenant_billing`, `admin_mark_tenant_paid`; Stripe later) |
| `tenants` | + `deactivated_at` | anon, authenticated (column grant) | `admin_set_tenant_active` |
| `private.tenant_usage_daily` | new (AC 17); no FK to `tenants` | `admin_usage_history` (platform admin) | `private.snapshot_tenant_usage` (service role, nightly from phase 11) |
| `private.admin_audit` | four new actions | as today | the functions above |
| `private.manage_sessions` | revoked on deactivation | as today | `admin_set_tenant_active` |
| `tenants.plan_code` | write path moved | as today | `private.tenant_plan_apply` (via `admin_set_tenant_plan`; Stripe later); the demo dropdown and demo reset as today |
| deactivation counts | new reader `admin_tenant_deactivation_impact` (AC 13) | platform admin, counts only | none |
| `queue_live` output | + `restaurant_phone` (AC 11) | as today (token holder) | none |

The admin functions `admin_list_tenants` and the detail reader return the new fields.
`admin_list_tenants` gains `p_status` (`active`, `deactivated` or `all`) and `p_billing`
(`all`, `due_soon`, `overdue`, `complimentary` or `not_set`). It is dropped and created
again with the new signature, as spec 010 did.

**New error codes:**
- AD010 `tenant_deactivated`;
- AD011 `tenant_is_demo`;
- AD012 `stale_billing`;
- MG018 `tenant_deactivated`;
- IV011 `tenant_deactivated`;
- RS011 `tenant_deactivated`;
- QU010 `tenant_deactivated`.

All seven are free on main: AD ends at AD009, MG at MG017, IV at IV010, RS at RS010 and
QU at QU009 (the `*099` codes are the generic fallbacks).

**ADRs:**
- **0019**, a deactivated tenant is enforced in `is_member` and `has_role`. It extends
  0014 and covers the gate pages and the guest-link exemption.
- **0020**, billing and plans each have one write path, and the billing state is derived, not stored. It covers the
  anchor day and the Stripe seam (`tenant_billing_apply`, `tenant_plan_apply`).

## PR split

Each PR stays under 50 files.

- **009c1, database (about 12 files).** It contains:
  - the migrations: billing columns and functions; deactivation, including the helper
    changes; usage, with the definer, the snapshot table, the job and the history reader;
  - the seed and demo-reset updates;
  - the three pgTAP files;
  - the regenerated `db.types.ts`;
  - the shared Zod schemas and constants: billing periods, filters, error codes.
- **009c2, billing and deactivation in the app (about 35 files).** It contains:
  - `lib/domain/billing` with its tests;
  - the list params and filters;
  - the admin actions and their tests;
  - the Billing tab and the deactivation controls;
  - the gate changes, `tenant-off` and `tenant-closed`, with their tests;
  - the sign-in refusal;
  - the guest-link notices;
  - the sitemap filter;
  - the billing and deactivation e2e.
- **009c3, usage and docs (about 20 files).** It contains:
  - the Usage tab, the overview and its server totals and ranking, with tests;
  - the usage e2e;
  - the README: Platform admin billing, deactivation, usage, and the snapshot SQL line;
  - ADRs 0019 and 0020;
  - the ROADMAP row.

Reviews: code-reviewer on all three. security-reviewer on 009c1 and 009c2, because they
touch SQL, auth, the gate and tenant resolution.

## Notes for later

- **Stripe.** The webhook will call both `private.tenant_billing_apply` and
  `private.tenant_plan_apply`, with `p_source = 'stripe'`. `admin_audit.admin_user_id`
  is `not null` today, and both functions write it, so that spec must either make it
  nullable or record a system actor. This amendment doesn't decide which.
- **Overdue.** Nothing locks when a restaurant is overdue, and nothing deactivates
  automatically (owner default, 2026-12-25). A later spec may change that.
- **Monthly totals per restaurant.** `tenant_usage_daily` is also the base a later
  invoice or usage-based price would read.

## Owner choices (decided 2026-12-26)

- **Q1. Upcoming bookings on deactivation:** keep them (owner; both reviewers agree).
  - Deactivating cancels nothing and sends no message.
  - The guest's link shows "temporarily closed" with the restaurant's phone (AC 11).
  - The admin sees the counts before confirming (AC 13).
- **Q2. Billing on the "New restaurant" form:** no (product owner and tech reviewer).
  - A new restaurant starts as "Billing not set", and the admin sets billing on the
    Billing tab.
  - Amendment 2's form and its e2e stay unchanged.

No questions are open.
