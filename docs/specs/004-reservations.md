# Spec 004: reservations

Author: product owner (roadmap phase 7, product plan D6, Q-A and Q-D as recommended), drafted by the tech lead · Status: approved (product owner + tech reviewer agents, 2026-12-25; Q-P and Q-Q decided)
Builds on:
- spec 002: the public page and opening hours;
- spec 003: tables, orders and `/pos`;
- spec 013: plans, where the feature `reservations` belongs to Full, and the demo tenant;
- spec 010: accounts.

## Problem

Guests can't book a table online, and staff have no list of the day's bookings. Without
that list, staff can't hold a table, see who is coming, or record no-shows.

## User stories

- As a **guest**, I pick:
  - the party size;
  - a day;
  - a free time.

  I give my name and phone, choose how to be notified, and get an instant confirmation
  with a private link to cancel.
- As a **host or waiter**, I see today's bookings and the next days in `/pos`. I can:
  - create a booking for a phone call;
  - assign or change the table;
  - mark the guests as arrived, which opens their table;
  - mark a no-show;
  - cancel or change the time.
- As a **manager or owner**, I set:
  - how long a booking holds a table;
  - how far ahead guests can book;
  - the largest party that is confirmed automatically.

## Acceptance criteria

### Availability (pure domain logic, `lib/domain/reservations/`)
1. **One table per booking.**
   - A `booked` or `seated` booking always has a `table_id`. Only `requested` bookings
     show "No table".
   - Create, from the guest or from staff, assigns the smallest active free table with
     capacity ≥ the party. Staff can change the table later.
   - Tables are not combined. A party larger than the biggest active table is always
     "Full", and the page says "For more than N guests, please call".
2. **Slots and service day.**
   - The grid has 15-minute steps and is built in the tenant's time zone.
   - A slot belongs to the opening-hours row it starts in. With hours 18:00–02:00, 00:30
     is listed under the evening before.
   - A booking must end by that row's closing time, even when it falls after midnight.
   - `starts_at` and `ends_at` are timestamptz, and `ends_at = starts_at + duration`,
     counted in real minutes. `duration` defaults to 120 and ranges from 30 to 300.
   - **DST:**
     - A local time that doesn't exist (the spring change) is not offered.
     - A local time that happens twice (the autumn change) is offered once, as the first
       occurrence.
   - A time is free for a party of N if at least one active table with capacity ≥ N has
     no overlapping `booked` or `seated` booking.
3. **Window and reasons.**
   - The earliest bookable time is now + `min_lead` minutes (default 60). The latest is
     `horizon_days` ahead (default 14, up to 60).
   - Unavailable times are shown, never hidden, with a text reason:
     - "Past";
     - "Too soon", inside `min_lead`;
     - "Closed";
     - "Full".
3a. **Race safety.**
   - Every function that writes a time, table, party or status takes a per-tenant
     reservations lock (`pg_advisory_xact_lock`) before it picks a table. That covers
     create, confirm, changing the time or party, assigning or changing the table, and
     arrived.
   - Backstop: a `btree_gist` exclusion constraint
     `(tenant_id =, table_id =, tstzrange(starts_at, ends_at) &&)` where the status is
     `booked` or `seated`.
   - A `23P01` error maps to "That time was just taken", and the times refresh.

### Guest booking (public, no login; feature `reservations`)
4. **Page.**
   - `/r/[tenant]/book` (path and subdomain) shows: party size (1 to `max_party`, default
     8), then days, then times. This follows design screen 20.
   - The public page shows "Book a table" when the tenant's plan has the feature.
   - Without the feature, `/book` and `/pos/reservations` get the not-in-plan page
     (spec 013).
   - **Demo tenant.** The `/book` page says "Demo: nothing is sent, don't enter real
     details". On each visit the form is prefilled with a fictional name, a random
     fictional phone and a random fictional email (for example
     `guest-<random>@example.com`). The phone and email limits therefore never block the
     next visitor.
5. **Details.**
   - Name (1–60 characters) and phone are required. The phone accepts digits, spaces and
     `+`. It is stored normalised to E.164, using the new `tenants.country` column as the
     default prefix: ISO 3166-1 alpha-2, default `RO`.
     - The platform admin sets it: `admin_create_tenant` and `admin_update_tenant` (in
       their 010 signatures with `p_admin_user_id`) gain `p_country`, default `'RO'`.
     - Only definer functions read it; there is no new client grant.
   - Channel: **Email** (the default; email is then required) or **Phone**.
   - An optional note, up to 300 characters.
