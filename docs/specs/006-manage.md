# Spec 006: manage

Author: product owner (roadmap phase 9; product plan 2026-12-24 D5 and the money display
decision; product plan 2026-12-25 features and limits; design reviews 2026-12-24 S12 and
2026-12-25 SEND 13b), drafted by the tech lead ·
Status: approved (product owner + tech reviewer agents, 2026-12-25)
Builds on:
- spec 001: tenants, members, roles, the `/manage` re-auth rule in CLAUDE.md;
- spec 002: the public page, menu, opening hours, `/manage/qr`;
- spec 003 (+ amendments): tables, areas, map elements, orders, order lines, payments, KDS;
- spec 004 and 005: reservations and the queue, which use tables and opening hours;
- spec 009 (+ amendments): the currency, `set_tenant_currency`, the money display columns;
- spec 010: `verify_my_password`, invites, the mailer, `/auth/confirm`;
- spec 013: plans, features (`menu_admin`, `tables_admin`, `stats_basic`, `stats_full`,
  `kds`, `public_page`), limits (`max_staff`, `max_areas`) and the demo tenant.

Amends spec 003 (amendment 6), spec 004 (amendment 1) and spec 005 (amendment 1), written
as separate notes with this spec.

## Problem

An owner or manager can't change anything about their restaurant without the platform
admin or a database. The menu, prices, opening hours, tables, the floor map and staff are all
seed data today. They can't see how the day went. The kitchen tablet signs in as a waiter, so
it can open tables and take payments. Amounts always show as "42,00 lei", even for a euro
restaurant.

## User stories

- As an **owner or manager**, I enter `/manage` with my password, and the access closes when I
  leave or stop using it, so a shared tablet can't be used to change the restaurant.
- As an **owner or manager**, I edit the restaurant's profile and opening hours, and how
  amounts look (symbol, position, separators). As an **owner**, I also set the country and
  the timezone.
- As an **owner or manager**, I edit the menu: categories, items, prices, descriptions,
  allergens, the kitchen or bar station, the order things appear in, and which dishes the
  public page shows.
- As an **owner or manager** on a plan with `tables_admin`, I lay out areas and tables on a 2D
  map by dragging on a tablet.
- As an **owner or manager**, I invite staff by email, set their roles and names, and turn
  accounts off.
- As an **owner or manager**, I see today's numbers, and on the Full plan the week and the
  month.
- As a **kitchen or bar cook**, I sign in on the kitchen tablet and see only the station
  display.

## Acceptance criteria

### Access (`/manage`)
1. **Who.** Only `owner` and `manager` of the tenant open `/manage`, on any plan with
   `menu_admin` (every plan). Others get the existing 403 page. This is unchanged from spec 013.
2. **Password re-auth** (design screens 11 and M13).
   - Without a valid manage token, every `/manage` page shows only the re-auth form: "To enter
     Admin, type your account's password", the signed-in email, and the password field.
   - The password is checked with `verify_my_password` (spec 010): no second session, attempts
     counted, at most 5 wrong in 15 minutes (PW001 shows "Too many attempts, try again in 15
     minutes"). The email always comes from the session, never the form.
   - On success the server issues the `manage` re-auth token (the existing signed token core,
     scope `manage`, cookie `hm_manage`, httpOnly, `secure` in production, `SameSite=Strict`).
     Its payload holds the user id, the tenant id and the Supabase session id, so a new session
     invalidates it (tech lead, 2026-12-25, after the 006a security review; was `SameSite=Lax`).
   - **Tenant binding.** The token is valid only when its tenant id equals the tenant the
     **route** resolves to (`params.tenant` → tenant id on the server), never a tenant read
     from the cookie. A token for tenant A is not valid on tenant B, even for a member of both.
   - **Lifetime.** It is re-issued on each `/manage` request, sliding the 10-minute idle
     window. It ends 8 hours after it was first issued, whatever the activity.
3. **Revocation.**
   - "Close now" in the `/manage` header clears the token at once.
   - Leaving `/manage` revokes it: a **real navigation** to any staff page outside `/manage`
     (`/pos/**`, `/account`) clears the cookie in the proxy. Prefetches don't count:
     partialPrefetching is on, so the proxy does not revoke when the request carries
     `Next-Router-Prefetch` or `Next-Router-Segment-Prefetch`, or `Purpose`/`Sec-Purpose` is
     `prefetch`.
   - Sign-out clears it.
   - A role change, a turn-off or a removal ends it: the server re-checks the role and the
     active flag on every request, and the token alone grants nothing.
4. **Server checks.** Every `/manage` Server Action and Route Handler checks, in this order:
   session, membership, active flag and role (owner or manager), the plan feature of that
   page, and the manage token. The proxy answers 307 to the re-auth form without a token. The
   blurred sidebar on the re-auth form is UI only.
5. **Demo tenant (Q-T).** On an `is_demo` tenant only, the re-auth form shows "Demo: the
   password is …" with the demo password, which the one-click logins already make public.
   No other tenant ever shows a password. Everything a demo member changes is reset nightly
   (AC 37).

### Restaurant settings (`/manage/settings`, feature `menu_admin`)
6. **Profile.**
   - Fields: name (1–120), description (≤ 500), address (≤ 200), phone (the existing format),
     timezone (from the existing list) and country (one of the 16 countries).
   - Owner and manager change name, description, address and phone. **Only the owner**
     changes the timezone and the country (Q-U); the manager sees them read-only.
   - Changing the country shows: "Phone numbers typed from now on use +<code>. Numbers already
     saved are unchanged."
   - Changing the timezone is refused (MG008, detail: what blocks it) while an order is open,
     a reservation is `requested` or `booked` with a future start, or a queue entry is
     `waiting` or `called`: "Close open orders, move future bookings and clear the queue
     first".
   - The slug can't be changed here. The `og_image_url` stays admin-only (no image upload in
     this phase).
   - On the demo tenant the text fields are read-only (Q-Y, AC 37).
   - **Cache.** The Server Action calls `updateTag` for `tenant:<slug>` and `tenant:<id>`.
