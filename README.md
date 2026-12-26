# Restaurant Platform

A multi-tenant product with subscription plans (Menu, Service and Full) and a demo
restaurant. Each restaurant is a tenant with its own public page and QR menu, a POS for
waiters, a kitchen display, online reservations and a queue that mixes online and walk-in
guests. The plan decides which features a restaurant can use. It is a portfolio project
and a learning project for Next.js and for agent-driven development. All data is fictional.

Status: phases 1 to 12 are done, the last being guest requests from a QR code at the table (phase 12). Every screen uses the shared components in `apps/web/components/ui` and every route has an animated loading skeleton. Next is phase 13 (floor and POS extras), then phase 14 (multi-language UI). See
[docs/ROADMAP.md](docs/ROADMAP.md).

## Live demo

Coming in phase 10. There is no public URL yet.

The demo restaurant is Bistro Central (`bistro`, flagged `is_demo` in the database). The
platform page has a "Try the demo" entry that opens its login page. The password for every
demo account is `Password@123!`. On its staff pages, the demo banner has a plan dropdown,
so a visitor can switch the plan and see the locked sections change at once. See [ADR 0008](docs/adr/0008-demo-tenant.md).

| Email                 | Role    | One-click button  |
| --------------------- | ------- | ----------------- |
| `manager@bistro.demo` | manager | Log in as manager |
| `waiter@bistro.demo`  | waiter  | Log in as waiter  |
| `kitchen@bistro.demo` | kitchen | Log in as kitchen |
| `host@bistro.demo`    | host    | Log in as host    |