6. **Confirmation (Q-P, decided).**
   - **Small parties.** A party of at most `auto_confirm_max` (default 6) is booked on
     the spot, with a table. This follows design screen 21: "Your booking is
     confirmed", with place, time, party, name, note, an "Add to calendar" (.ics) link,
     "Cancel" and the restaurant's phone.
   - **Larger parties.** A larger party is created as `requested`.
     - It holds no table, but a fitting table must be free at request time; otherwise the
       time shows "Full".
     - The page says "We'll confirm by <channel>".
     - Staff confirm or decline it (AC 10). "Propose another time" is not built; staff call
       the guest instead.
     - After its start time, a request leaves "To confirm", and the guest link says "Not
       confirmed, please call".
7. **Private link and public surface.**
   - **Token.** Every booking has a random manage token (128-bit, stored hashed). The link
     is `/r/[tenant]/book/<token>`.
   - **Create** returns the token once, plus the status. It never returns reservation or
     table ids.
   - **Availability** returns only times and reasons, with no table ids or counts.
   - **Lookup.** It takes the raw token, hashes it, and returns only:
     - date and time;
     - party size;
     - the guest's first name;
     - status;
     - the restaurant's name and phone.

     Never the guest's phone, email or note. An unknown token and another tenant's token
     get the same `not_found`.
   - **Link page.** The page sends `Referrer-Policy: no-referrer` and is `noindex`.
   - **Guest cancel** is idempotent and refused after the start time; the page then says
     to call the restaurant.
   - **After a plan change.** The link keeps working after a downgrade or a demo plan
     switch, so the guest can still see and cancel.
   - Changing the time from the link is out of scope: cancel and book again.
8. **Abuse limits.**
   - One phone number, or one email, can hold at most 2 future active bookings per
     restaurant.
   - The form has a honeypot field.
   - The IP rate limit belongs to #89 (phase 10).
   - No message leaves the system in the demo (AC 13).

### Staff (`/pos/reservations`; roles owner, manager, host, waiter; feature `reservations`)
9. **List.**
   - The day view follows design screen 08: today by default, with a day picker for the
     window.
   - Each row shows time, name, party, status, table (or "No table" for requests) and the
     note.
   - A "To confirm" section lists `requested` bookings.
   - A "Messages" section lists every unsent outbox row for every tenant, oldest first:
     `queued`, `sending`, `held` and `failed`.
     - A row still `queued` or `sending` after 5 minutes is shown as failed, because a
       `deliver` that dies after its claim would otherwise leave it there for good.
   - **Live updates.** The list updates live over Realtime `tenant:<id>:reservations`,
     following the 003/013 pattern:
     - a private `realtime.send` from the definer functions;
     - the `realtime.messages` policy regex extended to `:reservations`, with
       `tenant_has_feature(…, 'reservations')` and the four roles;
     - no INSERT policy.

     The payload carries only the reservation id, the action, status, `starts_at` and
     `table_id`, never the name, phone or email. Clients refetch.
10. **Actions.** Each action runs on the server with Zod, a role check and a plan check:
    - **New booking:** the same rules as the guest form; the phone is required. Staff may
      override `auto_confirm_max`, but never capacity. A table is assigned as in AC 1.
    - **Confirm** a `requested` booking: availability is checked again and a table is
      assigned. If none is free, staff decline or call.
    - **Decline** needs a short reason, which is sent to the guest.
    - **Assign or change the table:** only tables that fit and are free for that range.
    - **Change the time or party size:** availability is checked again.
    - **Arrived:** sets `seated` for any of the four roles.
      - The order opens through spec 003's `pos_open_order` only when the caller may
        open orders (waiter, manager, owner).
      - For a host, the order opens on the waiter's first action at that table.
      - If the table already has an open order, Arrived is refused with "Table N is
        still occupied", and staff are offered "Change table". The party is never
        attached to the previous guests' order.
    - **No-show:** allowed from start time + 15 minutes. It sets `no_show`.
    - **Cancel:** needs a reason. It sets `cancelled` and notifies the guest.
    - **Unsent message.** The server knows before it responds whether a message will be
      held: for the demo tenant, the phone channel, or while there is no email provider
      yet. In those cases the success screen of a decline, cancel or time change says
      "Message not sent. Call the guest: <phone>". Later delivery failures show only under
      "Messages".
    - Every change is recorded in `reservation_events` (who, what, when).
    - A `seated` booking stays `seated`; there is no "completed" status. Table occupancy
      comes from spec 003's orders.