7. **Opening hours** (shown on the public page; used by reservations, the queue and stats).
   - A week editor: per weekday, zero or more rows `opens_at`–`closes_at`, 15-minute steps.
     Intervals are half-open, `[opens_at, closes_at)`.
   - A row may end after midnight (18:00–02:00). It belongs to its start day, as in spec 004
     AC 2. A row ending at 00:00 (12:00–00:00) closes at 24:00 of its own day.
   - **Overlaps.** Rows of one weekday may not overlap, and a row running past midnight may
     not overlap the next day's rows, including Sunday's overnight row against Monday's. The
     database refuses an overlap with MG001 (detail: the weekday). Touching is allowed.
   - **Open periods.** Rows that touch (one closes exactly when the next opens, also across
     midnight and from Sunday to Monday) form **one continuous open period**. Spec 004's
     end-by-close rule and spec 005's expiry use the period's end (amendments). Stats (AC 30)
     still bucket a time into the single row it falls in.
   - **A whole week of touching rows has no end.** If the touching rows cover the whole week,
     the period has no end: spec 004 bookings then only need to fit their duration, and spec
     005 sets `service_ends_at = joined_at + 12 hours`. The period search stops after 7 days.
   - **"Open all day" (Q-V).** The database has no 24-hour row. The editor writes two rows,
     00:00–12:00 and 12:00–00:00, and shows them as one "Open all day" row. With the period
     rule, an all-day restaurant is one period per day, joined to the next all-day day.
   - "Closed" is a weekday with no rows.
   - **Saving** replaces the whole week in one definer call, `manage_replace_hours`. The week
     is validated **once, after the insert**, inside that call (or by a `DEFERRABLE INITIALLY
     DEFERRED` constraint trigger), never row by row during the delete-then-insert.
   - Rows get new ids on every save, so nothing in specs 004 or 005 may reference
     `opening_hours` ids.
   - Existing bookings and queue entries are unchanged; the form says "Bookings already made
     stay; check To confirm in Reservations".
   - **Cache.** The Server Action calls `updateTag` for `tenant:<id>:hours`.
8. **Money display** (009 amendment 1).
   - Fields: symbol (1–8 characters), position (before or after the amount), a space between
     symbol and amount (yes or no), decimal separator (`,` or `.`), thousands separator (`.`,
     `,`, a thin space, none). The two separators must differ.
   - A live preview shows 0,50, 42,00 and 1.234,50 in the new format.
   - The currency is shown read-only: "Set by the platform. Changing it relabels prices
     without converting."
   - It is saved through `set_tenant_money_display(p_tenant_id, …)`, a definer function for
     owner and manager. No client has an update grant on the columns. Owners and managers
     still cannot call `set_tenant_currency`.
   - **Cache.** The Server Action calls `updateTag` for `tenant:<slug>` and `tenant:<id>`.
     Every amount on the public page, POS, KDS, bills and stats uses the new format at the
     next render.

