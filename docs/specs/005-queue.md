# Spec 005: queue

Author: product owner (roadmap phase 8; design review S9 and S10; Q-B and Q13 as recommended), drafted by the tech lead · Status: approved (product owner + tech reviewer agents, 2026-12-25; Q-R and Q-S decided; Q-B on its recommended default)
Builds on:
- spec 003: tables, areas, orders, `/pos`;
- spec 004: the outbox, `deliver`, the token pattern, Arrived rules;
- spec 013: plans (the feature `queue`, Full) and the demo tenant;
- spec 002: the public page.

## Problem

When the restaurant is full, guests wait at the door and staff keep the order on paper. A
guest can't see how long the wait is or leave and come back. Staff have no list to call the
next group from, and no screen to show who is called.

## User stories

- As a **guest**, I see the current wait on the restaurant's page and join the queue from my
  phone with a first name, my party size and an optional phone number. I follow my place on a
  live page, and I get a notification when my table is ready, if I allowed it. I can leave the
  queue.
- As a **host or waiter**, I see the queue in `/pos`. I can:
  - add walk-ins at the door;
  - call the next group;
  - seat a group at a free table;
  - mark a no-show.
- As a **restaurant**, I put a screen at the entrance that shows who is called and who is next,
  with a QR code to join.

## Acceptance criteria