11. **Table map.**
    - A table shows "Reserved 20:30" when a `booked` booking on it starts within the next
      `duration` minutes. The status is text, not only colour.
    - This is a read under the feature, so a Service-plan `/pos` shows no badge, not an
      error.

### Notifications (D6, Q-A and Q-D)
12. **When.**
    - Guest booking: a confirmation, or a "request received" for a `requested` booking.
    - Staff confirm or decline.
    - Staff change of time or table.
    - Staff cancel.
13. **How (Q-Q, decided).**
    - **Outbox.** Every message is a `notifications` row (tenant, reservation, channel,
      recipient, template, rendered text, status, attempts, error). It is written by the
      same definer function that commits the booking change.
      - Those functions return the new notification ids.
      - A failure to deliver never blocks or rolls back the booking.
    - **Delivery.** The Server Action that committed the change calls `deliver(ids)`
      through `after()` from `next/server`. There is no worker, no cron and no delay for
      the user.
      - `deliver` is `server-only` and uses the service client. It sends only the ids it
        was given.
      - It claims each row atomically: `update … set status = 'sending' where id =
        any($1) and status = 'queued' returning`, so a repeat never sends twice.
      - It writes only status, attempts, `last_error` and `sent_at`.
      - There are no automatic retries for now. Failed rows stay visible (AC 9), and the
        phase 10 scheduled job may retry.
      - An ADR next to 0011 records this service-role use, and the CLAUDE.md line is
        updated.
    - **Adapters.** `deliver` hands each row to a channel adapter behind `sendEmail` /
      `sendSms`.
      - **Demo tenant (`is_demo`):** nothing leaves the system; rows stay `held`.
      - **Email for other tenants:** the adapter is chosen at launch (phase 10, Q-D).
        Until then it logs and marks the row `held`.
      - **Phone:** a logged stub (Q-A; the non-goal stands). It logs only the template id
        and the reservation id, never the number.
    - **Content.** The email body includes the booking details, the private link and the
      restaurant's phone. The guest's name and note are escaped and truncated.
    - Messages are in English for now. Phase 13 (i18n) localises them.

### Settings
14. **Manage.** These settings live in `reservation_settings` (one row per tenant, with
    defaults):
    - `duration`;
    - `min_lead`;
    - `horizon_days`;
    - `max_party`;
    - `auto_confirm_max`;
    - `accepting` (on or off; off shows "Online booking is closed, please call").

    The editing UI comes with spec 006 (`/manage`, phase 9). Until then, owners and
    managers change them with a small form on `/pos/reservations`, behind the same role
    check.

### Data, RLS and demo
15. **Data and RLS.** See the Data section.
    - Every new table has `tenant_id`, RLS and pgTAP isolation.
    - The read policies on `reservations`, `reservation_events` and `notifications` use
      `has_role(owner, manager, host, waiter)`, not `is_member`, so spec 006's kitchen
      role sees nothing.
    - Guests never read tables directly. Public reads go only through the definer
      functions of AC 7.
16. **Demo.**
    - The demo seed adds a realistic set of bookings: today and the next days, a
      `requested` one, a seated one, and held outbox messages.
    - `private.reset_demo_tenant` is extended:
      - it deletes the demo's `reservations`, `reservation_events` and `notifications`;
      - it restores `reservation_settings`;
      - it reseeds.

      pgTAP proves it, per spec 013 AC 6's rule for later phases.
17. **Launch gate.** Real tenants don't get the Full plan (and so reservations) before the
    IP rate limit of #89 lands. This is recorded in #117.
18. **Known limit.** Walk-ins without a booking don't block online slots. This is
    accepted for now.

### Tests
19. **Coverage.**
    - **Vitest:**
      - slot generation: a service day across midnight;
      - both DST nights in Europe/Bucharest;
      - each reason (Past, Too soon, Closed, Full);
      - capacity, overlap, closing time and the biggest-table limit.
    - **pgTAP:**
      - isolation, and kitchen-role invisibility;
      - two creates for the last table give exactly one success;
      - a direct overlapping insert fails on the exclusion constraint;
      - staff moving a booking onto a taken table is refused;
      - the token lookup returns only the allowed fields, with the same `not_found` across
        tenants;
      - the phone and email limits;
      - the `deliver` claim never sends twice;
      - the demo reset.
    - **Playwright:**
      - a guest books and cancels by link;
      - a large party becomes requested, and staff confirm it;
      - a waiter creates a booking, changes the table, marks arrived (the order opens) and
        marks a no-show;
      - a host's Arrived seats the booking without opening an order;
      - Arrived on an occupied table is refused;
      - a full time is shown as "Full";
      - held messages appear under "Messages";
      - a Menu-plan tenant gets not-in-plan, and the guest link still works.