### Menu (`/manage/menu`, feature `menu_admin`; design screens 13 and M15)
9. **Categories.**
   - Create, rename, reorder (up/down and drag), delete.
   - Each category has a station, kitchen or bar (spec 003). Changing it affects only lines
     added later; lines already added keep their station.
   - A category with non-archived items can't be deleted: "Move or delete its items first"
     (MG002).
10. **Items.**
    - Fields: name (1–120), description (≤ 1000), price, category, allergens and dietary tags
      (the existing lists), available, Recommended (the star), sort order.
    - **Price.** Typed in the tenant's format and stored in minor units, in the tenant's
      currency (the existing trigger refuses any other). 0 is allowed; the maximum is
      1.000.000,00.
    - **Recommended** (`menu_items.featured`, design review S12). A starred item shows a
      "House recommendation" badge, as text, on the QR menu. The star does **not** choose the
      public page's dishes (AC 13a).
    - **Open orders.** Order lines keep the name, price and station they were added with
      (spec 003), so editing or archiving an item never changes an open order or a bill.
    - **Archive or delete (Q-W).** An item with history (any order line references it) is
      **archived** (`archived_at` set). An item without history is deleted. Archived items
      can't be restored in this phase.
    - "Available" here is the same flag as the POS sold-out switch (spec 003). Both stay.
11. **Archived items are excluded everywhere** (amends 003): the public menu loader, the QR
    menu, the POS menu, the public page section (AC 13a) and the 13b add list.
    `pos_add_line` refuses an archived item (POS08, detail `archived`). Stats keep counting
    their past lines by snapshot name.
12. **List.** Category tabs with counts ("All 42"); rows with name, description, category,
    price (formatted), Available as a word ("Unavailable today"), the star as an icon with a
    text label, and Edit; a search by name. A "Products / Public page" switch leads to AC 13a.
13. **Writes.** All menu writes go through definer functions (role owner or manager, feature
    `menu_admin`, tenant from the row, never trusted from the client). **Cache:** each Server
    Action calls `updateTag` for `tenant:<id>:menu`.