Only the demo restaurant has one-click logins and the demo banner ("Demo restaurant, data
resets every night"). The server refuses a one-click login for any other restaurant, and
demo accounts cannot change their password, email or display name. Other restaurants in a
local database (`barul-vechi` and the `e2e-*` tenants, from `supabase/seed-fixtures.sql`)
are test fixtures (never load that file into a real deployment, not even with `db push --include-seed`): they sign in with email and password and have no banner.

The demo restaurant opens with a small sample floor: a seated table, a table with food ready,
a table whose bill is part paid, and one bar stool. It also keeps one archived table (S7) for history. It also opens with a queue of five
groups, one of them called for table S3. Visitors can join the demo queue from its join page
(`/r/bistro/queue`). Their places expire 30 minutes after they join (or at closing, if that comes first), and joining works outside
opening hours. The join page says "Demo: nothing is sent". Reset the local data with `pnpm db:reset`.
The nightly reset (the `reset_demo` job of the [maintenance workflow](#the-maintenance-workflow)) runs `private.reset_demo_tenant`. `createOrResetDemoTenant()` in
`apps/web/lib/demo/reset.ts`. It is a server-only function, not a route. It creates the demo
restaurant if the database has none, then resets it. On a production database, which runs no
seed, run it once by hand after deploy, or run `select private.ensure_demo_tenant();` in the
Supabase SQL editor.

## Screenshots

Coming in phase 10.

## Features

Phase 1 (foundation):

- pnpm and Turborepo monorepo with a Next.js 16 app and a shared package
- Multi-tenant database in Postgres, with Row-Level Security on every table
- Tenant resolution by subdomain (`bistro.example.com`) or by path (`/r/bistro`)
- Email and password login with five roles: owner, manager, waiter, host, kitchen
- Role checks at the proxy and on the server, with 404, redirect and 403 pages
- Demo tenant: one-click logins and a demo banner on the restaurant flagged `is_demo`
- Continuous integration: format, lint, types, unit tests, hook tests, build,
  database tests and end-to-end tests
- Agent tooling: role-based agent definitions, guardrail hooks and a feature skill
- `/pos` placeholder page (replaced by the POS in phase 3)

Phase 2 (public page and QR menu):

- Public restaurant page: description, address, phone (tap to call), weekly opening
  hours, and "Open now" or "Closed" with the next change time in the restaurant's timezone
- QR menu by category: prices, descriptions, the 14 EU allergens and the dietary labels
  vegetarian, vegan and spicy, as text
- Sold-out dishes stay visible, muted and labelled
- Dish page for each item, with a 404 for unknown dishes
- Schema.org JSON-LD for the restaurant and its menu, canonical links, Open Graph tags,
  `sitemap.xml` and `robots.txt`
- QR code for the menu in `/manage`, downloadable as SVG and PNG, with a print view for an A6 card
- Works by subdomain and by path

Phase 3 (POS, done; see the POS section):

- Table map by area. Each room is drawn from its data: square, rectangle and stool
  tables, a bar, walls and an entrance. One state per table: Attention, Bill, Seated or Free
- Order screen: open a table or a stool, add items with quantities and notes, send, serve,
  void (owners and managers) and cancel
- Kitchen and bar displays: tickets oldest first, with Start, Ready, Handed over,
  Recall and Late
- Bills: pay the rest, an equal split of 2 to 20 parts, or pay by item. A tip on every
  payment. Owners and managers void a payment. Close when the balance is 0
- Sold-out switch on the order screen, and the open orders list (with today's closed
  orders for owners and managers)
- Money format per restaurant (data only)
- Order numbers per restaurant, and staff display names
- Live updates through Realtime

Phase 4 (product tenancy and plans, done; see [Plans](#plans)):

- Plans Menu, Service and Full, with features and limits stored as data
- Feature guards in the database, on the server and in the proxy, with a "Not in your plan"
  page
- Demo plan dropdown, at most one change per 5 seconds, with live refresh on every device
- The demo flag (`is_demo`) replaces the `DEMO_MODE` setting

Later phases (see [docs/ROADMAP.md](docs/ROADMAP.md)):

- Phase 5 (done): platform admin: create, edit and delete restaurants, owner invites, plans,
  currency and an audit log. See [Platform admin](#platform-admin)
- Phase 6 (done): accounts: profile, password change, forgot password and owner invites. See
  [Accounts](#accounts-phase-6) and [Invites](#invites)
- Phase 7 (done): online reservations with time slots, table assignment and no-shows. See
  [Reservations](#reservations-phase-7)
- Phase 8 (done): queue with live position and ETA, a public queue screen and optional
  Web Push. See [Queue](#queue-phase-8)
- Phase 9 (done): `/manage` with password re-login, staff admin (006a) and the kitchen
  role (006k), both done. See [Manage](#manage-phase-9). Part 006b is done too:
  - Settings: profile, weekly opening hours (overnight rows and "Open all day"), and money
    display with a live preview
  - Menu: categories with a station, items with the Recommended star, and delete or archive
  - The password re-login of `/manage` is enforced in the database too: a manage session per Auth session
    and restaurant (10 minutes idle, 8 hours at most), opened by the unlock form, so a signed-in manager's own
    token cannot call the `manage_*` functions without it (ADR 0016)
  - Part 006e is done too: the menu on the public page (screen 13b). See
    [The menu on the public page](#the-menu-on-the-public-page-part-006e)
  - Part 006c (the tables editor) and part 006d (stats, see [Stats](#stats-part-006d)) are done too
  - Part 006f (the activity log, see [Activity log](#activity-log-part-006f)) is done too
- Phase 9b (done): the design system and loading states. Every screen is built from the shared
  components in `apps/web/components/ui` (tables, selects, notices, tabs, empty states, form pieces),
  styled only with the design tokens (`docs/design/`). Every route with a `loading.tsx` shows a skeleton
  shaped like its page, which fades in after 150 ms (a faster load shows nothing), pulses, and is still
  under reduced motion. It is announced once ("Loading orders…"), and a refresh, a Realtime update or a
  button press never shows one: the page updates in place and a pending button keeps its width. Layout
  shift is checked at 0.1 or less on the public menu, the POS map and the `/manage` stats. See
  [the Loading rules](docs/design/README.md#loading) and
  [the deviations as built](docs/plans/9b-design-system-and-loading.md)
- Phase 10: offline order queue (PWA), nightly demo reset, rate limiting, deploy
- Phase 12 (done): guest requests from a QR code per table, and the **To resolve** inbox for
  staff. See [Guest requests](#guest-requests-phase-12)
- Phase 13 to 14: floor and POS extras, and multi-language UI (always last)

## Plans

Each restaurant has one plan. The plan decides which features it can use. A locked
section shows "Not in your plan" and the lowest plan that includes it. The guards are
the source of truth: the navigation only hides locked sections.

| Plan    | Includes                                                                                                                                                                              | Staff / areas |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------- |
| Menu    | Public page, QR menu, menu, hours and profile admin, money display                                                                                                                    | 3 / 1         |
| Service | Menu, plus POS (table map, orders, bills, splits, tips, orders list, sold-out switch), kitchen and bar displays, 2D map editor, today's stats, activity log, move order, staff search | 15 / 3        |
| Full    | Service, plus reservations, queue, guest requests, week and month stats, join tables, Hot and Cold stations, 3D map                                                                   | unlimited     |

Sign-in works on every plan. The limits are stored now and enforced when staff and areas
are managed (phases 5 and 9).

- The demo restaurant's plan dropdown switches its plan. Other restaurants have no dropdown.
- Plans are data: the tiers are rows in the migration and seed, not code. See
  [ADR 0009](docs/adr/0009-plans-and-feature-guards.md).

## Platform admin

The platform admin runs the platform, not a restaurant. An admin is not a member of any
restaurant, so the role cannot read a restaurant's orders, payments, reservations or queue
entries. The design is in [ADR 0010](docs/adr/0010-platform-role-vs-tenant-roles.md).

Phase 5 is done (spec 009, amendments 1 and 2). The admin:

- sees every restaurant in a list: name, slug, plan, a Demo label, owner state (Has owner,
  Invite open or No owner) and created date. The list searches by name or slug and shows 50
  rows a page;
- creates a restaurant with a name, a slug, a timezone, a currency and a plan (Menu, Service
  or Full). A reserved or taken slug is refused. A new restaurant has no staff, menu, tables
  or hours. Its public page says "The menu is coming soon" and stays out of search engines
  and the sitemap until it has one available dish;
- edits the name and timezone. The slug cannot change;
- deletes a restaurant, but only while it is empty: no staff, no accepted invite and no data
  such as areas, tables, hours or orders. Otherwise the app refuses the delete;
- invites an owner by email. The invite is stored and listed as open, expired, accepted or
  revoked, and the admin sends it by email (see [Invites](#invites)). A restaurant may have
  more than one owner. The admin can revoke an open invite or re-issue it;
- assigns a plan. The form lists every limit the new plan would exceed. A downgrade keeps the
  existing staff and areas, and only new ones are refused. Open POS and manage screens refresh
  at once;
- sets a restaurant's currency. The menu is relabelled and no price is converted. The change
  is refused while the restaurant has an open order. The symbol resets to the currency code.
  The owner or manager then sets the symbol and the separators in `/manage/settings` (phase 9);
- reads the last 20 audit entries of a restaurant. Every admin write adds one entry. The log
  holds no passwords or secrets, and it keeps its entries after a restaurant is deleted.

### Billing, deactivation and usage (phase 10)

Spec 009, amendment 3. There are no payments, invoices or billing emails. The admin records by
hand whether a restaurant pays. The design is in [ADR 0019](docs/adr/0019-deactivated-tenants.md)
and [ADR 0020](docs/adr/0020-billing-and-plan-write-paths.md).

#### Billing

Each restaurant has a billing period (monthly or yearly), a next billing date and a
Complimentary switch. The state is worked out from the restaurant's own local date and is never
stored:

| State                    | Badge                                  |
| ------------------------ | -------------------------------------- |
| Complimentary            | Complimentary                          |
| No period and date       | Billing not set                        |
| Date passed              | Overdue by N days                      |
| Today up to 7 days ahead | Due today, Due tomorrow, Due in N days |
| Later                    | no badge, only the date                |

- **Mark as paid** moves the date one period after the current date, not after today. The day
  stays on the day the date was first set, clamped to the end of short months: 31 Jan, 28 Feb
  (29 in a leap year), 31 Mar, 30 Apr. Pressing it twice moves the date once, because the button
  carries the date the admin saw.
- **Overdue is a badge only.** It locks nothing.
- The Billing tab shows "Last marked paid" with its date and who did it: "you (<email>)" for the
  signed-in admin, "another platform admin" for anyone else, or "Never marked paid".
- The list shows the badge and filters by billing state. Every change is an audit entry.
- One function, `private.tenant_billing_apply`, writes the billing fields, and
  `private.tenant_plan_apply` writes the plan. A later Stripe webhook will call the same two.

#### Deactivating a restaurant

The admin can deactivate a restaurant without deleting it, and reactivate it. The demo cannot be
deactivated. Nothing is deleted or cancelled.

- Staff lose access at once. Open `/manage` sessions end, open `/pos` and `/manage` screens
  refresh to a "deactivated" page, and sign-in is refused. After a reactivation, owners and
  managers enter their password again.
- Staff areas answer 403 with a "deactivated" page (`tenant-off`). The public page, menu, booking
  and queue answer 503 "temporarily closed" (`tenant-closed`), with `noindex`, and the restaurant
  leaves the sitemap. Both are internal routes of the proxy and answer 404 for an active
  restaurant. A booking or queue form still posts to the server, which refuses it.
- A guest who already has a private booking or queue link still sees it and can cancel or leave,
  with a notice and the restaurant's phone. Nobody can book or join.
- The confirmation shows the open orders, upcoming bookings, people waiting and active staff, so
  the admin can tell the restaurant. Upcoming bookings are kept.

#### Usage

- **One restaurant.** `/admin/tenants/<id>/usage` shows 7, 30 or 90 days (`?days=`):
  - closed orders and revenue, one line per currency with its ISO code (never added across
    currencies; tips are not counted);
  - reservations created and queue joins;
  - outbox messages, with a count per status;
  - active staff against the plan limit ("3 of 5", or "3 (no limit)");
  - menu items, tables and the last activity.

  Orders and revenue are counted the same way as the manage dashboard
  ([ADR 0017](docs/adr/0017-archive-and-stats-known-limit.md)). The page shows no guest or staff
  names.

- **The platform.** `/admin` shows an overview above the list, for the last 30 days: restaurants
  (active, deactivated, complimentary, overdue), totals of orders, reservations, queue joins and
  revenue per currency, and the 5 most and 5 least active restaurants. Activity is orders plus
  reservations plus queue joins. The demo and deactivated restaurants are left out of the
  rankings, and ties go to the oldest restaurant. The totals and the ranking are computed on the
  server.
- **History.** A "Last 12 months" table of monthly totals comes from a nightly snapshot,
  `private.tenant_usage_daily`. It keeps deleted restaurants and leaves out the demo. Until the
  snapshot has run, the table says "No history yet". The figures above it are live and do not
  depend on it.

The nightly workflow runs the snapshot (see
[the maintenance workflow](#the-maintenance-workflow)). PostgREST does not expose the `private`
schema, so it runs with `psql` as the database owner. To run it by hand
(for yesterday in each restaurant's time zone; running it again the same day gives the same
rows):

```sh
psql "$SUPABASE_DB_URL" -c "select private.snapshot_tenant_usage();"
```

Locally, the connection string is `postgresql://postgres:postgres@127.0.0.1:54322/postgres`.

### Reach it locally

Run `pnpm db:reset` so the fixture admin exists, then `pnpm dev`, and open
`http://localhost:3000/admin`. Sign in as `admin@platform.test` with `Password@123!`. The
area is on the root host only. `http://admin.localhost:3000` redirects to
`http://localhost:3000/admin`. After sign-in the area stays open until 10 minutes pass
without use, and then it asks for the password again.

The fixture admin comes from `supabase/seed-fixtures.sql`. Local and CI databases get it.
Production never does.

### Add the first admin in production

Only the project owner does this, once, after the first deploy. No screen or route creates
admins.

1. In the Supabase dashboard, under Authentication, create the user with the owner's email
   and a password.
2. In the Supabase SQL editor, run the statement below with the owner's email in place of
   `<email>`.

   ```sql
   insert into private.platform_admins (user_id)
   select id from auth.users where email = '<email>';
   ```

   If the statement inserts no row, the user does not exist yet. Create the user first.
   Running it a second time fails on the primary key. That is harmless.

3. Open `https://<your root domain>/admin` and sign in.

> **Warning.** Never load `supabase/seed-fixtures.sql` into a hosted database, and never run
> `supabase db push --include-seed`. The fixture adds `admin@platform.test` with a known
> password.

## Accounts (phase 6)

Phase 6 is done (spec 010: 010a accounts, 010b invites). Every signed-in
staff member, and the platform admin, has a "My account" page. The user chip in the staff
header links to it.

- **Page.** `/r/<restaurant>/account` for staff (also on the restaurant's subdomain) and
  `/admin/account` for the platform admin. It shows the email read-only and has three forms:
  the display name, the password and the theme.
- **Display name.** 1 to 40 characters, stored per restaurant. The header shows the new name
  on the next render.
- **Password.** Asks for the current password and the new one twice. The new one has at least
  10 characters and differs from the current one. A wrong current password is refused, and five wrong tries in 15 minutes lock the form for a while.
- **Theme.** System, Light or Dark, set as `data-theme` on the staff and admin screens.
- **Forgot password.** Linked from every login page. The form always answers "If an account
  exists, we sent a link", so it never reveals whether an account exists. The email links to
  `/auth/confirm`, which only shows a Continue button (a mail scanner that opens the link
  cannot use it up). Then `/auth/reset` takes the new password and signs the user in. The
  link works once, in any browser.
- **Demo accounts.** They are shared by every visitor, so their display name and password
  are read-only on the page, forgot password sends nothing for them, and a theme is kept in
  the browser only.

### Mail locally

`supabase start` also starts Mailpit, which catches every email the local Auth sends (reset
links and invites). Open `http://127.0.0.1:54324` to read them; nothing leaves your
machine. The Playwright tests read the same inbox through its HTTP API
(`e2e/support/mailpit.ts`). The templates are in `supabase/templates/` and are wired in
`supabase/config.jsonc`. After you change the config, restart the local stack once so Auth
picks it up.

## Invites

A platform admin makes a restaurant's first owner by invite. There is no self-serve sign-up
(Auth sign-up is off), so an email address can only join through an invite.

1. **Store.** On the restaurant's page in `/admin`, the admin types the owner's email. The
   invite is listed as "Open, not sent yet".
2. **Send.** The admin presses "Send invite to <email>". The invite then expires after 7 days
   and the admin can press "Resend" (at most 5 sends per invite an hour). A new email gets
   Supabase's invite mail ("You've been invited"). An email that already has an account gets
   a sign-in link ("Your sign-in link"). The server tries the invite first and falls back to
   the link when Auth says the address is registered.
3. **Open the link.** It goes to `/auth/confirm`, which shows a Continue button, then to
   `/invite/<id>`. The link works in any browser, because the server sends it from a client
   that stores no PKCE cookie.
4. **Accept.** A new user sets a password (10 characters or more) and types a display name,
   prefilled with "Owner". An existing user only confirms the name. Accepting makes them the
   owner and lands them on `/r/<restaurant>/manage`. An existing user who is already signed
   in can also accept from the "Invitations" list on their account page.
5. **Refusals.** The page refuses an invite for another email address, and one that was
   revoked, expired or already accepted. It grants nothing and offers to sign out.

Admin writes and the invite email use the Supabase service role, only behind the admin
re-auth check. The database functions are not callable with the admin's own session. See
[ADR 0011](docs/adr/0011-service-role-for-admin-functions.md). Staff invites on `/manage/staff`
send their email the same way, behind the `/manage` checks (the addendum in that ADR).

Locally, read the mails in Mailpit (`http://127.0.0.1:54324`). The e2e test
`e2e/admin.invites.spec.ts` runs both flows (new and existing user) and removes what it
created through `e2e_drop_tenant`, a function that exists only in `supabase/seed-fixtures.sql`.

### Hosted Supabase settings needed at launch

The full launch list is issue #117. The settings below are the ones phase 6 needs. Confirm
email must be on and sign-up off: that is the safeguard behind invite acceptance.

`supabase/config.jsonc` only configures the local stack. In the hosted project's dashboard,
under Authentication, set the same things by hand before launch:

1. **Email templates.** Paste the templates from `supabase/templates/` (reset password, invite and
   sign-in link). Each links to
   `{{ .SiteURL }}/auth/confirm?token_hash=...`, so the Site URL must be the production URL.
2. **Minimum password length** of 10 (`minimum_password_length`).
3. **Require current password** when updating a password (`require_current_password`).
4. **Redirect URLs.** Allow the production origin and the tenant subdomain wildcard, for
   example `https://example.com/**` and `https://*.example.com/**`.
5. **SMTP.** Hosted Supabase's built-in mailer is limited to a few emails an hour. Set a real
   SMTP provider for anything beyond a demo.

## Public page and QR menu

Each restaurant has a public page for guests and search engines, and a menu that the
table QR code opens. No login is needed for these routes. Each route also works through
the subdomain (`bistro.<root>/menu`).

- `/r/<tenant>`: name, description, address, phone, weekly opening hours, and "Open
  now" or "Closed" with the next change, in the restaurant's timezone. It links to the menu.
- `/r/<tenant>/menu`: categories in order, with a sticky category bar made of plain links.
  Each dish shows its name, price, description, allergens and dietary labels.
- `/r/<tenant>/menu/<itemId>`: the full description and the allergens with their names,
  with a link back to the menu. An unknown dish, or a dish of another restaurant, returns 404.
- `/r/<tenant>/manage/qr`: the QR code for the menu address, with downloads and a print
  view. Owner and manager only.
- `/r/<tenant>/manage/qr/svg` and `/r/<tenant>/manage/qr/png`: the same code as an SVG and
  as a 1024 px PNG, sent as downloads. Owner and manager only.
- `/sitemap.xml` and `/robots.txt`: served at the site root. The sitemap lists each
  restaurant's page and menu. `robots.txt` allows them and disallows `/r/*/pos`,
  `/r/*/manage` and `/r/*/login`. Unknown restaurants return 404.

Notes:

- The QR code points to `<NEXT_PUBLIC_SITE_URL>/r/<tenant>/menu`. There is one code per
  restaurant, not one per table. The server makes the code with the `qrcode` package, so
  no third-party service is called.
- Canonical links and JSON-LD use the path form on `NEXT_PUBLIC_SITE_URL`, not the subdomain.
- In this phase the hours, the restaurant profile and the menu come from the seed only.
  Editing them in `/manage` came in phase 9 (see [Manage](#manage-phase-9)). Dish photos are not built.
- Public data is cached for minutes and refreshed by tag. The open or closed line is
  computed for each request. See [ADR 0005](docs/adr/0005-public-page-caching-and-seo.md).

## POS (phase 3)

The POS is the staff side of each restaurant. It runs at `/r/<tenant>/pos`, or at
`<tenant>.<root>/pos` through the subdomain. Every member of the restaurant can open
it. The `host` role reads only. The server refuses every write from a host.

Phase 3 is done: the table map, orders, order numbers, the kitchen and bar displays,
Realtime, bills, splits, tips, the sold-out switch and the open orders list.

- **Table map (`/pos`).** Each area is one room, drawn from its data. Tables are grouped
  by area, with a tab for each area when there is more than one.
  - Each table has a shape: square, rectangle or stool. Its size is in grid units, and it
    sits at its position in the room (`pos_x`, `pos_y`). A stool is one unit, placed beside
    the bar.
  - The room also has map elements: the bar counter, walls and the entrance. They are
    drawn under the tables, with neutral colours and labels. They cannot be tapped.
  - Every table and stool shows one state, as a coloured ring, a label or icon, and text.
    The state is the first one that applies, in this order: Attention (a line is ready),
    Bill (the guest asked for the bill), Seated (the table has an open order) and Free
    (nothing is open). A seated table also shows the time since it was seated, when the
    tile has room. A stool shows only its label and its state icon. Its other details
    are in the side panel.
  - The room is scaled to fit the screen, but a grid unit is never drawn smaller than
    44 px. A room that does not fit at that size pans, so on a phone the map scrolls
    instead of shrinking. Every table and stool has a touch target of at least 44 px.
  - The map updates live, and it refreshes when a table is edited in `/manage/tables`.
  - The layout is set by the seed, by migrations and by the tables editor (see
    [Tables](#tables-part-006c)).
- **Order (`/pos/tables/<tableId>`).** Tap a free table or stool to open its order. The
  guest count starts at the table's seats and can be changed. The left side has the menu
  by category, with search. The right side has the lines with their statuses, and the
  actions Send, Bill requested, Served, Void and Cancel. Void is for owners and
  managers, and it needs a reason. Cancel is for an order with no sent lines and no
  payments. The screen shows the order number and the short name of the waiter who
  opened the order.
- **Kitchen and bar displays (`/pos/kitchen`, `/pos/bar`).** Each display shows one
  station. A menu category belongs to a station, and the kitchen is the default. A
  ticket is the lines of one order that were sent together to that station. Tickets
  sit in three columns, New, Preparing and Ready, oldest first. A ticket header shows
  the table label, the minutes since it was sent, and the order number and the waiter.
  Start moves a ticket to Preparing, Ready moves it to Ready, and Handed over removes it
  from every display. The waiter then marks its lines served. Recall lists the last 10
  handed-over tickets of the day and puts one back. A ticket that waits more than 15
  minutes without being ready shows Late. The displays update live.
- **Order numbers and names.** Each order gets a number per restaurant (#1, #2 and so
  on). A number is never reused, even after a cancel. Staff appear by their display
  names, for example "Andrei P." for Andrei Popa.
- **Bill (`/pos/tables/<tableId>/bill`).** Open it from the order. It lists the sent lines,
  the total, the amount paid and the balance. Three ways to pay:
  - **Pay the rest:** the whole balance in one payment.
  - **Equal split:** 2 to 20 parts of the balance. The split is stored on the order, so every
    device shows which parts are paid. The remainder goes one minor unit each to the first
    parts. A split can be cleared until one of its parts is paid.
  - **By item:** pick lines, or some units of a line (for example 2 of 3 beers). Paid units
    cannot be picked again.
  - **Tip:** none, 5%, 10% or a custom amount, on every payment. A tip never changes the
    balance or Close. Cash shows the change for the amount received.
  - **Void a payment:** owners and managers only, with a reason, before Close. Its items or
    part are open again. A paid line cannot be voided until its payment is voided.
  - **Close:** enabled when no line is draft, sent, preparing or ready, and the balance is 0.
    The table is then free. Close does not need Bump in the kitchen.
  - A split clears itself when it cannot work any more, for example after a line is sent
    once every part is paid. The bill then shows the amount left to pay, and "Pay the rest"
    settles it.
  - The bill shows one line of text: "The fiscal receipt is issued from the cash register."
    It is a hint only. This app does not issue fiscal receipts (see Production architecture).
- **Sold-out switch.** Each item tile on the order screen has "Mark sold out" and "Mark
  available". Waiters, managers and owners can use it. The public menu follows the change.
- **Orders (`/pos/orders`).** Every open order of the restaurant, with its state, the waiting
  time and the total. Search by table or order number, and filter by state. Owners and
  managers also see **Closed today**: the day's closed orders with totals, payment methods and
  tips, in the restaurant's timezone.
- **Money format.** Each restaurant stores its currency, currency symbol and position, and its
  decimal and thousands separators. The default is RON, written as "lei" after the amount,
  with a comma for decimals and a dot for thousands. The POS shows amounts in the
  restaurant's format. The platform admin sets the currency (see [Platform admin](#platform-admin)). Owners
  and managers set the symbol and the separators in `/manage/settings` (see [Manage](#manage-phase-9)).

### POS demo accounts

Each restaurant has the accounts below. Replace `<tenant>` with `bistro` or
`barul-vechi` (the latter exists in local and CI databases only). The password for all of them is `Password@123!`.

- `manager@<tenant>.demo` (manager): everything, including voids.
- `waiter@<tenant>.demo` (waiter): takes orders, sends them, marks them served, asks
  for the bill. A waiter cannot void.
- `kitchen@<tenant>.demo` (kitchen): for the kitchen or bar tablet. The kitchen role reads
  the orders and moves tickets and lines through the station states (start, ready, bump, recall); it cannot
  open or edit orders, take payments, read payments or guest data, or open `/manage`.
- `host@<tenant>.demo` (host): views the map and the displays. Every write fails.
- `staff@barul-vechi.demo` (host): a member of Barul Vechi only. The tests use it to
  check that other restaurants stay closed to it.

### The "E2E" area

Each restaurant has an area called "E2E", a 10 by 4 unit room. It has four square tables,
`E2E-1` to `E2E-4`, and one stool, `E2E-S1`. The seed gives these tables no orders. The POS
Playwright tests use only these tables. Before each run, a global setup step deletes the
orders on them. Do not use the E2E tables for a demo.

### Run the POS tests locally

The POS tests are in the `pos` project of `e2e/playwright.config.ts`. The desktop and
tablet projects skip them. The `pos-setup` project runs first, and it deletes the orders
on the E2E tables. Tests in one file run in order. Each test owns one E2E table, so files
that run in parallel do not share rows.

1. Start local Supabase and load the seed: `supabase start`, then `pnpm db:reset`.
2. Copy the `SERVICE_ROLE_KEY` value from `supabase status -o env` and export it as
   `SUPABASE_SERVICE_ROLE_KEY`. You can also put it in `apps/web/.env.local`. A value
   exported in the shell wins over the file. The setup step uses it to delete the E2E
   orders.
3. Run `pnpm test:e2e --project=pos`. Playwright runs `pos-setup` before it. To run every
   project, run `pnpm test:e2e`.

To test a production build, as CI does, export
`NEXT_PUBLIC_SITE_URL=http://localhost:3000` and run `CI=1 pnpm test:e2e`.

The cleanup step refuses to run unless the Supabase URL is `127.0.0.1` or `localhost`.
Never point these tests at a hosted project.

## Reservations (phase 7)

Phase 7 is done (spec 004). Guests book a table online; staff run the day from
`/pos/reservations`. The feature `reservations` belongs to the Full plan, so a Menu or Service
restaurant gets the "Not in your plan" page on both screens.

### Guest flow

- **Booking page.** `/r/<restaurant>/book`, also on the restaurant's subdomain. The public page
  shows a "Book a table" link only when the plan has the feature. The guest picks the party
  size (1 up to the restaurant's limit, 8 by default), a day (the next 14 days by default) and a
  time. Times come in 15-minute steps inside the opening hours. A time that cannot be booked
  stays on the screen with its reason in words: Past, Too soon, Closed or Full.
- **Details.** Name, phone (digits, spaces and `+`, stored as E.164 with the restaurant's
  country as the default prefix), the way to notify (email is the default and needs an address,
  or phone) and an optional note. A phone number or an email can hold at most 2 future bookings
  in one restaurant, and the form has a honeypot field.
- **Confirmed or requested.** A party up to the restaurant's auto-confirm limit (6 by default)
  is booked at once and gets a table. A larger party becomes a request that holds no table, if
  a fitting table is free. Staff confirm or decline it.
- **The private link.** Every booking has a random token (128 bits, stored hashed) and a link
  `/r/<restaurant>/book/<token>`. It shows the booking's state, an "Add to calendar" file
  (`calendar.ics`) and "Cancel booking", which works until the start time. The page is
  `noindex` and sends `Referrer-Policy: no-referrer`. It shows only the date, party size, first
  name, state and the restaurant's name and phone. An unknown token and another restaurant's
  token look the same. The link keeps working after a plan downgrade.

### Staff flow

`/pos/reservations` is open to owners, managers, hosts and waiters. It updates live through
Realtime (`tenant:<id>:reservations`), which carries ids only, never a name or a phone.

- **The day.** A day picker (today up to the booking window), the day's bookings in time order
  with their status and table, a **To confirm** list of requests, and **Messages**.
- **Actions.** New booking (taken by phone, the table is optional), Confirm (pick one of the
  free tables that fit) or Decline (with a reason), Change table, Change time or party, Cancel
  (with a reason), Arrived and No-show. No-show opens 15 minutes after the start time.
- **Arrived.** It seats the booking. A waiter, manager or owner also opens the order on that
  table and lands on it. A host seats the party without opening an order; the waiter opens it
  at the table. If the table still has an open order, Arrived is refused with "Table N is still
  occupied", and Change table is offered. The party is never added to the previous guests' order.
- **Table map.** A table shows "Reserved 20:30" when a booking on it starts within the next
  booking length. It is text, not only colour.
- **Settings.** Owners and managers set the booking length, the minimum notice, the booking
  window, the largest party, the auto-confirm limit and whether online booking is open, with a
  small form on the same screen (the `/manage` version comes in phase 9).

### Messages and the outbox: why nothing is sent yet

Every message to a guest (confirmation, request received, decline, change, cancel) is a row in
the `notifications` table, the **outbox**. The database function that commits the booking
change writes the row in the same transaction, so a failed message can never undo a booking.
After the response, the Server Action calls `deliver(ids)` through `after()`. It claims each
row so it is never sent twice, and hands it to a channel adapter. See
[ADR 0012](docs/adr/0012-notification-outbox-and-deliver.md).

- The demo restaurant never sends anything: its rows are put to `held`.
- Email rows of a real restaurant are sent when an email provider is configured (see
  [Email, legal pages and guest-data erasure](#email-legal-pages-and-guest-data-erasure-phase-11)),
  and are `held` when none is.
- The phone channel is a stub that logs the template id and the booking id, never the number.
  Text messages and WhatsApp are out of scope.
- Held and failed rows show under **Messages** with a "Call the guest" link, and a decline,
  cancel or change tells staff at once: "Message not sent. Call the guest: <phone>".

### Demo notes

- The demo restaurant (`bistro`) comes with bookings relative to now: one seated, one that is
  late, some later today and on the next days, a request for 8 and a cancelled one, with held
  messages. The nightly reset removes the bookings and the outbox, restores the settings and
  seeds them again.
- Its booking page says "Demo: nothing is sent, don't enter real details" and prefills a
  fictional name, phone and email, so the limits never block the next visitor.
- Real restaurants do not get the Full plan before the IP rate limit of phase 10 lands (#89,
  tracked in #117).

### Run the reservation tests locally

The Playwright tests are in the `reservations` project (desktop) and `reservations-tablet`
(1280 by 800, touch). They run one test at a time (one worker per project) on the Barul Vechi fixture, on tables no other spec uses, pick days and
times from the availability the guest page reads (so they do not depend on the time of day),
and delete their bookings afterwards. The service role has no insert or delete on the
reservation tables, so the tests create and remove bookings through two functions that exist
only in `supabase/seed-fixtures.sql` (`e2e_res_insert` and `e2e_res_cleanup`, like
`e2e_drop_tenant`; they refuse a demo restaurant and any guest not named "E2E Res..."). Export
`SUPABASE_SERVICE_ROLE_KEY` as for the POS tests, run `pnpm db:reset` after pulling, then
`pnpm test:e2e --project=reservations`.

## Queue (phase 8)

Phase 8 is done (spec 005). A restaurant with the feature `queue` (Full plan) has a queue that
mixes online guests and walk-ins. A guest sees the wait, joins from a phone and follows their
place. Staff call the next group from `/pos/queue`. A screen at the entrance shows who is called.

- **Public card.** The restaurant's page shows "Queue now": the wait for a party of 2, the
  groups waiting and "Join the queue". It shows only while the restaurant is open and the queue
  accepts guests.
- **Join (`/r/<restaurant>/queue`).** The guest gives a first name (1 to 30 characters), a party
  size (up to the largest party in the settings), an optional phone and, when there is more than
  one area, an area preference. The phone is stored as E.164 and is for staff only. It is never
  shown to guests or on the screen, and it is never used for messages. One phone can hold one
  place at a time. Joining is refused when the restaurant is closed, the queue is not accepting,
  or the queue is full (30 waiting by default).
- **Live page (`/r/<restaurant>/queue/<token>`).** The guest sees the place, the estimate, the
  groups ahead, the party and the time joined. The page refreshes by itself. When the group is
  called, it says "Your table is ready" with the table label, in large text. The guest can leave
  after a confirm step. The link is private, like a reservation's link: the token is random,
  stored hashed, `noindex` and sent with no referrer. It keeps working after a plan downgrade.
- **Entrance screen (`/r/<restaurant>/queue/screen`).** A landscape screen for a TV. It shows the
  groups called, the next five groups with their estimates, the current wait and a QR code to the
  join page. It shows only the first word of each name (at most 12 characters) and no phones. It
  needs the feature.
- **Staff (`/pos/queue`).** Owners, managers, hosts and waiters see the groups in order, with
  each group's place, name, party, source, area, wait, estimate and phone (as a call link). They can:
  - add a walk-in, with a preview of its place and a QR code to its live page;
  - call a group, with an optional table that is free and fits;
  - seat a called group at a free table. A seat by a role that may open orders also opens the
    order with the party size. A host's seat opens no order;
  - mark a no-show, at once with a confirm step, or once the call has timed out (10 minutes by
    default, set in the settings);
  - remove a group with a reason, or move it up or down one place.

  Owners and managers change the settings on the same screen: accepting, the largest party, the
  queue length, the average turn and the no-show timeout.

- **One estimate.** Every estimate (the live page, the screen, the public card and `/pos/queue`)
  comes from one pure function, `apps/web/lib/domain/queue/eta.ts`. It runs on the server for the
  first render and in the browser while polling. The database stores no estimate. The browser
  uses the server's time, never its own clock.
- **Updates.** The live page polls every 10 seconds and the entrance screen every 5 seconds, by
  calling the database with the public (anon) key. They pause while the tab is hidden, refresh
  when the tab is shown again, and back off to 30 seconds after errors. The public pages have no
  public Realtime channel. Staff screens use private Realtime (`tenant:<id>:queue`), which sends
  ids and statuses only.
- **Web Push (optional).** "Notify me when it's my turn" asks the browser for permission. A call
  then sends a notification to that browser only: "Your table at <restaurant> is ready". The
  notification opens the restaurant's queue page. Push needs the three VAPID variables (see
  [Optional: Web Push](#optional-web-push)). Without them the switch is hidden. The live page
  still shows the call. On iPhone, Safari sends push only to an installed web app. That comes
  with the PWA work in phase 10.
- **Expiry.** An entry belongs to the opening-hours row it joined in. A row from 18:00 to 02:00
  ends at 02:00, and the entry closes then. Reads only report the closed state. The next write
  stores it.

Routes:

- `/r/<restaurant>`: the public card
- `/r/<restaurant>/queue`: join
- `/r/<restaurant>/queue/<token>`: the live page
- `/r/<restaurant>/queue/screen`: the entrance screen
- `/r/<restaurant>/pos/queue`: the staff list (also on the restaurant's subdomain)
- `/sw.js`: the service worker, on every host

### Run the queue tests locally

The Playwright tests are in the `queue` project (desktop) and `queue-tablet` (10-inch tablet, touch).
They run one at a time on the `e2e-queue` fixture restaurant, which only they use. The
fixture's accounts are `owner@e2e-queue.test`, `manager@e2e-queue.test`, `host@e2e-queue.test` and
`waiter@e2e-queue.test`, all with the password `Password@123!`. The tests need no service role key. Run
`pnpm db:reset` after pulling, then `pnpm test:e2e --project=queue`. The unit tests for the ETA, the
polling and the push payload run with `pnpm test`.

## Manage (phase 9)

Phase 9 is done (spec 006). Parts 006a, 006k, 006b, 006e, 006c, 006d and 006f are in: the unlock, its session
rules, the staff page, the kitchen role, the settings and menu, the menu on the public
page, the tables editor, the stats dashboard and the activity log. The area is
`/r/<restaurant>/manage`, or `<restaurant>.<root>/manage` through the subdomain. The design is
in [ADR 0013](docs/adr/0013-manage-token-and-revocation.md) and
[ADR 0014](docs/adr/0014-turned-off-members.md).

### Unlock and sessions

Only an owner or a manager opens `/manage`, on every plan. Other staff get the 403 page. Until
the account unlocks the area, `/manage` shows one form: the signed-in email and a password field.
The password is checked again, with no second sign-in. Five wrong passwords in 15 minutes stop the
form for 15 minutes. On the demo restaurant, the form shows the demo password, as the one-click
logins already do.

The unlock lasts while the area is in use. Each `/manage` page keeps it alive. It ends 10 minutes
after the last use, or 8 hours after the unlock, whatever the activity. "Close now" in the
`/manage` header ends it at once. Leaving for a staff page outside `/manage` (`/pos`, `/account`)
ends it too. A link to such a page inside `/manage` only prefetches it, and that does not end the
unlock. Signing out ends it. A role change, a turn-off or a removal ends access at the next
request, because every request checks the role and the active flag again. The unlock is tied to
one restaurant and to the current sign-in: it opens no other restaurant, and a new sign-in needs
the password again.

### Staff page

`/r/<restaurant>/manage/staff` (also on the subdomain) lists the members and the open invites.
Owners and managers see it on every plan.

- **List.** Each member has a display name, a role, an email, "Last active" and a status: active
  or turned off. "Last active" is updated at most every 5 minutes. Open invites are listed apart,
  with their state.
- **Roles.** Owner, manager, host and waiter. Nobody is made an owner on this page, because owners
  come from the platform admin. A kitchen role follows in part 006k. The roles offered depend on
  the plan. A manager needs `menu_admin`, which every plan has. A host or a waiter needs `pos`,
  which Service and Full have. A downgrade keeps the roles that existing members have.
- **Who may do what.** An owner can invite, change, turn off and remove any member, except that
  no one is made an owner here. A manager can invite, change, turn off and remove hosts and
  waiters only. A manager cannot invite or make a manager. Nobody changes their own role, turns
  themselves off or removes themselves, though anyone can rename themselves. The last active owner
  cannot be changed, turned off or removed.
- **Invites.** Enter an email and a role. There is one open invite per email. Send emails the
  invite. A new person sets a password first. An existing account gets a sign-in link. An invite
  expires after 7 days. Resend works at most 5 times an hour for each invite, and a restaurant may
  send 20 invite emails an hour. Revoke closes an invite. A revoked invite does not delete the
  account that Auth created for a new person, and that account stays unconfirmed. Locally, read
  the mails in Mailpit (`http://127.0.0.1:54324`). The demo restaurant has no invites.
- **Limit.** `max_staff` counts the active members, owners included, and the open invites. Menu
  allows 3, Service 15 and Full no limit. At the limit, an invite, the acceptance of an invite and
  a turn-on are refused: "Your plan allows N staff accounts". A downgrade keeps the staff already
  there.
- **Turn off and on.** Turning off keeps the membership and ends the person's access at once. Their
  next request shows "Your access to <restaurant> is off". Turning on restores the access and
  counts toward the limit. Removing deletes the membership. The account, and the person's orders,
  payments and voids, stay.
- **Demo.** The demo restaurant's members cannot be renamed, removed, turned off or given another
  role. A demo manager sees the page read-only, with a note.

### Settings and menu (part 006b)

The settings page is `/r/<restaurant>/manage/settings` and the menu admin is
`/r/<restaurant>/manage/menu`. Both need the feature `menu_admin`, which every plan has.

- **Profile.** Name, description, address and phone. Owners and managers change them. Only
  the owner changes the timezone and the country. A changed country applies to the numbers typed
  from then on. A timezone change is refused while an order is open, a booking is requested or
  booked in the future, or a queue entry is waiting or called. The demo restaurant's text
  fields are read-only.
- **Opening hours.** A week editor in 15-minute steps. A row may end after midnight (18:00 to
  02:00). Rows of one day may not overlap, and an overnight row may not overlap the next day's
  rows. Touching rows are allowed. "Open all day" writes two rows (00:00 to 12:00 and 12:00 to
  00:00) and shows them as one. Saving replaces the whole week. Bookings already made stay, so
  check To confirm in Reservations.
- **One open period.** Touching rows form one open period, also across midnight and from Sunday
  to Monday. Bookings and queue entries end at the end of that period. A whole week of touching
  rows has no end, so a queue entry gets 12 hours. The database (`private.hours_period_end`) and
  the app (`periodEnd` in `apps/web/lib/domain/hours/periods.ts`) use the same rule. The shared
  case table in `packages/shared/src/hours-cases.ts` tests both.
- **Money display.** The symbol, its position, a space or none, the decimal separator and the
  thousands separator, with a live preview. The currency is set by the platform and is read-only
  here.
- **Categories.** Each has a station, kitchen or bar. A change applies to the lines added later.
  Reorder with the up and down buttons, or by drag. A category with items cannot be deleted.
- **Items.** Name, description, price (typed in the restaurant's format, up to 1.000.000,00),
  category, allergens, dietary tags, available and the Recommended star. A starred item shows
  "House recommendation" on the QR menu. "Available" is the same switch as the POS sold-out switch.
- **Delete or archive.** An item that any order line uses is archived. It leaves the menu, the
  QR menu, the POS and the add list, and it cannot be restored in this phase. An item without
  history is deleted.
- **Writes.** The browser has no write grant on the menu, hours or profile tables. Each change
  is one database function that checks the role, the feature and the tenant. See
  [ADR 0015](docs/adr/0015-settings-and-menu-writes-through-definers.md).

### The menu on the public page (part 006e)

The screen is `/r/<restaurant>/manage/menu/public` (also on the subdomain). Owners and managers
use it on every plan. It sets the one section that the public page shows.

- **Picks.** The section has a switch (shown or hidden), a title of up to 30 characters (a blank
  title shows "From the menu") and at most four of the restaurant's own dishes, in a set order.
  The list searches by name or category and ignores accents, so "rata" finds "rață". Up and down
  buttons order the dishes, and "Remove" takes one out. A counter reads "N of 4". An unavailable
  dish can still be picked. It shows "unavailable today".
- **Draft.** Changes stay on the screen until "Publish". The status reads "unpublished changes"
  until then. "Discard" goes back to the last published state. Leaving the page with unpublished
  changes asks first. The confirmation covers in-app links and closing the tab. The browser's Back
  button does not ask.
- **Publish.** One database function saves the whole section and refreshes the public menu. It
  checks the role, the plan feature and the manage session (ADR 0016).
  It refuses a fifth dish, a title over 30 characters and a dish of another restaurant.
- **Public page.** Guests see the published dishes in order. A dish that is unavailable or
  archived is skipped, and it returns by itself when it is available again, with no new publish.
  With no dish left to show, the section is not shown. The "See the menu" button stays.
- **Demo.** The demo restaurant starts with the section "Our recommendations" and four dishes.
  The nightly reset restores it.

### Tables (part 006c)

The tables editor is `/r/<restaurant>/manage/tables` (also on the subdomain). Owners and managers
use it on the plans with `tables_admin` (Service and Full). Other plans get the "Not in your plan"
page.

- **Areas.** Create, rename, reorder and delete. An area grid is 4 to 200 cells wide and 4 to 200
  cells high. The plan limits the number of areas (see [Plans](#plans)). A new area past the limit
  is refused with "Your plan allows N areas". An area with tables or map elements cannot be deleted:
  move or remove them first.
- **Tables.** A label of 1 to 40 characters, unique among the active tables. Seats from 1 to 99. A
  shape (square, rectangle or stool), a width and a height in grid cells, and a position.
- **Map elements.** A bar, a wall or an entrance, each with an optional label.
- **Editing.** Tap an item to select it, then edit it in the side panel. Drag to move it. The
  position snaps to the grid. Touch and mouse both drag. With a keyboard, the arrow keys move the
  selected item one cell, and Shift with an arrow moves it five cells. Items may not overlap or
  leave the grid. The editor is built for a 10-inch tablet and also works on a phone.
- **Saves.** A drag saves only that one item. The save sends the item's `updated_at` as its version.
  If someone else changed the item first, the save is refused and the editor asks you to reload.
- **Caps.** At most 20 areas and 100 active tables for each restaurant, and 100 map elements in each
  area. The plan's area limit applies too. The database refuses an item past a cap.
- **Delete or archive.** A table with no history is deleted. A table with history (an order, a
  booking or a queue entry) is archived. Archived tables leave the POS map, the table pickers, the
  booking availability, the queue's estimate and every list. They stay readable for history and
  stats, and their label is free for a new table. An archived table cannot be restored in this
  phase.
- **In use.** A table cannot be deleted, moved to another area, or have its seats lowered below a
  booking that has not ended, while it is in use. A table is in use when it has an open order, a
  booking that has not ended (until its end time), a called queue guest, or a queue guest seated on
  it in the current open period, with or without an order. The message names only the kind of
  holder. It shows no booking time and no party size. The dialog says "This table is in use." and
  the table's label is in its title.
- **Live.** Each save refreshes the open POS table maps and the reservations screen on other
  devices, without a reload. They listen on the private topic `tenant:<id>:tables`, which sends
  ids and kinds only.
- **Writes.** Every area, table and map element write is a database function. It checks the
  owner or manager role, the `tables_admin` feature and the manage session
  ([ADR 0016](docs/adr/0016-manage-session-in-the-database.md)). The browser has no write grant on
  these tables, so the floor has no direct-write path left.

### Stats (part 006d)

The dashboard is the first page of `/manage` (`/r/<restaurant>/manage`). Only an owner or a
manager sees it. It has three tabs.

- **Today (Service and Full).** The day's figures, one block per currency:
  - revenue (payments, without tips), tips, closed bills, covers, average bill and average per
    cover;
  - revenue by hour, in service-day order. The hour in progress has a dashed bar and the text
    "In progress";
  - the top 5 items by quantity sold;
  - tables occupied now, for example "9 of 18", as a card of its own.
    "Up to HH:MM" shows when the figures were computed. "Refresh" reloads them, and the page also
    reloads when the tab gets focus (at most every 15 seconds).
- **Week and Month (Full only).** The last 7 and the last 30 service days, ending on the chosen
  day, with the totals and a figure for each day. On Service, the tabs show "(Full plan)" and
  the numbers are not loaded.
- **Currencies never add up.** A period with more than one currency shows one block per
  currency, and no total across them.
- **Service day.** A closed bill belongs to the opening-hours row its closing time falls in. A
  bill closed at 01:30 after a Friday row from 18:00 to 02:00 counts on Friday. A time outside
  every row counts on its calendar day.
- **Known limit.** Past days use the current opening hours. An edit to the hours changes the
  figures of past days. See [ADR 0017](docs/adr/0017-archive-and-stats-known-limit.md).
- **Access.** The figures come from two database functions, `stats_day` and `stats_range`. They
  check the role, the feature and the manage session (ADR 0016). They return totals only: no
  staff or guest names and no order or payment ids.
- **Demo.** The demo restaurant has five closed, paid bills today, so the dashboard is not
  empty after the nightly reset. Its open orders keep the numbers 1 to 4.

### Activity log (part 006f)

The log is at `/r/<restaurant>/manage/activity` (also on the subdomain). Only an owner or a
manager sees it, behind the `/manage` unlock. It needs the feature `pos`, so Service and Full have
it. On the Menu plan the page says "Not in your plan". A downgrade hides the page and keeps every row.

- **Where to open it.** The Admin navigation shows the entry only on a plan with `pos`. A row in the
  log opens its order's timeline, at `/manage/activity/orders/<orderId>`. So does the History link
  on the bill (`/pos/tables/<tableId>/bill`), which shows for owners and managers only.
- **What is logged.** Orders (opened, guest count, bill requested, split, closed, cancelled), lines
  (added, changed, removed, sent, ready, served, voided), kitchen tickets (bumped and recalled),
  payments (taken and voided, with the tip, the method and the paid items), tables, areas and map
  elements (created, renamed, moved, resized, archived, deleted). Database triggers write each
  entry in the same transaction as the change. If an entry cannot be written, the change is rolled
  back. The log table is append-only and no client role can read or write it directly. Reads go
  through two database functions that check the role, the plan and the `/manage` session.
  Void reasons are kept (up to 200 characters). Guest names, phones, emails, line notes and menu
  edits are not logged. Deleted orders and payments are not logged either, because nothing deletes them.
- **Bookings and queue.** On the Full plan, reservation and queue events appear in the same feed.
  Only these details reach the screen: the table, the party size, the times, the direction, the
  reason and the order. No guest name, phone, email, note or push subscription. On Service these rows
  are left out.
- **Who.** A row shows the name and role the person had when the row was written, so a later change
  does not rewrite history. "(former staff)" is added after the name of someone who is no longer
  active. "Former staff" shows when no name survives. "Platform admin" marks a platform admin acting on
  the restaurant. "System" marks a job with no signed-in user. "Guest" marks a guest's reservation or
  queue row.
- **Filters.** Table (an archived table shows "(archived)"), order number, staff member, action group
  and a date range in the restaurant's timezone. The groups are Orders, Lines, Kitchen, Payments,
  Tables, Bookings and Queue, and all are on by default. The range starts at the last 7 days. A filter
  the server refuses resets the page to the defaults and says "Those filters aren't valid." "Load 50
  more" is a link to the next page, 50 rows at a time, and it does not append to the list.
- **Window.** The log shows the last 12 months only. `private.prune_tenant_activity()` deletes older
  rows. The nightly workflow calls it. Until the workflow has its database secret nothing is deleted, but the
  screen never shows rows older than 12 months.
- **Demo.** The demo restaurant's log covers today's sample floor: orders opened, lines sent and
  ready, a void, payments with tips and a table move. The nightly reset rebuilds it.
- **Measured overhead.** On the local stack the triggers add 0.79 ms (median, p95 0.90 ms) to sending
  a 20-line order, and about 0.2 ms to each single line added. See
  [ADR 0018](docs/adr/0018-activity-log-by-statement-triggers.md).
- **Unknown orders.** A timeline for an order that is not in the restaurant, or a malformed id, gets a
  real 404 from the proxy, before the page starts to stream.

## Email, legal pages and guest-data erasure (phase 11)

Spec 007, part c. The decisions are in [ADR 0022](docs/adr/0022-scheduled-jobs-erasure-and-email.md).

### Email

Booking messages (confirmed, requested, declined, changed, cancelled) go out by email only when a
provider is configured. They use `fetch` against the provider's HTTP API, so there is no email
package.

| Variable         | Purpose                                                                                                                                                      |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `RESEND_API_KEY` | A [Resend](https://resend.com) API key. Server only                                                                                                          |
| `EMAIL_FROM`     | The sender, `Name <address>` or an address, on a domain verified in Resend. Both variables must be set, or nothing is sent                                   |
| `MAILPIT_URL`    | Local and CI only: send through Mailpit's HTTP API instead (Supabase's local Mailpit is `http://127.0.0.1:54324`). An http(s) URL on localhost, else ignored |

- **Nothing is configured:** the message is logged (template and booking id, never the address or
  the text) and the row is `held`. Staff see "Message not sent. Call the guest" and the message
  under **Messages**, as before. This is the state of every checkout until phase 15.
- **The demo restaurant never sends,** whatever is set. Its rows are `held` before an adapter is
  chosen.
- **Rows that were `held` before a provider existed are never sent later.** Only `queued` rows
  are claimed.
- **A failure** leaves the row `failed` with a short code in `last_error` (`email_unauthorized`,
  `email_rejected`, `email_rate_limited`, `email_unavailable`), never the provider's text. There
  is no automatic retry. Staff call the guest.
- **Every booking message ends with** "Your contact details are erased automatically within 24
  hours after your visit." and a link to `/privacy`.
- **Resend's EU region** is chosen when the sending domain is added in the Resend dashboard. The
  API host is the same for every region.
- Sign-in, invite and recovery emails are not these: they go through Supabase Auth's own SMTP
  (spec 010). Pointing the hosted project's SMTP at the same provider is part of phase 15 (#117).

### Legal pages

`/privacy` and `/terms` are static pages on the platform host. They cover who is responsible, what
is collected and why, who processes it, how long it is kept, earlier deletion, the guest's rights
(with the Romanian authority, ANSPDCP), and the cookies (only strictly necessary ones, so there is
no cookie banner). Their text is in `apps/web/lib/copy/legal.ts`.

A restaurant's public pages link to them in the footer, and the booking and queue forms say "We
use your details only for this visit and erase them within 24 hours after it" with both links
under the submit button. The links are absolute (`NEXT_PUBLIC_SITE_URL`), because a restaurant's
subdomain does not serve those paths.

The pages name the operator from three optional variables. They are read when the page is built,
so set them before `next build`:

| Variable              | Purpose                                                                       |
| --------------------- | ----------------------------------------------------------------------------- |
| `LEGAL_OPERATOR_NAME` | Who runs the platform. Unset: "the platform operator"                         |
| `LEGAL_CONTACT_EMAIL` | The privacy contact. Unset: the contact line is left out                      |
| `LEGAL_PROCESSORS`    | `hosting=...;database=...;email=...`. A missing part is described by its role |

The wording is a draft for the owner to approve, and a legal review stays an item in #117 before
the first real restaurant.

### Guest-data erasure

A booking or a queue place is erased 23 to 24 hours after it ends (after the visit, or after the
cancel, decline or no-show). The row stays, anonymous: the name becomes initials ("Ana Pop"
becomes "A. P."), the phone, email and note are cleared, the message addresses go with them, and
free-text reasons in the events are replaced. The hourly job does it.

- **The guest's link after erasure** says "This booking has ended." (or "This place in the queue
  has ended."), with the restaurant's name and phone. There is no calendar file (the `.ics` is a 404) and no cancel.
- **Erase now.** On `/pos/reservations`, an owner or a manager sees **Erase guest details** on a
  booking that has ended or is cancelled, declined or a no-show. It asks "Erase this guest's name,
  phone and email now? This can't be undone." and writes an `erased` event, shown in
  `/manage/activity` as "Guest details erased". Waiters and hosts do not see the button, and the
  database refuses them. This is how a guest's "erase earlier" request is handled (the privacy page
  tells them to ask the restaurant).
- **Messages.** A message of an erased booking shows "Address erased" instead of the call link.
- The demo between resets and deactivated restaurants are erased too.

### The maintenance workflow

`.github/workflows/maintenance.yml` runs the database jobs on a schedule. Each job is one
`psql "$SUPABASE_DB_URL"` call in `scripts/maintenance.sh`, run as the database owner.

| Schedule              | Jobs, in order                                                                                    |
| --------------------- | ------------------------------------------------------------------------------------------------- |
| Hourly, at minute 7   | `private.erase_guest_data()`                                                                      |
| Nightly, at 01:17 UTC | `snapshot_tenant_usage()`, `prune_tenant_activity()`, `prune_expired_data()`, then the demo reset |

Run it from **Actions > Maintenance > Run workflow**, with `hourly`, `nightly` or one job. By hand
from a checkout:

```sh
SUPABASE_DB_URL=... scripts/maintenance.sh hourly      # or nightly, or one job's name
psql "$SUPABASE_DB_URL" -c "select private.erase_guest_data();"
psql "$SUPABASE_DB_URL" -c "select private.prune_expired_data();"
psql "$SUPABASE_DB_URL" -c "select job, started_at, counts from private.maintenance_runs order by id desc limit 10;"
```

Locally, the connection string is `postgresql://postgres:postgres@127.0.0.1:54322/postgres`.

- **`SUPABASE_DB_URL` is a repository (or environment) secret, and it must be the Supavisor
  session-mode pooler URL**: the user is `postgres.<project-ref>` and the port is 5432. Not the
  transaction pooler (port 6543), and not the direct database host: it is IPv6-only, and GitHub-hosted
  runners have no IPv6. Copy it from the project's **Connect** dialog in the Supabase dashboard.
- **Until the secret is set** (phase 15), every run prints "SUPABASE_DB_URL is not set: skipped" and
  succeeds, so the schedule never goes red. Nothing is erased in the meantime.
- **A failing job does not stop the next one;** the run fails at the end. The log shows job names
  and counts, never the connection string.
- Each hourly and nightly job runs once at a time (`maintenance-hourly` and
  `maintenance-nightly`, one queue per schedule).
- **GitHub's schedule is best effort.** A scheduled run can start late or be skipped under load.
  The next run takes everything that is due, so a late run delays erasure by that much, and the
  24-hour promise degrades with it. GitHub also disables the schedules of a public repository
  after 60 days without repository activity: make a commit, or enable the workflow again.
- The hourly run keeps a free Supabase project from pausing for inactivity.
- The `db` job of CI runs the same script once against the local stack and checks that the two
  jobs that log their runs wrote a row.

## PWA and offline orders (phase 11)

The POS installs as an app and keeps taking orders when the Wi-Fi drops (spec 007, part 007d). The
design is in [ADR 0023](docs/adr/0023-offline-order-queue-and-service-worker.md).

### Install the POS

- **Chrome, Edge, Android.** When the browser offers it, the POS and `/manage` headers show
  "Install app".
- **iPad Safari.** The header shows "Add to Home Screen", with the Share hint.
- **iPhone, for guests.** Web Push on iPhone works only for an app on the Home Screen. When the
  server has push keys, the queue live page tells the guest to tap Share, then Add to Home Screen,
  and open the page from there. Opened from the Home Screen, "Notify me" appears as usual.
- The manifest is `/r/<restaurant>/manifest.webmanifest` (`/manifest.webmanifest` on the
  restaurant's subdomain). It starts at the POS. Its colours come from `docs/design/tokens.json`.
  A guest has a manifest of their own per queue place, never cached, and it ends with the place.

### What offline does

A waiter whose tablet loses the connection, on a table map or an order screen already open, can:

- open an order on a free table, add items, change a quantity or note, remove a draft item and
  send the order.

The header says "Offline: N changes not sent". Queued items show "Not sent", a queued send shows
"Not sent to the kitchen yet" and a table opened offline shows "Opening…". The changes are kept in
the browser (IndexedDB), per user and restaurant, at most 200 for at most 12 hours. When the
connection is back they are sent in order, once each. A change the server refuses, such as an item
a manager turned off, or a table another device opened meanwhile, waits under "Needs attention"
with Retry and Discard (and "Add to that order" for a table opened elsewhere). Nothing is dropped
silently.

### What offline does not do

- Bill, payments, split, close, cancel, void, moving tables, guest count, the kitchen display's
  status changes, reservations and the queue need a connection ("Needs a connection").
- A device that is offline when the app starts shows `/offline.html`. Load the table first.
- Guest pages and `/manage` never queue anything.
- Another user on the same tablet never sends your changes. Signing out asks first and deletes
  them.

### The service worker

`public/sw.js` sits at `/`, so it sees every request of the origin. Its fetch handler acts only on
`/_next/static/*`, the icons and `/offline.html` (cache-first), and on a restaurant's `/pos` and
`/manage` pages and the queue live page (network, then `/offline.html` when the device is offline).
Everything else passes through untouched. It stores no HTML, no data and nothing with
`Cache-Control: no-store`, so a page cannot outlive a sign-out. It registers in production builds
only. The Vitest tests for the policy include a public path.

## Guest requests (phase 12)

Phase 12 is done (spec 008, parts 008a to 008d). Each table has its own QR code. A guest at the
table can call the waiter, ask for the bill or ask for a few small things. Staff see every
request in one inbox, **To resolve**, at `/r/<restaurant>/pos/requests`. The feature
`guest_requests` belongs to the Full plan.

- **Table codes.** Every dining table has one code: a random token of 128 bits, written as 22
  characters. The code is made with the table and deleted with it. Owners and managers see the
  codes in `/manage/qr`, under the menu code. They download each one as SVG or PNG, or open a
  print view with one A6 card per table. **Replace code** stops the old code at once. Waiters,
  hosts and kitchen staff never see the codes.
- **The guest page (`/r/<restaurant>/t/<token>`).** No login is needed. The page shows the
  restaurant and the table label, with four parts:
  - **Call the waiter.**
  - **Ask for the bill**, by card or by cash, for one bill or for separate ones. The request
    also marks the table's open order as Bill on the table map. A table with no open order
    cannot ask for the bill.
  - **We also need:** water, cutlery, napkins or a high chair. There is no free text.
  - **See the menu**, a link to the public menu.

  The page never shows a staff name. It says "A waiter is coming" once a waiter takes the
  request. It polls the request status every 10 seconds while the tab is visible.

- **Cancel.** The guest can cancel from the phone that sent the request, until a waiter takes
  it. The proof is a secret in an httpOnly cookie that lasts 2 hours. Another phone at the same
  table sees the request but cannot cancel it.
- **One open request per table and kind.** A second call returns the open one. A second bill
  request changes the payment choice while the first is still open. Extras are added to the
  open extras request.
- **Closed hours.** Outside the opening hours a request is refused with "We're closed now". A
  table that has an open order can still call and ask for things. The demo is always open.
- **The inbox.** Owners, managers and waiters see the open requests and the orders that are
  ready at the pass, oldest first. A row can be taken (**I'll take it**), handed to a colleague,
  marked **Done**, or opened at its bill (**Open the bill**). A ready order is marked
  **Served**. **Only my tables** shows the requests handed to you and the open orders you
  opened. **Recently resolved** lists the last 10 items of the day. The inbox updates live
  through the private topic `tenant:<id>:requests`. A new request plays no sound.
- **Expiry.** An open request expires after 30 minutes. A taken request closes as done 60
  minutes after it was taken. Nothing is scheduled: the expiry is worked out when the data is
  read, and the next write or the nightly prune saves it. See
  [ADR 0024](docs/adr/0024-guest-request-expiry-and-realtime-channel-store.md).
- **Order end.** When the table's order is closed or cancelled, its open requests close as done.
- **Plan downgrade.** The codes stay on the tables. The guest page still opens with its menu
  link and says "Ask a member of staff". Open requests stay in the database, but they are not
  shown and cannot change until the plan is upgraded again.
- **Demo.** The demo login page has a link, "Try it as a guest at table <label>", that opens the
  guest page of the table with the seated sample order. The nightly reset issues that table a
  new code.
- **Rate limits.** A guest's requests are limited per IP address and restaurant: 30 an hour.
  Per IP address, creates are limited to 60 an hour and cancels to 30 an hour. The restaurant
  takes at most 300 new requests an hour. Over a limit the guest sees "Too many requests from
  this network. Please ask a member of staff." The limits use the same counter as the other
  public forms ([ADR 0021](docs/adr/0021-rate-limiting.md)).
- **Data.** A request keeps the table, the times and what was asked. It holds no name, phone,
  email or free text. A request that is closed is pruned 30 days later.

### Run the guest-request tests locally

- The database tests are in `supabase/tests/032_guest_requests.test.sql`. `pnpm db:test` runs them
  with the others. Run `supabase start` and `pnpm db:reset` first.
- The Playwright tests are `e2e/guest-requests.spec.ts` (the guest page),
  `e2e/manage-table-codes.spec.ts` (the codes and the print view), `e2e/requests.staff.spec.ts`
  (the inbox) and `e2e/guest-requests.journey.spec.ts` (the end-to-end flow). Run
  `pnpm test:e2e`. The inbox spec also runs in the `queue` projects, because its file name
  matches their pattern: `pnpm test:e2e --project=queue`.

## Architecture

```mermaid
flowchart LR
  browser["Browser<br/>bistro.example.com/pos<br/>or example.com/r/bistro/pos"]
  subgraph next ["Next.js 16 (App Router)"]
    proxy["proxy.ts<br/>1. refresh session<br/>2. resolve tenant, rewrite to /r/[tenant]<br/>3. gate: 404, 307 or 403"]
    rsc["Server Components<br/>public pages, cached loaders"]
    actions["Server Actions and Route Handlers<br/>Zod input, requireMember"]
  end
  subgraph supa ["Supabase"]
    auth["Auth<br/>email and password"]
    db[("Postgres<br/>tenant_id on every table, RLS<br/>POS writes through functions only")]
    rt["Realtime<br/>private topics tenant:id:orders, tenant:id:tables, tenant:id:requests and tenant:id:plan"]
  end
  browser --> proxy
  proxy --> rsc
  proxy -. "tenant and membership lookup" .-> db
  proxy --> auth
  rsc --> db
  actions --> db
  actions --> auth
  db -. "trigger sends ids and statuses" .-> rt
  rt -. "reload signal" .-> browser
  push["Push service<br/>Web Push, VAPID keys"]
  browser -. "queue polling with the anon key" .-> db
  actions -. "after(): deliver a queue call" .-> push
  push -. "notification to the guest's browser" .-> browser
```

- A subdomain (`bistro.example.com`) and a path (`localhost:3000/r/bistro`) both reach
  `/r/[tenant]`. The proxy decides the HTTP status before any page streams
  ([ADR 0002](docs/adr/0002-tenant-resolution.md), [ADR 0004](docs/adr/0004-cache-components.md)).
- The database enforces tenant isolation with RLS, even when app code does not
  ([ADR 0003](docs/adr/0003-rls-multi-tenancy.md)).
- A plan feature is checked in three places: the proxy, the server and the database
  ([ADR 0009](docs/adr/0009-plans-and-feature-guards.md)).
- The POS writes go through database functions only. Realtime sends a reload signal on
  a private channel, and clients reload their snapshot
  ([ADR 0006](docs/adr/0006-pos-data-model-and-writes.md)).
- The table map is drawn from data: table shapes and sizes, and map elements. The
  geometry is pure code with tests. Stools are tables, so they take orders
  ([ADR 0007](docs/adr/0007-pos-table-shapes-and-map-elements.md)).
- The queue's guest pages and entrance screen poll the database from the browser, through
  the public functions, not through a route. This keeps the number of server invocations flat
  (spec 005, AC 5a). Queue push goes through the same outbox and `deliver` as reservation
  messages ([ADR 0012](docs/adr/0012-notification-outbox-and-deliver.md), "Queue push").
- Menu, hours, profile, public-page section, area, table and map element writes go only through database functions. The table write grants
  are revoked, so the database checks the role, the feature and the tenant on every write
  ([ADR 0015](docs/adr/0015-settings-and-menu-writes-through-definers.md)).
- The dashboard's stats are computed on each request by two read definers. No snapshot table
  exists yet ([ADR 0017](docs/adr/0017-archive-and-stats-known-limit.md)).
- Every change to an order, a payment, a table, an area or a map element is logged by a database
  trigger, in the same transaction. The log is append-only and is read only through two definers
  ([ADR 0018](docs/adr/0018-activity-log-by-statement-triggers.md)).

## Tech stack

- **Next.js 16**: App Router, TypeScript strict, React Server Components, Server
  Actions, Route Handlers, `cacheComponents`
- **Supabase**: Postgres with Row-Level Security, Auth, and Realtime (private Broadcast
  for the POS)
- **Zod**: every input that crosses a boundary (forms, actions, route handlers)
- **Tailwind CSS v4** for styling
- **Vitest** for unit tests, **Playwright** for end-to-end tests, **pgTAP** through
  `supabase test db` for the RLS tests
- **pnpm workspaces** and **Turborepo**
- **qrcode**: the menu QR code, made on the server with no third-party call
- **web-push**: VAPID signing and payload encryption for the queue's optional Web Push
  (server only)
- **Vercel** (Hobby) and **Supabase** (Free) for deploy (phase 10)

## How this was built with AI agents

The project is built by a team of Claude agents under one human product owner. The
hierarchy is set in [CLAUDE.md](CLAUDE.md):

```
Product owner (human)        specs, approvals, merges
└── tech-lead                plans, issues, delegation, integration, PRs
    ├── db-architect         schema, migrations, RLS, seed, shared types
    ├── backend              Server Actions, domain logic, Realtime
    ├── frontend             pages, components, PWA
    └── qa                   end-to-end tests, tenant isolation checks
        └── (any of the above can call)
            code-reviewer · security-reviewer · test-writer · docs-writer
```

The flow for each phase is spec, then plan, then issues, then delegation, then
verification, then a pull request:

1. The product owner writes a spec in `docs/specs/`.
2. The tech lead writes a plan in `docs/plans/` and waits for approval.
3. The tech lead opens one GitHub issue per task and delegates each task to an agent
   in its own git worktree.
4. The tech lead checks every hand-back: the diff, the scope, the tests and a review.
5. Agents open pull requests. The tech lead merges once CI is green and the required
   reviews have passed. The product owner may also merge.

The `/new-feature` skill (`.claude/skills/new-feature/SKILL.md`) runs this flow for
one spec. Agents never push to `main`.

Guardrail hooks in `.claude/settings.json` run without asking:

- After each edit to a `.ts` or `.tsx` file, ESLint and Prettier run on that file.
- Before each shell command, a guard blocks pushes to `main`, force pushes,
  `supabase db push`, recursive `rm` outside the repo, and `gh pr merge`.

The POS was written by hand as a learning exercise. The product owner wrote everything
under `apps/web/app/r/[tenant]/pos/`, with an agent as a pair. On 2026-12-18 the POS was
handed back to the agents, and [CLAUDE.md](CLAUDE.md) lists no human-owned code today.

## Local setup

Prerequisites:

- Node.js 22 or newer (see `.nvmrc`)
- pnpm. Run `corepack enable` once; the pnpm version is pinned in `package.json`
- Docker, running
- Supabase CLI (the `supabase` command)

Steps:

```bash
pnpm install
supabase start                  # local Postgres, Auth and Studio in Docker; the first run downloads images
pnpm db:reset                   # applies migrations and loads the demo seed
supabase status -o env          # copy the ANON_KEY value from the output
```

Create `apps/web/.env.local` (git-ignored):

```bash
NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321
NEXT_PUBLIC_SUPABASE_ANON_KEY=<ANON_KEY from supabase status>
ROOT_DOMAIN=localhost:3000
```

Then start the app:

```bash
pnpm dev
```

Open:

- `http://localhost:3000`: the platform page
- `http://localhost:3000/r/bistro`: the Bistro Central public page
- `http://bistro.localhost:3000`: the same restaurant through its subdomain.
  Chromium resolves `*.localhost` to 127.0.0.1, so no `/etc/hosts` change is needed.
- `http://localhost:3000/r/bistro/menu`: the QR menu. The subdomain form is
  `http://bistro.localhost:3000/menu`
- `http://localhost:3000/r/bistro/login`: the staff login with the demo buttons. After
  signing in as the manager, `http://localhost:3000/r/bistro/manage/qr` shows the QR code
- `http://localhost:3000/r/bistro/pos`: the POS table map. Sign in first as
  `waiter@bistro.demo` (see the POS demo accounts)
- `http://localhost:3000/r/bistro/queue`: the queue's join page. `http://localhost:3000/r/bistro/queue/screen`
  is the entrance screen. `http://localhost:3000/r/bistro/pos/queue` is the staff list: sign in
  first as `host@bistro.demo`
- `http://localhost:3000/admin`: the platform admin sign-in. Use `admin@platform.test`
  (see [Platform admin](#platform-admin))

If port 3000 is busy, run `pnpm --filter web exec next dev --port 3111` and set
`ROOT_DOMAIN=localhost:3111` in `apps/web/.env.local`.

`pnpm build` runs in production mode, so it needs `NEXT_PUBLIC_SITE_URL` in the shell.
Export it first, for example `export NEXT_PUBLIC_SITE_URL=http://localhost:3000`. Dev
mode does not need it. See the environment variables below.

### Scripts

All scripts are in the root `package.json`.

| Command             | What it does                                                          |
| ------------------- | --------------------------------------------------------------------- |
| `pnpm install`      | Installs all workspace dependencies                                   |
| `pnpm dev`          | Runs every app in dev mode (through Turborepo)                        |
| `pnpm build`        | Builds every package and app                                          |
| `pnpm lint`         | Runs ESLint in every package                                          |
| `pnpm typecheck`    | Runs TypeScript in every package                                      |
| `pnpm test`         | Runs the Vitest unit tests                                            |
| `pnpm test:hooks`   | Runs the tests for the `.claude/hooks` guard scripts                  |
| `pnpm test:e2e`     | Runs the Playwright end-to-end tests                                  |
| `pnpm format`       | Formats the repository with Prettier                                  |
| `pnpm format:check` | Checks formatting without changing files                              |
| `pnpm db:reset`     | Resets the local database: runs migrations, then the seed             |
| `pnpm db:test`      | Runs the pgTAP tests for the RLS policies                             |
| `pnpm db:types`     | Regenerates `packages/shared/src/db.types.ts` from the local database |

### Tests

- `pnpm test`: unit tests for domain logic, routing, auth helpers, map geometry, the seed
  layout and Zod schemas.
- `pnpm test:hooks`: tests for the guardrail hook scripts.
- `pnpm db:test`: database tests. They prove that one tenant cannot read or write
  another tenant's rows, and that table shapes and map elements are checked. Needs
  `supabase start` and `pnpm db:reset`.
- `pnpm test:e2e`: Playwright tests in Chromium, for the desktop and 10-inch tablet
  viewports. The platform admin and invite tests run in their own `admin` project, desktop
  only, and need the service role key too (see "Run the POS tests locally"). The reservation
  tests run in their own `reservations` and `reservations-tablet` projects, one worker each
  (see "Run the reservation tests locally"). The queue tests run in the `queue` and
  `queue-tablet` projects (see "Run the queue tests locally"). The config starts its own dev server. Needs `supabase start` and
  `pnpm db:reset`. The first run may need `pnpm exec playwright install chromium`.
  If port 3000 is busy, run `E2E_PORT=3111 pnpm test:e2e`. The POS tests need the service
  role key (see "Run the POS tests locally"). The account tests also read Mailpit
  (`http://127.0.0.1:54324`), so Mailpit must run: do not exclude it from `supabase start`.

## Environment variables

Copy `.env.example` to `apps/web/.env.local` for local work. Variables that start with
`NEXT_PUBLIC_` are written into the browser bundle. Every other variable is read on the
server only.

| Variable                        | Public          | Required           | Purpose                                                                                                                                                                          |
| ------------------------------- | --------------- | ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `NEXT_PUBLIC_SUPABASE_URL`      | yes             | yes                | Supabase API URL. Local: `http://127.0.0.1:54321`                                                                                                                                |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | yes             | yes                | Supabase anon key. Safe in the browser, because RLS limits what it can read                                                                                                      |
| `SUPABASE_SERVICE_ROLE_KEY`     | no, server only | no                 | Bypasses RLS. The app does not read it in any request path. Only the demo reset job (`lib/demo/reset.ts`) uses it. Never add a `NEXT_PUBLIC_` prefix                             |
| `ROOT_DOMAIN`                   | no              | for subdomains     | Root domain for tenant subdomains, for example `localhost:3000` or `example.com`. When it is unset in production, subdomains are off and the `/r/<slug>` form still works        |
| `NEXT_PUBLIC_SITE_URL`          | yes             | yes, in production | Public origin for canonical URLs, sitemap, robots.txt, JSON-LD and QR codes. Origin only, for example `https://example.com`. Unset in dev: `http://localhost:3000`               |
| `REAUTH_TOKEN_SECRET`           | no, server only | yes, in production | Signs the re-auth tokens of `/admin` and `/manage` alike. At least 32 bytes, e.g. `openssl rand -base64 48`. Dev uses a fixed value if unset                                     |
| `RATE_LIMIT_SECRET`             | no, server only | yes                | Keys the rate limiter: IPs, emails and user ids are stored only as an HMAC under it (ADR 0021). At least 32 bytes. Without it the rate-limited forms refuse with a generic error |
| `E2E_PORT`                      | no              | no, tests only     | Port for Playwright and its dev server. Default `3000`                                                                                                                           |

`MANAGE_IDLE_MS_FOR_TESTS` is a test-only setting. It replaces the 10-minute idle timeout of
`/manage`, in milliseconds, so the end-to-end tests can check the timeout in seconds. The app reads
it only when `CI` or `NODE_ENV=test` is set, never on Vercel production. It can only shorten the
timeout, never lengthen it. Leave it unset everywhere else.

`SUPABASE_SERVICE_ROLE_KEY` is also read by the POS end-to-end cleanup. That is test code,
not a request path. Use the local key only (see "Run the POS tests locally").

`NEXT_PUBLIC_SITE_URL` must also be set in the Vercel project. A value that is not an
origin (for example one with a path or a trailing slash) makes the pages, the sitemap and
the QR code fail in every environment. CI sets it to `http://localhost:3000` for its build and tests.

### Optional: Web Push

Web Push for the queue (spec 005) needs three server-only variables. They are optional. Push is
off unless all three are set, and nothing else depends on them. CI sets none of them.

| Variable            | Purpose                                                                                                                     |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `VAPID_PUBLIC_KEY`  | The public key of the VAPID pair. The browser gets it as a prop from a Server Component, not from a `NEXT_PUBLIC_` variable |
| `VAPID_PRIVATE_KEY` | The private key of the pair. Only `deliver` uses it, and it never reaches the browser                                       |
| `VAPID_SUBJECT`     | A contact for the push services: a `mailto:` address or an `https` URL                                                      |

Make one key pair per deployment:

```bash
pnpm --filter web exec web-push generate-vapid-keys
```

Copy the two keys and a `VAPID_SUBJECT` into `apps/web/.env.local`, or into the Vercel project
for a hosted site. The subject can be `mailto:you@example.com` (use your own address). Keep the
pair once it is set: a new pair breaks every subscription made with the old one.

Without all three, "Notify me" is hidden on the join page and nothing is sent. A queue call still
shows on the live page.

## Production architecture (not built)

These items are out of scope. Nothing for them is built, and no keys or accounts exist.
Each one is **not part of this repository**.

- **Fiscal receipts, fiscal devices and Verifactu.** A separate bridge service would
  send closed bills to a fiscal device or service and store the reply on the bill.
  The POS would write a bill event and never talk to the device directly.
- **Receipt and kitchen printers.** A print bridge on the restaurant network would
  read new tickets (through Realtime or polling) and print them. A printer outage
  would not block the POS.
- **SMS and WhatsApp through Twilio.** Route Handlers or a worker would send
  messages. Delivery status would come back through a signed webhook.
- **Payments through Stripe.** A Server Action would start a Checkout session. A
  signed webhook, verified in a Route Handler, would mark the bill paid. The handler
  would be idempotent.

### Production notes

- **Supabase Realtime.** On a hosted project, turn off "Allow public access" in the
  Realtime settings. The POS channels are private and need a signed-in member. The
  setting stays off, so no anonymous client can join a channel. This belongs in the
  phase 10 deploy checklist.
- **Realtime payloads.** The POS sends ids, statuses, order numbers and timestamps. It
  never sends notes, names or amounts. Clients reload the snapshot on each signal
  ([ADR 0006](docs/adr/0006-pos-data-model-and-writes.md)).
- **Cache refresh.** Server Actions use `updateTag`. Route Handlers use
  `revalidateTag(tag, { expire: 0 })`. The one-argument form is deprecated
  ([ADR 0005](docs/adr/0005-public-page-caching-and-seo.md)).

### Launch notes for the queue (#117)

Two items for the hosted launch, tracked in issue #117:

- **Set the VAPID keys on the hosted site.** Add `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` and
  `VAPID_SUBJECT` to the Vercel project, as set out in
  [Optional: Web Push](#optional-web-push). Without them, "Notify me" stays hidden on the hosted
  join page.
- **Measure the polling load on the hosted plan.** The live page polls every 10 seconds and the
  entrance screen every 5 seconds, and both call the database with the anon key. Measure the
  database calls and the Supabase and Vercel usage during a busy evening on the Free and Hobby
  plans. Add the numbers to #117.

## License

All rights reserved. There is no license yet.