## Out of scope

- Reminders before the booking.
- Two-way replies.
- Marketing.
- Deposits and payments.
- Combining tables.
- Changing the time from the guest link.
- Waitlists, which are spec 005.
- A real SMS or WhatsApp provider (Q-A).
- Choosing the email provider (phase 10, Q-D).

## Data

| Entity | Columns (main) | Read | Write |
| --- | --- | --- | --- |
| `reservations` | `tenant_id`, `starts_at` timestamptz, `ends_at`, `party`, `name`, `phone` (E.164, required), `email`, `notify_channel` (email or phone), `note`, `status` (requested, booked, seated, cancelled, declined, no_show), `table_id` (required unless requested); exclusion constraint as in AC 3a, `source` (online or staff), `manage_token_hash`, `created_by` (nullable) | members of the tenant | definer functions (create, guest cancel); member actions |
| `reservation_events` | `tenant_id`, `reservation_id`, `actor` (user id or 'guest'), `action`, `details`, `at` | members | definer functions only |
| `reservation_settings` | `tenant_id` pk, `duration`, `min_lead`, `horizon_days`, `max_party`, `auto_confirm_max`, `accepting` | members; public through the availability function | owner and manager |
| `notifications` | `tenant_id`, `reservation_id`, `channel`, `recipient`, `template`, `body`, `status` (queued, sending, held, sent, failed), `attempts`, `last_error`, `created_at`, `sent_at` | owner, manager, host, waiter | definer functions insert; `deliver` (service role, `server-only`) updates status fields only |
| `tenants.country` | new: ISO 3166-1 alpha-2, default `RO` | definer functions only, with no client grant | `admin_create_tenant`, `admin_update_tenant` (`p_country`) |

The `notifications` outbox is also reused by spec 005.

## Decisions

- **Q-P, decided 2026-12-25.** Bookings are confirmed instantly up to `auto_confirm_max`
  (6). Larger parties are requested and confirmed by staff. There is no "propose another
  time" (AC 6, AC 10).
- **Q-Q, decided 2026-12-25.** The outbox is written by definer functions, and sent by a
  `server-only` `deliver(ids)` with the service role, through `after()`, with an atomic
  claim (AC 13). It is recorded in an ADR next to 0011.

## Amendment 1 (spec 006, 2026-12-25)

Approved 2026-12-25.

- **Open periods (AC 2).** Opening-hours rows that touch (one closes exactly when the next
  opens, also across midnight and from Sunday to Monday) form one continuous open period.
  "A booking must end by that row's closing time" becomes "by the end of the open period its
  start falls in". Rows are half-open `[opens_at, closes_at)`; a row ending at 00:00 closes at
  24:00 of its day. A slot still belongs to the row it starts in for the service day.
- **No end.** If touching rows cover the whole week, the period has no end, and a booking
  only needs to fit its duration. The period search stops after 7 days (Vitest and pgTAP).
- **Test.** On an all-day restaurant (00:00–12:00 and 12:00–00:00), an 11:00 booking of 120
  minutes is offered (Vitest and pgTAP).
- **No hour ids.** Nothing in this spec references `opening_hours` ids; spec 006 replaces the
  week with new rows on every save.
- **Archived tables.** A table with `archived_at` set is never offered, assigned or listed in
  availability, confirm, change-table or Arrived pickers. Past bookings on it stay.
- **Tables in use.** Spec 006 refuses deleting, moving or lowering the seats of a table under
  a future `booked` (or `requested` with that table) booking, and deleting or moving a table
  with a `seated` booking whose `ends_at` is in the future (MG006).
- **Timezone.** Spec 006 refuses a timezone change while future `requested` or `booked`
  bookings exist.
- **Roles.** Reservation reads and writers stay limited to owner, manager, host and waiter;
  the new `kitchen` role and turned-off members are refused.
- **Settings UI.** The reservation settings form stays in `/pos/reservations`; `/manage`
  only links to it.