### The menu on the public page (`/manage/menu/public`, feature `menu_admin`; design screen 13b)
13a. **Selection** (design review 2026-12-25, SEND 13b; replaces S12's "Din meniu" lines).
    - The restaurant has one published section: shown or hidden, a title (≤ 30 characters,
      default "From the menu"), and an **ordered list of at most 4** of its own non-archived
      items, separate from the Recommended star (Q16).
    - The screen picks dishes from a list searchable by name or category, ignoring accents
      ("rata" finds "rață"). A picked dish leaves the add list. Unavailable dishes show "·
      unavailable today" and can still be added.
    - Up and down buttons order them (the first can't move up, the last can't move down);
      "Remove" takes one out; a counter reads "N of 4".
    - Changes are a draft on the screen: the status reads "unpublished changes"; "Publish"
      makes them live in one definer call; "Discard" goes back to the last published state.
      There is no stored draft (Q17): leaving with unpublished changes asks "You have
      unpublished changes. Leave without publishing?".
    - A preview shows the section as guests will see it.
    - Empty states: "No dish picked. Add from the list below, at most four."; "No product
      matches "…"."; "Every product is already on the page."
13b. **Criteria** (the 12 of SEND 13b):
    1. Given a manager adds Burrata, Rață, Carbonara and Tiramisu in that order and publishes,
       then the public page shows the section with those four in that order, after
       `tenant:<id>:menu` is refreshed (the publish action calls `updateTag`).
    2. Given 4 dishes are picked, then adding a fifth is refused, in the UI and by the
       database (MG009).
    3. Given the manager moves Tiramisu up one place and publishes, then the public order
       changes the same way.
    4. Given the title "Our recommendations" is published, then the section shows it. A blank
       title shows "From the menu"; a title over 30 characters is refused.
    5. Given the section is switched off and published, then the public page has no section
       and still has the "See the menu" button.
    6. Given Carbonara is picked and a waiter marks it unavailable, then the public page shows
       the other dishes without it, and the manager's list marks it "Unavailable today. Not
       shown until it is back." When it is available again it returns to its place with no
       new publish.
    7. Given every picked dish is unavailable, or none is picked, then the public page shows
       no section.
    8. Given unpublished changes, then guests still see the last published section, and
       "Discard" restores it on the screen.
    9. Given a picked dish is archived or deleted, then it leaves the list and the page shows
       the rest.
    10. Given a waiter, host or kitchen member, or a member of another tenant, then reading
        the admin screen and publishing are refused (pgTAP for isolation and role).
    11. Prices use `formatMoney` with the restaurant's format.
    12. Given the demo tenant, then the nightly reset restores its seeded section.
    - Anyone may read the published section (feature `public_page`, every plan). Only owner
      and manager publish, through a definer that checks the limit, that the items are the
      tenant's own and not archived, and the title length.
    - `item_ids` has no foreign key. The publish definer accepts only ids of the tenant's own
      non-archived items, and the public read joins `menu_items` on `id` **and** `tenant_id`
      and skips archived or missing items, so a foreign or stale id never renders.

### Tables (`/manage/tables`, feature `tables_admin`; design screens 14 and M16)
14. **Areas.**
    - Create, rename, reorder, delete; set the grid size (4–200 by 4–200 cells).
    - At most `max_areas` areas (Menu 1, Service 3, Full unlimited). The database refuses the
      next one with PL002 (detail `max_areas`), shown as "Your plan allows N areas".
    - An area with non-archived tables or map elements can't be deleted: "Move or remove its
      tables first" (MG003).
15. **Tables and map elements on a 2D grid.**
    - Tables: label (1–40, unique among the tenant's non-archived tables), seats (1–99),
      shape (square, rectangle, stool, with the existing rules), width and height in cells,
      position.
    - Map elements: bar, wall, entrance, with an optional label.
    - **Editing.** Drag to move, with snapping to the grid; tap to select, then edit the
      fields in a side panel. Every action works on a 10" tablet with touch, and also with a
      keyboard (arrows move the selected item by one cell).
    - Items may not overlap or leave the grid; the database refuses it (MG004).
    - Saving a drag writes only that item, with its `updated_at` as an optimistic version; a
      stale save is refused with "Someone else changed this table; reload" (MG005).
    - **Seats.** Lowering a table's seats below the party of a future `booked` reservation on
      that table is refused with MG006 (detail: the booking), as are deleting it and moving it
      to another area.
16. **Deleting a table (Q-W).**
    - A table is **in use** when it has an open order, a `requested` or `booked` reservation
      with a future start, a `seated` reservation whose `ends_at` is in the future, a `called`
      queue entry, or a queue entry seated on it in the current open period (a table seated
      without an order is still in use). A table in use can't be deleted or moved to another
      area: "Table N is in use" (MG006, detail: what holds it).
    - A table with history (any order, reservation or queue entry references it) is
      **archived**. A table without history is deleted. An archived table's label is free
      again for a new table.
17. **Archived tables are excluded everywhere** (amends 003, 004, 005): the POS map and table
    lists, `pos_open_order` (refused, POS10 `not_found`, detail `archived`), spec 004's availability and
    table assignment, spec 005's `queue_eta_inputs`, Seat and table pickers, and the 2D
    editor. They stay readable for history and stats.
18. **Live effect.** A save refreshes open POS table maps without a reload, through a new
    private Realtime topic `tenant:<id>:tables` (active members; ids only, as for `:orders`).
19. **Without `tables_admin`** (Menu plan), `/manage/tables` shows the "Not in your plan"
    page. The database functions refuse with PL001.
20. **Writes.** All table, area and map element writes go through definer functions (owner or
    manager, `tables_admin`).

### Direct grants (Q-X)
21. **Revoked.**
    - `insert`, `update` (every column-level grant included, also hardening's update grants)
      and `delete` on `menu_categories`, `menu_items`, `areas`, `dining_tables`,
      `map_elements` and `opening_hours` are revoked from `authenticated`. Reads and RLS read
      policies stay.
    - The seed runs as `postgres`; the demo reset and `set_menu_item_available` are definers;
      e2e fixtures use the service role, so none of them needs the grants.
    - The hardening pgTAP is rewritten to expect 42501 for direct writes by every role.
    - Each part's PR lists every direct insert, update or delete on these tables from
      `apps/web` and `e2e/`, and moves it to a definer function in the same PR.
    - The POS sold-out switch stays `set_menu_item_available`, a definer callable by owner,
      manager, host and waiter, **not kitchen**.

### Staff (`/manage/staff`, feature `menu_admin`; design screens 15 and M17)
22. **List.** Members with display name, role, email, "Last active" and status (active or
    turned off, as a word), with filters per role and counts ("6 accounts · 5 active"). Open
    invites are listed separately with their status.
    - "Last active" is `tenant_members.last_seen_at`, set by a definer touch from the staff
      gate that writes only when the stored value is more than 5 minutes old and never blocks
      the response.
23. **Invite.**
    - Email and role. Owners are invited only by the platform admin (spec 009).
    - **Roles offered fit the plan.** The pickers offer only roles that can open something on
      the current plan: on Menu, manager; on Service and Full, also host, waiter and kitchen.
      The database refuses other roles with PL001. Existing members keep their role after a
      downgrade (AC 38).
    - **Who (Q-Z).** Only an owner may invite a manager; a manager may invite host, waiter and
      kitchen.
    - The invite reuses spec 010: one open invite per email and tenant, Send and Resend (at
      most 5 per invite an hour), expiry, `/invite/<id>`, a new user sets a password first,
      `/auth/confirm` links. `accept_invite` gives the invited role, not owner.
    - Sending uses Auth's invite email for a new person (service role, behind the checks of
      AC 4; ADR 0011 gets an addendum) and the sign-in link for an existing account.
24. **`max_staff`.**
    - The count is active members (owners included) plus open invites.
    - An invite is refused when count + 1 > `max_staff`.
    - An acceptance is refused when (count without this invite) + 1 > `max_staff`.
    - Turning a member on is refused like an invite.
    - All three refuse with PL002 (detail `max_staff`), shown as "Your plan allows N staff
      accounts".
    - Invite, accept and turn-on take a per-tenant staff advisory lock before counting.
25. **Change.**
    - Change a member's role and display name (1–60, as in spec 010).
    - **Who (Q-Z).** A manager changes host, waiter and kitchen members only. Only an owner
      makes someone a manager or changes a manager or owner. Nobody changes their own role.
    - The tenant always keeps at least one active owner: making the last active owner anything
      else is refused (MG007).
26. **Turn off and remove.**
    - "Turn off" sets `active = false`. The membership stays; "Turn on" restores it (AC 24).
      Turned-off members don't count toward `max_staff`.
    - **One place.** `private.is_member` and `private.has_role` (and so `pos_require_role`)
      return false for a turned-off member. Every RLS policy, definer function and
      `realtime.messages` policy follows from that. The staff gate and the proxy show "Your
      access to <restaurant> is off". `accept_invite` never re-activates a turned-off member.
    - An already-joined Realtime channel keeps receiving until the page refreshes, as noted
      for plan changes in spec 013; the ADR records it.
    - "Remove" deletes the membership. The Auth account and the person's history (orders,
      payments, voids) stay, because they reference the user id.
    - The rules of AC 25 apply. Nobody turns off or removes themselves, and the last active
      owner can't be turned off or removed (MG007).
27. **Demo tenant.** Demo members can't be renamed, removed, turned off or have their role
    changed (spec 013 AC 5, the spec 010 rename rule); invites are refused on the demo tenant
    ("Demo: invites are off"). The demo manager sees the page read-only with a note.

### Kitchen role (product plan D5; part 006k)
28. **New role `kitchen`.**
    - `alter type tenant_role add value 'kitchen'` runs in its own migration, before any
      migration that references it.
    - It opens only `/pos/kitchen` and `/pos/bar` (feature `kds`), plus `/account`. On `/pos`
      it is redirected to `/pos/kitchen`. The table map, an order, the bill, reservations,
      queue and `/manage` give 403.
    - **Allowed writes.** Station transitions, Bump and Recall: `kitchen` is added to the
      explicit role lists of `pos_set_ticket_status`, `pos_bump_ticket`, `pos_unbump_ticket`
      and `pos_set_line_status` (station transitions only).
    - **Refused.** Everything else: opening orders, adding or voiding lines, payments, the
      sold-out switch, reservations and the queue (42501).
    - **Reads.** `orders`, `order_lines` and the `:orders` topic stay membership-based, for the
      KDS. The `payments` and `payment_lines` read policies exclude `kitchen` (host keeps its
      spec 003 access), so tips aren't readable on the kitchen tablet. Reservation and queue reads already exclude
      kitchen (four explicit roles).
    - **Catalog test.** A pgTAP test lists every public function that writes POS, reservation
      or queue tables and proves none accepts `kitchen` except the four station functions.
    - On a plan without `kds`, a kitchen member sees "Not in your plan" on every page.
29. **Seed.** `kitchen@<tenant>.demo` and the demo kitchen account move to role `kitchen`.

### Stats (`/manage`, the dashboard; design screens 12 and M14)
30. **Today** (feature `stats_basic`: Service and Full).
    - The day is the **service day** in the tenant's timezone: a bill closed at 01:30 after an
      opening at 18:00 counts on the opening day (spec 004 AC 2). A time is bucketed into the
      single row it falls in; outside every row, the calendar day.
    - Numbers, from closed orders and their non-voided payments:
      - revenue (payments minus tips), and tips shown separately;
      - closed bills and average bill (revenue ÷ closed bills);
      - covers (sum of `guest_count`) and average per cover;
      - tables occupied now ("9 of 18", non-archived tables);
      - revenue by hour of closing, the current hour marked "in progress" by text;
      - top 5 items by quantity sold (non-voided lines of closed orders), by snapshot name.
    - "Up to hh:mm" states when the numbers were computed. The page refreshes on focus.
31. **Week and month** (feature `stats_full`: Full only).
    - The last 7 and the last 30 service days, with the same numbers per day, and the totals.
    - On Service, the Week and Month tabs show "On the Full plan", not the data.
32. **Currencies never add up.** Every amount is grouped by the currency stored on the order
    lines and payments. If a period has more than one currency (after a currency change), the
    page shows one block per currency, and no total across them.
33. **How.**
    - Stats come from definer functions `stats_day(p_tenant_id, p_day)` and
      `stats_range(p_tenant_id, p_from, p_to)`, for owner and manager with the feature. They
      return aggregates only: no names of staff or guests, no order or payment ids.
    - New indexes: `orders (tenant_id, closed_at)` and `payments (tenant_id, created_at)`.
    - The parts that can live in TypeScript (averages, formatting, the "in progress" hour,
      grouping per currency) are pure functions in `lib/domain/stats/` with Vitest.
    - **Known limit.** Past days are bucketed with the current opening hours, so an hours edit
      re-buckets them. The ADR records it; storing a service date on close is a later option.
34. **Without stats** (Menu plan), the dashboard shows links to Menu, Settings and Staff, and
    no numbers.
35. **Demo.** After the nightly reset, today's demo numbers aren't zero.
    `private.seed_demo_orders` seeds only open orders today, so it is extended to also seed
    closed, paid orders (with a tip) earlier in today's service day.
36. **Reservation and queue settings** stay in `/pos/reservations` and `/pos/queue`; the
    `/manage` navigation links to them.

### Demo, plans and tests
37. **Demo.**
    - The nightly reset (`private.reset_demo_tenant`) restores the profile, opening hours,
      money display, menu (archived items and the star included), the 13b section, areas,
      tables (archived included), map elements, members (roles, names, active), and deletes
      invites. pgTAP checks that a changed value of each kind comes back.
    - **Q-Y.** On the demo tenant the profile's text fields (name, description, address,
      phone) are read-only. Menu, hours, money display and tables stay editable and are reset
      nightly.