### Estimate (pure domain logic, `lib/domain/queue/`)
1. **ETA function.**
   - Inputs:
     - the waiting entries in order, each with party size and area preference (Anywhere or one
       area);
     - the active tables, with capacity, area, and whether each is free or occupied since when
       (from spec 003's open orders);
     - `avg_turn_minutes`, the average time a table stays occupied;
     - now.
   - **Table free time.** A free table is available now. An occupied table frees at
     `opened_at + avg_turn_minutes`, but never earlier than now + 5 minutes.
   - **Assignment.** Entries are assigned in queue order. Each takes the earliest-free table that
     fits its party and its preference, and that table then counts as busy for another
     `avg_turn_minutes`.
   - **Output.** Each entry's ETA in minutes, rounded up to 5. An entry that no table can ever
     fit gets "Ask the staff".
   - **Reservations.** A table with a `booked` reservation starting within the next
     `avg_turn_minutes` counts as busy from that reservation's start. This keeps the queue from
     promising tables that are already booked.
   - **Inputs from the database.** The definer function `queue_eta_inputs(tenant)` returns
     only:
     - per table: `capacity`, `area_id` and `free_at`;
     - per waiting entry: `party`, `area_id` and `position`.

     `free_at` is computed in SQL from spec 003's `opened_at` and spec 004's booked starts.
     There are no names, order ids, reservation details or phones.
   - **Where it runs.** The pure function computes the estimate on the server for the first
     render and in the browser while polling.
   - **One source for every estimate.** The live page, the TV's next 5, the public card and
     `/pos` all compute their estimates with this one function over `queue_eta_inputs`, so
     everyone sees the same number. No database function stores or returns an estimate.
   - **Server time.** `queue_eta_inputs` also returns `avg_turn_minutes` and the server's
     `now`. The browser uses server time plus the time elapsed since, never the device clock.
     A Vitest proves that a wrong device clock has no effect.
   - Vitest covers: preference areas, party sizes larger than every table, no free tables, ties,
     and reservations.

### Guest side (public, no login; feature `queue`)
2. **Public page card.** "Queue now" shows the current wait for a party of 2, the number of
   groups waiting, and "Join the queue". It appears only when the plan has the feature, the
   restaurant is open and the queue is accepting.
3. **Join** (`/r/[tenant]/queue`, design screen 22).
   - The page shows the current estimate and the groups ahead.
   - The guest enters:
     - party size, from 1 to `max_party`;
     - a first name, 1–30 characters;
     - an optional phone, normalised to E.164 like spec 004 and **visible to staff only** (Q-B),
       with the hint "Only so staff can call you if you step away";
     - an area preference (Anywhere or one area), when the restaurant has more than one area;
     - "Notify me when it's my turn" (Web Push, AC 9). It shows only where push is supported,
       detected through `PushManager` and service-worker support. iPhone Safari gets push only
       from an installed web app (phase 10).
   - **Refusals.** Joining is refused when the restaurant is closed, the queue isn't accepting,
     or the queue already has `max_waiting` waiting entries ("The queue is full, please ask at
     the door").
   - **Past closing.** When the estimate runs past closing, the page says "You may not be
     seated before closing".
   - **Demo tenant.**
     - A "Demo: nothing is sent" notice is shown, and a fictional first name is prefilled.
     - Web Push still works, because it reaches only the visitor's own browser.
     - The demo keeps its seeded opening hours, which spec 002's public page and spec 004's
       slots rely on.
     - For `is_demo` tenants only, joining is allowed outside opening hours.
     - A demo entry expires 30 minutes after joining, or when its opening-hours row ends if it
       joined inside one, whichever comes first. Visitors who walk away therefore don't fill
       `max_waiting`.
4. **Live page** (`/r/[tenant]/queue/<token>`, design screen 23).
   - The page shows:
     - the position;
     - the estimate and the groups ahead;
     - the party size;
     - the time joined.
   - It refreshes by itself every 10 seconds, with no reload (Q-R, see AC 5a).
   - When the entry is called, it shows "Your table is ready" with the table label, in large text
     and with a sound-free visual cue, even without Web Push.
   - Without push, the page says "Keep this page open, we'll show it here".
   - It links to the menu and has "Leave the queue", with a confirm step.
   - Seated, no-show and left entries show a final state.
   - The token is random, 128-bit and stored hashed, as in spec 004. The hash lives in
     `queue_entry_secrets` (AC 11).
   - The page sends `Referrer-Policy: no-referrer` and `noindex`.
   - It keeps working after a plan downgrade, so the guest can still see and leave.
5. **Public surface.** Guests never read tables directly. Definer functions return only:
   - for the status (card and join page): the number of groups, whether the queue is accepting,
     and `max_party`;
   - for the live page: position, groups ahead, party, joined time, status, the table label
     when called, and the restaurant name;
   - for the public screen (AC 8): the called entries (first word of the name, party, table),
     and the next 5 waiting entries (first word of the name, party, position). The first word
     is cut to 12 characters, and the SQL returns only that;
   - for the estimate: `queue_eta_inputs` (AC 1). Every estimate shown is computed from it, so
     no function returns an estimate.

   **Never a phone number.**
5a. **How guests and the TV poll (Q-R, decided).**
   - The live page and the public screen call the definer functions straight from the browser,
     through the Supabase anon client (PostgREST rpc), not through a Next route. This keeps
     Vercel invocations flat.
   - Polling pauses while `document.hidden`, refreshes at once on `visibilitychange` or focus,
     and backs off to 30 s on errors.
   - It is never inside the `"use cache"` public loaders.
   - There is no public Realtime channel. Staff use private Realtime, as in spec 004.
6. **Abuse limits.**
   - A phone number can hold one active entry per restaurant.
   - A tenant-wide cap allows 60 online joins per hour, as in spec 004. Entries that left or
     were removed still count.
   - The form has a honeypot field.
   - The IP rate limit is #89 (phase 10). Real tenants don't get the feature before it lands
     (#117).

### Staff (`/pos/queue`; roles owner, manager, host, waiter; feature `queue`)
7. **Queue list** (design screens 09 and M10).
   - The header shows the number of groups, the number of people and the current wait.
   - Each entry shows:
     - position, first name and party;
     - source (at the door or online);
     - its area preference, if any;
     - waited time;
     - its estimate, or "Called hh:mm";
     - its phone, if given, as a `tel:` link.
   - **Actions.** All run on the server with Zod, a role check and a plan check:
     - **Add walk-in:** name, party, optional phone and preference. A preview shows the position
       and the estimate the entry would get. "Show tracking QR" then shows a QR code of the new
       entry's private link for the guest to scan.
     - **Call:** sets `called` with `called_at` and the table the host intends. The table is
       optional and chosen from free tables that fit. This queues a push notification (AC 9) and
       updates the public screen.
     - **Seat:** pick a free table that fits (preferring the preference area). This sets
       `seated` and the table.
       - Seat is **one definer call**. Two RPCs from the action could leave an entry seated
         without its order.
       - The order is opened with the party size through `pos_open_order`, only when the
         caller's role may open orders. A host seats without opening an order, as in spec 004
         AC 10.
       - An occupied table is refused with "Table N is still occupied".
     - **No-show:** from `called`, after `call_timeout_minutes` (default 10), or at once by
       staff with a confirm step.
     - **Remove:** a staff remove (for example the guest left) with a reason.
     - **Move up or down one place:** for a staff correction.
   - Tables reserved within the next `avg_turn_minutes` show "Reserved 20:30" in the table
     picker, and staff may still pick them.
   - The list updates live over Realtime `tenant:<id>:queue`. The payload carries ids and status
     only. The policy follows spec 004 AC 9.
   - Buttons are disabled while a write is pending.
8. **Public screen** (`/r/[tenant]/queue/screen`, design screen 24, TV landscape, no login).
   - The screen shows:
     - the group or groups being called ("Please come in: Radu · 2 · table 12");
     - the next 5 groups with their estimates;
     - a QR code to the join page;
     - the current wait.
   - Both lists show only the first word of the name, up to 12 characters, and never phones.
     The live page and `/pos` show the name in full.
   - It refreshes every 5 seconds, as in AC 5a.
   - It needs the feature. Without it, it shows the not-in-plan page.
   - Large type, high contrast, readable from 3 metres. Status is never shown by colour alone.
   - The `/pos` queue screen has a "Public screen" link that opens it.

### Notifications
9. **Web Push (Q-S, decided).**
   - **Opt in.** "Notify me" asks the browser for permission. The subscription (endpoint and
     keys) is stored in `queue_entry_secrets` through a definer function, only for that entry's
     token.
   - **Endpoint checks (against SSRF).** The subscribe function accepts only `https` endpoints
     whose host is on an allowlist:
     - `fcm.googleapis.com`;
     - `updates.push.services.mozilla.com`;
     - `*.push.apple.com`;
     - `*.notify.windows.com`.

     It also validates `p256dh` and `auth` (base64url, expected lengths).
   - **Call** queues a `notifications` row with channel `push` and template `queue_called`. The
     row stores only `queue_entry_id`, never the endpoint.
   - **Sending.**
     - `deliver` (spec 004, ADR 0012) reads the subscription with the service role.
     - It re-checks the host against the allowlist and sends with the VAPID keys, with a 5 s
       timeout.
     - The text is "Your table at <restaurant> is ready", with the table label.
   - **No send.** Without permission, keys or a subscription, nothing is sent and the live page
     still shows the call.
   - **Failures.** A 404 or 410 (gone) deletes the subscription and marks the row `failed`.
   - **Service worker.** A minimal `/sw.js` handles only `push` and `notificationclick`, which
     opens the live page. Phase 10's PWA work extends the same file.
   - **Keys.**
     - `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` and `VAPID_SUBJECT` are optional server env vars.
       Without them, push is off and the "Notify me" switch is hidden. Nothing else depends on
       them.
     - CI sets none, so the e2e job keeps exactly 3 exported vars.
     - The public key reaches the client as a prop from a Server Component, not as a
       `NEXT_PUBLIC_` var.
   - **Dependency.** `web-push` is the one new dependency, for VAPID signing and payload
     encryption. The PR names it.
   - **Demo.** Push is allowed on the demo tenant, because it reaches only the visitor's own
     browser. Demo rows for other channels stay `held`.
   - **Phone.** The phone is never used for notifications (Q-B). It is a contact for staff
     only.

### Settings, data, demo
10. **Settings.** These live in `queue_settings` (one row per tenant; defaults when absent):
    - `accepting`;
    - `max_waiting` (30);
    - `max_party` (8);
    - `avg_turn_minutes` (60);
    - `call_timeout_minutes` (10).

    Owners and managers edit them in a small form on `/pos/queue`, until spec 006.
11. **Data and RLS.** See the Data section.
    - Every new table has `tenant_id`, RLS with `has_role(owner, manager, host, waiter)` for
      reads, no client writes and pgTAP isolation.
    - **Secrets.** `access_token_hash` and `push_subscription` live in `queue_entry_secrets`:
      `entry_id` is the primary key, with `tenant_id`, RLS on and **no policies**.
      - Only definer functions and `deliver`'s service client reach it. RLS can't hide columns,
        and a separate table is harder to break with a future `select *` or grant.
      - The subscription is deleted when the entry closes (seated, no_show, left, removed,
        expired).
      - pgTAP: members get no rows, and a waiter can't read the subscription.
    - **Lock order (global rule).** Writers lock in this order:
      1. the queue lock;
      2. the reservations lock;
      3. `pos_open_order`'s own order-counter lock.

      Spec 004's writers take the reservations lock, then the counter, and never the queue
      lock, so there is no cycle. The rule is written in the spec and in SQL comments.
    - Every queue writer takes the per-tenant queue lock (`pg_advisory_xact_lock`).
12. **End of service (lazy expiry).**
    - **Reads never write.** Read and poll functions stay stable. They report a waiting or
      called entry as `expired` once its opening-hours row has ended.
      - An entry belongs to the row it joined in (spec 004 AC 2's service-day rule), so
        18:00–02:00 ends at 02:00.
      - For the demo, an entry also counts as expired 30 minutes after joining (AC 3).
    - **Writers persist it.** Writers record the expiry under the queue lock.
    - Joining outside any opening-hours row is refused, except on demo tenants (AC 3).
    - Expired entries' live pages say "The queue has closed".
    - pgTAP uses an 18:00–02:00 row: a read after closing shows the entry closed and writes
      nothing, and the next write persists it.
13. **Demo.**
    - The demo seed adds a realistic queue: 5 groups (online and at the door), one called, and
      tables to seat them. The demo keeps its seeded opening hours (AC 3).
    - `private.reset_demo_tenant` deletes and reseeds the queue, the queue's `notifications`
      and `queue_entry_secrets`, with pgTAP (spec 013 AC 6).
14. **Tests.**
    - **Vitest:** the ETA function, the push payload and `deliver`'s push path.
    - **pgTAP:** isolation, kitchen invisibility, the public field sets (never a phone), the
      limits, the lock, expiry and the demo reset.
    - **Playwright:**
      - a guest joins and sees their position update when the group ahead is seated;
      - a guest leaves the queue;
      - a host adds a walk-in, calls them, and the public screen shows the call;
      - a waiter seats a group, and the order opens with the party size;
      - a host's Seat opens no order;
      - no-show;
      - the public screen shows no phone, and only the first word of each name;
      - the Menu plan gets not-in-plan, and an existing live link still works.
      - Without VAPID keys (as in CI), "Notify me" is hidden.
    - **Web Push** is covered by Vitest: `deliver` with a mocked `web-push`, the endpoint
      allowlist, and deletion on 404 and 410. There is no Playwright test with a mocked
      permission; it is flaky.

## Out of scope

- SMS and WhatsApp (Q-A, Q-B).
- Joining the queue from a reservation.
- Paging devices.
- Queue history and stats, which are spec 006 stats.
- Sounds on the public screen.
- The full PWA, which is phase 10.

## Data

| Entity | Columns (main) | Read | Write |
| --- | --- | --- | --- |
| `queue_entries` | `tenant_id`, `name`, `party`, `phone` (E.164, nullable), `area_id` (preference, nullable), `source` (online or door), `status` (waiting, called, seated, no_show, left, removed, expired), `position` (ordering key), `table_id` (when called or seated), `joined_at`, `called_at`, `closed_at` | owner, manager, host, waiter | definer functions only |
| `queue_entry_secrets` | `entry_id` pk, `tenant_id`, `access_token_hash`, `push_subscription` (jsonb, nullable) | nobody: RLS on, no policies | definer functions; `deliver` (service role) reads the subscription and deletes it on 404 or 410 |
| `queue_events` | `tenant_id`, `entry_id`, `actor`, `action`, `details`, `at` | the four roles | definer functions |
| `queue_settings` | `tenant_id` pk and the settings of AC 10 | the four roles; public through the status function | owner and manager, through a function |
| `notifications` (spec 004) | adds channel `push` and `queue_entry_id` (nullable), with a check that exactly one of `reservation_id` and `queue_entry_id` is set; never stores the endpoint | as in spec 004 | as in spec 004 |

## Decisions

- **Q-R, decided 2026-12-25.** Guests and the TV poll definer functions through the anon
  client, with no public broadcast. Staff use private Realtime (AC 5a).
- **Q-S, decided 2026-12-25.** Web Push goes ahead: the `web-push` dependency, a minimal
  `sw.js`, and three optional VAPID vars. CI sets none (AC 9).

## Open questions

- **Q-B. The queue phone** (the owner's question; also Q13 in the design review). The
  recommendation is applied: the phone is optional, stored, and visible to staff only.
  Notifications go by Web Push and the live page, with no SMS. If the owner answers
  differently, AC 3 and AC 9 change and the rest holds.

## Amendment 1 (spec 006, 2026-12-25)

Approved 2026-12-25.

- **Open periods (AC 12).** Opening-hours rows that touch (one closes exactly when the next
  opens, also across midnight and from Sunday to Monday) form one continuous open period. An
  entry expires at the end of the open period it joined in, not of its row.
- **Stored end.** `queue_entries` stores that end at join (`service_ends_at`), and expiry
  reads it. Nothing references `opening_hours` ids, because spec 006 replaces the week with
  new rows on every save. The demo's 30-minute rule is unchanged.
- **No end.** If touching rows cover the whole week, the period has no end, and
  `service_ends_at = joined_at + 12 hours`. The period search stops after 7 days (Vitest and
  pgTAP).
- **Test.** On an all-day restaurant (00:00–12:00 and 12:00–00:00), an entry doesn't expire
  at 12:00 or at 00:00 (Vitest and pgTAP).
- **Archived tables.** A table with `archived_at` set is excluded from `queue_eta_inputs`,
  `queue_free_tables`, Call and Seat (refused as `table_unavailable`).
- **Tables in use.** Spec 006 refuses deleting or moving a table with a `called` entry on it,
  or with an entry seated on it in the current open period (MG006).
- **Timezone.** Spec 006 refuses a timezone change while entries are `waiting` or `called`.
- **Roles.** Queue reads and writers stay limited to owner, manager, host and waiter; the new
  `kitchen` role and turned-off members are refused.
- **Settings UI.** The queue settings form stays in `/pos/queue`; `/manage` only links to it.