38. **Plan downgrade.**
    - Data is never deleted on a downgrade. Areas over `max_areas` and staff over `max_staff`
      stay; only new ones are refused, and the pages say "Over your plan's limit: N of M".
    - Members keep roles their plan no longer offers; a kitchen member on Menu sees "Not in
      your plan".
    - `/manage/tables` and the stats tabs follow the current plan at the next request.
39. **Tests.**
    - **pgTAP** for every new or changed function and table:
      - tenant isolation (tenant A's owner can't read or write tenant B);
      - roles (host, waiter and kitchen refused on every manage writer) and the owner-only
        timezone and country;
      - features (PL001), including roles not offered by the plan;
      - `max_areas`, and `max_staff` on invite, accept and turn-on on Menu (3);
      - MG001–MG009, archive vs delete, the last-owner rule, the manager vs owner rules;
      - direct writes refused with 42501 (the rewritten hardening test);
      - turned-off: a turned-off waiter reads 0 orders, gets 42501 on `pos_open_order`, and
        is refused on `tenant:<id>:orders`; `accept_invite` doesn't re-activate;
      - the kitchen role catalog test and the payments read exclusion;
      - archived refusals: `pos_open_order`, `pos_add_line`; an archived table is never in
        availability or `queue_eta_inputs`;
      - hours: overlap across midnight and Sunday→Monday, validation after the whole replace,
        touching rows as one period (an 11:00 120-minute booking is offered on an all-day
        restaurant; an all-day queue entry doesn't expire at 12:00 or 00:00; with every day
        open all day, a booking only needs to fit its duration and an entry's
        `service_ends_at` is `joined_at` + 12 hours);
      - tables in use: a seated reservation with a future end and a queue entry seated in the
        current period each block delete and area move (MG006);
      - `public_page_menu`: a foreign or archived id is refused at publish and never rendered;
      - the timezone refusal; `set_tenant_money_display`; the 13b publish rules;
      - stats on a fixture day with two currencies and a voided payment; the demo reset.
    - **Vitest** for the pure functions: hours overlap and open periods (a case table shared
      with pgTAP, including a whole week of touching rows: no end, search stopped at 7 days), the money preview, grid overlap and snapping, service-day bucketing, stats
      grouping per currency, the manage token's tenant binding, idle and 8-hour rules, the
      prefetch check, accent-insensitive search.
    - **Playwright**, on desktop and the 10" tablet:
      - re-auth: wrong password, success, idle expiry (a short TTL in test mode), "Close
        now", navigating to `/pos` revokes, rendering or hovering a `/pos` link inside
        `/manage` keeps the token, a token from another tenant is refused;
      - settings: profile, the owner-only fields, hours with an overnight row and "Open all
        day", an overlap refused;
      - money display: set "€", before the amount, with a space; the public menu shows
        "€ 42,00" (the e2e moved from 009 amendment 1);
      - menu: create, edit price, star, reorder, archive an ordered item while an order on it
        is open (the bill is unchanged);
      - 13b: criteria 1–9 and 11 through the UI;
      - tables: drag on a touch device, add an area to the limit, delete vs archive, refused
        while in use, lowering seats under a booking refused, the POS map updates live;
      - staff: invite a waiter (Mailpit), accept, change the role, turn off (the member loses
        access), a manager can't invite a manager, `max_staff` on Menu, the last owner, role
        picker per plan;
      - kitchen: lands on `/pos/kitchen`, 403 on the table map and `/manage`, can bump;
      - stats: today's numbers on a fixture day; Week and Month hidden on Service; two
        currencies shown separately;
      - isolation: tenant A's manager can't reach tenant B's `/manage` or its functions.
    - **Docs.** README (manage, kitchen role, staff invites), ROADMAP phase 9 done, ADR 0011
      addendum (staff invite emails), an ADR for archive instead of delete and turned-off
      members (with the Realtime and stats known limits).

## Out of scope

- Image upload for items or the restaurant (no storage yet); `og_image_url` stays admin-only.
- The per-table QR codes and their "table page" (design 14; spec 008 guest requests), tablet
  PINs (design 15; no spec), and the floor-plan builder with floors and round tables (design
  14b, `prototype`).
- Changing the currency (platform admin only, spec 009), the slug, the plan, or billing.
- Modifiers, variants, combos, menus per time of day, taxes, and price history.
- Restoring archived items or tables.
- For 13b: more than 4 dishes, photos, scheduling, several sections, per-language titles.
- Printers, fiscal receipts and devices, Verifactu, payments through a provider.
- Exporting stats (CSV) and staff performance stats.
- Where the design canvas and `docs/design/README.md` disagree, the README wins.

## Data

| Table / column | Change | Read | Write |
| --- | --- | --- | --- |
| `tenant_role` enum | adds `kitchen` (own migration) | — | — |
| `tenant_members` | adds `active boolean not null default true`, `last_seen_at timestamptz` | active members of the tenant (as today) | definer functions only; `last_seen_at` by the gate's definer touch |
| `tenant_invites` | `role` allows `manager`, `host`, `waiter`, `kitchen` besides `owner` | definer functions | definer functions; staff invites by owner/manager per AC 23 |
| `menu_items` | adds `archived_at timestamptz` and `featured boolean not null default false` | public read excludes archived; `featured` readable by anon | definer functions (`menu_admin`) |
| `menu_categories` | — | as today | definer functions |
| `public_page_menu` (new) | `tenant_id` pk, `shown boolean`, `title text` (≤ 30, nullable), `item_ids uuid[]` (≤ 4, ordered, the tenant's own non-archived items) | anon and authenticated (feature `public_page`) | one publish definer (owner, manager) |
| `areas`, `map_elements` | — | members (as today) | definer functions (`tables_admin`) |
| `dining_tables` | adds `archived_at`; the label is unique via a partial unique index `where archived_at is null` (replacing the full unique constraint) | members; archived hidden from map, POS, booking and queue | definer functions (`tables_admin`) |
| `opening_hours` | whole-week replace; validation after the insert; no other table references its ids | public (as today) | `manage_replace_hours` only |
| `tenants` | — (profile, country, timezone, money display columns exist) | as today | `manage_update_profile` (timezone and country owner only), `set_tenant_money_display` (owner and manager) |
| `payments`, `payment_lines` | read policies exclude `kitchen` | owner, manager, host, waiter | as today |
| `orders`, `payments` | new indexes `(tenant_id, closed_at)`, `(tenant_id, created_at)` | — | — |
| stats | no table; `stats_day`, `stats_range` definer functions | owner and manager with the feature | — |

"History" means any foreign-key reference: order lines for items; orders, reservations or
queue entries for tables. "Active" means `archived_at is null`.

The manage token is a cookie (no table). Its payload gains the tenant id.

Error codes: MG001 hours overlap · MG002 category not empty · MG003 area not empty · MG004
map overlap or off-grid · MG005 stale version · MG006 table in use (also seats under a
booking) · MG007 last active owner · MG008 timezone change blocked · MG009 more than 4 public
dishes · MG010 member or invite not found · MG011 an open invite exists · MG012 invite not open
· MG013 invite email limit (per invite, or detail `tenant`) · MG014 demo locked. PL001 and PL002
as in spec 013. (MG010–MG014 added in 006a, tech lead, 2026-12-25.)

## Decisions

Q-T to Q-Z were decided by the product owner and tech reviewer on 2026-12-25.
- **Q-T. Demo re-auth.** The re-auth form shows the demo password on `is_demo` tenants only;
  it is already public through the one-click logins (AC 5).
- **Q-U. Timezone and country.** Owner only. The timezone is refused while orders are open,
  future `requested` or `booked` reservations exist, or queue entries are `waiting` or
  `called` (AC 6).
- **Q-V. "Open all day".** Two rows, 00:00–12:00 and 12:00–00:00, shown as one row, and
  touching rows form one open period (AC 7).
- **Q-W. Archive.** What has history is archived, what hasn't is deleted. Archived table labels
  are reusable; archived items aren't restorable in this phase (AC 10, 16).
- **Q-X. Direct grants.** Revoked on the six admin tables, with every caller moved to definer
  functions in the same PR (AC 21).
- **Q-Y. Demo profile text.** Read-only on the demo tenant; menu, hours, money display and
  tables stay editable and are reset nightly (AC 37).
- **Q-Z. Manager powers.** A manager manages host, waiter and kitchen; only an owner invites or
  changes managers and owners. Nobody changes their own role; the last active owner is
  protected (AC 23, 25, 26).
- **Every manage write is a definer function** with the role, feature and limit checks. The
  re-auth token is checked by the server, not by the database (CLAUDE.md).
- **Q16 and Q17 are the owner's questions, confirmed by the owner on 2026-12-25**
  (design review 2026-12-25): 13b keeps its
  own ordered list (at most 4), separate from the Recommended star; leaving with unpublished
  changes asks for confirmation, with no stored draft.

## Open questions

None open. Q16 and Q17 were confirmed by the owner on 2026-12-25 (see Decisions).

## Suggested parts

In this order; each part is one or more PRs of at most 50 files, and ends with its pgTAP,
Vitest and Playwright tests and its docs.
1. **006a, access and staff:** the tenant-bound manage token, re-auth and revocation (with the
   prefetch rule), the `/manage` shell and navigation, staff list, invites by role and plan,
   role changes, turn off (in `is_member`/`has_role`) and remove, `max_staff` with the lock,
   `last_seen_at`.
2. **006k, kitchen role:** the enum migration, the role-list review and catalog test, the
   payments read exclusion, routing, the seed change (AC 28–29).
3. **006b, settings and menu:** profile, country, timezone, opening hours with open periods
   (with the 004 and 005 amendments), money display, menu admin with the star and archive,
   the revoked grants for menu and hours.
4. **006e, the menu on the public page:** screen 13b and the public section (AC 13a–13b).
5. **006c, tables:** the 2D editor, areas with `max_areas`, archive and the exclusions of AC 17,
   in-use and seats rules, the `:tables` topic, the revoked grants for tables.
6. **006d, stats:** service-day aggregates, today, week and month, currencies kept apart, the
   indexes.
