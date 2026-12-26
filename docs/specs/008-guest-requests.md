# Spec 008: Guest requests from the table (call the waiter, ask for the bill) and the "To resolve" inbox

Author: product owner (roadmap phase 12, feature `guest_requests` on the Full plan, spec 013),
drafted by the tech lead · Status: approved 2026-12-26 with the review edits applied · Builds on specs 002 (menu QR code),
003 (POS, amendments 1–6), 005 (guest token pattern), 007 (rate limits, guest writes through
`guestRpc`, guest-data erasure) and 013 (plans)

## Problem

A guest at a table who wants the waiter has to catch someone's eye. Asking for the bill is
the slowest step of the evening: the waiter has to notice, walk over, ask how the table pays,
walk back and come again with the card terminal. Waiters lose track of who asked first, and
two waiters sometimes answer the same table while another waits.

Today there is one menu QR code per restaurant (spec 002). It cannot say which table the
guest sits at, so it cannot carry a request.

This phase gives every table its own QR code. A guest scans it and can call the waiter,
ask for the bill (card or cash, one bill or separate), or ask for something small: water,
cutlery, napkins, a high chair. The waiters get one inbox, **To resolve**, with the guest
requests and the orders that are ready at the pass, oldest first. A waiter takes a request
or hands it to a colleague. The guest sees on their phone that someone is coming.

## Delivery

| Part | Content | Agent |
| --- | --- | --- |
| 008a | Database: table codes, guest requests, functions, Realtime topic, pruning, demo seed, pgTAP 032 | db-architect |
| 008b | The guest page at the table, the guest actions (rate limits, `guestRpc`), table codes in `/manage/qr` | backend + frontend |
| 008c | The **To resolve** inbox (tablet and phone), the nav badge, the table map and order list hooks | frontend + backend |
| 008d | Playwright, README, ROADMAP, ADR if needed | qa + docs-writer |

008b and 008c both depend on 008a and can run in parallel.

## User stories

- As a **guest at a table**, I scan the code on my table and call the waiter with one tap,
  and I see when someone is on the way. I can cancel if I change my mind.
- As a **guest**, I ask for the bill and say how we pay (card or cash) and whether we pay
  separately, so the waiter comes once with the right thing.
- As a **guest**, I ask for water, cutlery, napkins or a high chair without calling anyone
  over first.
- As a **waiter**, I see every open request and every order ready at the pass in one list,
  oldest first, and I take one so my colleagues know it is handled.
- As a **waiter**, I hand a request to a colleague when I can't get to it.
- As a **waiter**, I see only my tables if I want to.
- As a **manager**, I print a code for each table and replace a code that was photographed
  and abused.

## Acceptance criteria

### A. Table codes (008a, 008b)

1. Every dining table has exactly one **table code**: a random token of 128 bits, written as
   22 base64url characters. It is created with the table (a trigger), and the migration
   creates one for every table that exists. Deleting the table deletes the code.
   Renaming or moving the table keeps it.
   - Generated with `rtrim(translate(encode(extensions.gen_random_bytes(16), 'base64'),
     '+/', '-_'), '=')` and constrained with `check (token ~ '^[A-Za-z0-9_-]{22}$')`. The Zod
     schema checks the same format before the rate limiter runs.
   - Every lookup matches the token **and** `p_slug` together. Another tenant's token gets
     `GR001`, the same as an unknown one.
2. The code's URL is `/r/<tenant>/t/<token>` (and `https://<tenant>.<host>/t/<token>`
   through `proxy.ts`). It is built on the server from `NEXT_PUBLIC_SITE_URL` and the route
   tenant, never from client input (as spec 002 AC 16).
3. Codes are readable only by the owner and manager of the tenant. Waiters, hosts and
   kitchen staff never see them. The guest side never reads the token from a table: it
   only sends a token and gets back the table it names, or nothing.
4. `/r/<tenant>/manage/qr` (owner and manager, needs `guest_requests`) gains a **Table
   codes** section under the menu code: one row per table, grouped by area, with the table
   label, **Download SVG**, **Download PNG** (at least 1024 px) and **Replace code**.
   - **Print all** opens a print view with one A6 card per table: the restaurant name, the
     table label, the code and "Scan to call the waiter or ask for the bill".
   - Generating codes needs no third-party service (as spec 002 AC 18).
   - Without `guest_requests` the section is replaced by a line saying table codes come
     with the Full plan; the menu code stays.
5. **Replace code** asks for confirmation ("The old code stops working at once. Print the
   new one."), and overwrites the token in place, so the old token stops existing at once.
   `replaced_at` holds the last replacement only; there is no token history. Open requests
   made through the old code stay in the inbox. A guest page open on the old token shows
   AC 9's "This code no longer works" on its next action or poll.
   - The replacement is written to `tenant_activity` through the existing 006f writer as
     `table_code_replaced`, added to the 006f allowlist and to the **Manage** action group.
     Its details hold a snapshot of the table label only, never the token.

### B. The guest page at the table (008b)

6. `/r/<tenant>/t/<token>` needs no login. It is mobile first and follows the screen
   `LaMasa.dc.html` (design screen 19) except where this spec says otherwise. It shows:
   - the restaurant name and the table label ("Table 7");
   - **Call the waiter**;
   - **Ask for the bill**, with a choice of **Card** or **Cash** (Card preselected) and a
     **We pay separately** switch, then a button **Ask for the bill**;
   - **We also need**: Water, Cutlery, Napkins, High chair. Each is a toggle chip; a
     **Send** button sends the chosen ones as one request;
   - **See the menu**, a link to `/r/<tenant>/menu`.
7. **No staff names on the guest page.** The design screen shows the waiter's first name
   ("Andrei is coming"). This spec does not: the guest page says "A waiter is coming".
   Reasons: a staff member's name is personal data, guests never chose to be served by a
   named person, and the token is public once printed. (Reported as a screen and spec
   difference per CLAUDE.md; the spec wins. Decided as Q1 (a).)
8. **"Other" with free text is not built.** The design screen has **Something else**. Free
   text from an anonymous page is a channel for abuse and for personal data, and it would
   need moderation and erasure rules. The four fixed items cover the design's examples.
   (Decided as Q2 (a).)
9. States the guest sees, each in text with an icon, never by colour alone:

   | State | Call the waiter | Ask for the bill | We also need |
   | --- | --- | --- | --- |
   | No open request | "Call the waiter" | "Choose how you pay" | chips enabled |
   | Sent, not taken | "Sent. A waiter will come." + **Cancel** | "Sent. Paying by card / cash[, separately]." + **Cancel** | "Sent: Water, Napkins" + **Cancel** |
   | Taken by a waiter | "A waiter is coming." (no cancel) | "A waiter is coming with the bill." / "…with the card terminal." | "A waiter is bringing it." |
   | Done | back to "No open request", with "Done at 20:41" under the button for 10 minutes | same | same |
   | Expired (AC 20) | back to "No open request"; no message | same | same |

   Other page states:
   - **This code no longer works**: an unknown or replaced token, or a deleted table. A 404
     page with "Ask a member of staff for help" and a link to the restaurant's public page.
     The response does not say whether the token ever existed.
   - **Not available**: the tenant lacks `guest_requests`. The page still opens (the menu
     link works), and the three request blocks are replaced by "Ask a member of staff".
     Not a 404: the printed codes stay on the tables after a downgrade.
   - **Closed**: outside the opening hours **and** the table has no open order, the
     request blocks are disabled with "We're closed now" and the create function refuses
     with `GR002`. The menu link works. This limits abuse from a photographed code.
     - A seated table (one with an open order) can still call, ask for the bill and ask
       for extras after closing time.
     - The demo tenant is exempt, as its queue already is.
     - A tenant with no `opening_hours` rows counts as open.
     - The rule lives in one new function, `private.tenant_open_at(p_tenant_id, p_at)`,
       used by both `guest_request_create` and `guest_request_status`. It uses the tenant
       time zone and handles spans that cross midnight (`closes_at < opens_at`). Its tests
       share fixtures with the public page's "Open now": a span past midnight and a DST
       day.
   - The tenant is deactivated (spec 009 amendment 3): the existing ended page.
10. The page polls the request status every 10 seconds while visible, the same pattern as
    the queue page (spec 005): no Realtime for anonymous visitors. It stops polling when
    hidden and polls once when shown again.
11. **Cancel** works only from the device that sent the request, while the request is not
    yet taken. The device proof is a random request secret returned by the create function,
    kept in an httpOnly, `SameSite=Lax`, `Secure` cookie with `Path=/`, valid 2 hours. Only
    its SHA-256 is stored. Another guest at the same table who scans the same code sees the
    open request and its state, but has no **Cancel**.
    - One cookie per code and request kind, named `gr_<kind>_<first 16 hex characters of
      sha256(token)>`. Its value holds the request id and the secret.
    - `Path=/` because the subdomain path `/t/<token>` never matches the internal rewrite
      path `/r/<tenant>/t/<token>`.
    - Guest cancel against a waiter's take: whichever gets the row lock first wins. A cancel
      after the take is `GR005`.
12. **One open request per table and kind.** A second **Call the waiter** from any phone at
    the table while one is open does not create a second request: it returns the open one
    and the page shows its state. A second **Ask for the bill** updates the payment choice
    of the open bill request if it is not taken yet; once taken it is unchanged. A second
    **We also need** adds the new items to the open one if not taken yet; once taken, it
    creates a new request.
13. **Ask for the bill** also sets `orders.bill_requested_at` on the table's open order, so
    the table map and the order list show **Bill** (spec 003 AC 6, amendment 2 AC 2). If the
    table has no open order, the bill request is refused with `no_open_order` and the page
    says "There's no open bill for this table yet. Call the waiter instead." Call and extras
    need no open order (guests may have just sat down).
    - The guest create sets `bill_requested_at = coalesce(bill_requested_at, now())` and does
      **not** bump `orders.version`. The `:orders` broadcast still fires.
    - The request stores a boolean saying whether it set the flag. A cancelled bill request
      clears `bill_requested_at` only if it set it.
    - A waiter clearing **Bill** with `pos_set_bill_requested(false)` closes the open bill
      request as done.
13a. **The order ends.** When the table's open order leaves `open` (closed or cancelled), the
    table's open or taken call, bill and extras requests are all closed as done
    (`resolved_by` null, the system). This runs in one `AFTER UPDATE OF status` trigger on
    `orders`, not in the actions, so it covers `pos_close_order`, `pos_cancel_order`, the
    007d offline replays and the demo reset.
14. All guest writes go through Server Actions that parse with Zod, take rate limits, then
    call `guestRpc` (ADR 0021, #256). New buckets in `RATE_LIMITS`:
    - `guest-request.ip-tenant`: 30 per hour per IP and restaurant (guests share the Wi-Fi);
    - `guest-request.ip`: 60 per hour per IP;
    - `guest-request-cancel.ip`: 30 per hour per IP.
    Over the limit the action returns `RATE_LIMITED` and the page says "Too many requests
    from this network. Please ask a member of staff." Beyond the per-IP limits, the create
    function refuses more than 300 requests per tenant per hour (`limit_reached`).
15. The new guest write functions `guest_request_create` and `guest_request_cancel` are
    added to `GUEST_WRITE_FUNCTIONS`. This spec is the review and amendment that the
    comment in `lib/guest/guest-rpc.ts` asks for. Both are executable by `service_role`
    only. The guest read `guest_request_status` is executable by `anon`, is `stable` and
    writes nothing; it is added to pgTAP 031's anon list and stable list, and to the
    unthrottled anon reads listed in ADR 0021.
16. Nothing personal is collected: no name, phone, email or free text. The only per-guest
    data is the hashed request secret and the hashed IP inside the rate-limit store (which
    has its own pruning, spec 007). The privacy page (spec 007 E) gains one sentence:
    "Requests from the table code store only the table, the time and what was asked."

### C. The "To resolve" inbox (008c)

17. `/r/<tenant>/pos/requests` is the **To resolve** inbox for owner, manager and waiter,
    and needs `guest_requests` (route map in `lib/domain/staff-areas.ts`, proxy gate and
    nav as for `reservations` and `queue`). It follows `Solicitari.dc.html` (tablet, screen
    10) and `M-Solicitari.dc.html` (phone, screen M11). The staff nav gains **To resolve**
    with a count badge of open items; the badge is a number with an accessible name
    ("3 open"), not a dot.
18. The list shows **open items**, oldest first, of two kinds:
    - **Guest requests** that are open or taken (not done, cancelled or expired). Each row:
      the table label as a large tile, a title ("Table 8 is calling", "Table 5 asks for the
      bill", "Table 14 needs Water, Cutlery"), how long ago ("2 min ago"), and for a bill
      request the order total and "card / cash, one bill / separately". A taken request
      shows "Taken by <display name>".
    - **Orders ready at the pass**: an open order with at least one `ready` line. Row: the
      table label, "Table 2's order is ready", how long since the oldest ready line became
      ready, the order number and a short item summary (spec 003 amendment 2 AC 1's rule).
      This is a view of existing data; nothing new is stored for it.
19. Row actions (each a touch target of at least 44 px):
    - Guest call or extras, open: **I'll take it** (claims it for me) and **Hand to a
      colleague**. Taken by me: **Done** and **Hand to a colleague**. Taken by someone
      else: **Done** (any waiter may finish it; the log records who).
    - Bill request: **Open the bill** (goes to the order screen's bill view, and claims the
      request for me if open) and **Hand to a colleague**. The request is done
      automatically when the order is closed or cancelled; **Done** is also offered.
    - Ready order: **Served** (one definer, `requests_serve_ready(p_tenant_id, p_order_id)`,
      for owner, manager or waiter, marks every `ready` line of the order `served` in one
      statement under the order lock) and **Open order**. There is no hand-off for ready
      orders in this phase.
    - **Hand to a colleague** opens a list of the active owner, manager and waiter members
      (display names), and assigns the request to the one chosen. Another tenant's member,
      an inactive member or any other role is refused with `GR007 invalid_assignee`. The
      new assignee sees it at the top of **Only my tables**. Handing off does not notify anyone else in this
      phase (no staff push; see "Out of scope").
      - Clarification (product owner, 2026-12-26): a hand-off of a taken request keeps it taken,
        reassigned to the colleague, with the same 60-minute clock; the guest keeps seeing
        "A waiter is coming". (Handing off an open request keeps it open, assigned, with its
        clock unchanged. Migration `20270116000600`.)
    - Take, hand-off and done are recorded only on the row (`taken_by`, `assigned_to`,
      `resolved_by`; null means the system). There is no new event source in the 006f
      activity union.
    - When a member is deactivated (spec 006's deactivate path), their taken or assigned
      requests go back to open.
20. A guest request that is still open (not taken) after **30 minutes** expires: it leaves
    the inbox and the guest page goes back to its first state. A taken request that is not
    done after **60 minutes** is closed as done by the system (`resolved_by` null,
    `resolved_at = taken_at + 60 min`). The numbers are constants in `packages/shared`
    (decided as Q4 (a)). Expiry is **computed**, so no scheduled job is needed:
    - One private helper, `private.guest_request_state(status, created_at, taken_at, now)`,
      gives the effective state. `guest_request_status` and `requests_inbox` use it and both
      stay `stable`; the anon read writes nothing.
    - Only the write functions persist stale rows, for their table and under AC 28's lock.
      `private.prune_expired_data` also persists them before deleting.
    - No broadcast fires at expiry, so the inbox client hides rows past their computed
      expiry on a timer.
21. **Only my tables** filter (a switch, off by default, remembered per device): requests
    assigned to me, plus open items for tables whose open order I opened (`opened_by`).
    It shows its own count.
22. The header shows **Open** (count) and **Resolved today** (count of guest requests done
    today in the tenant time zone, and of ready orders served today: served lines grouped
    by order).
23. **Recently resolved**: the last 10 guest requests done or ready orders served today,
    newest first: time, what it was, who resolved it, and how long it took ("Andrei, in
    1 min"). Staff names are fine here: only members see it. A served order shows no name
    (`order_lines` has no `served_by`); a request closed by the system shows "Closed
    automatically".
24. The inbox updates live through the private Realtime topic `tenant:<tenantId>:requests`
    (owner, manager, waiter; needs `guest_requests`), with the same policy shape as
    `:queue`. Ready orders update through the existing `:orders` topic. A change on either
    refreshes the list. When the connection drops, the page refetches on reconnect.
25. A new guest request plays no sound in this phase. The nav badge and the page update
    within 2 seconds of the guest's tap on a normal connection.
26. **Table map and order list.** On the table map, a table with an open guest call or
    extras request shows a **Calling** marker (icon and the word, not colour alone) on its
    tile in addition to its state. Precedence of the table state (spec 003 AC 6) is
    unchanged; the marker is separate. Tapping the marker opens the inbox scrolled to that
    table's row. The order list (spec 003 amendment 2) is unchanged.
27. Owners, managers and waiters see the inbox (decided as Q5 (a)). Waiters only see
    requests of their tenant; hosts and kitchen staff do not see the inbox,
    the nav item or the topic. Every action re-checks role, plan and tenant on the server.
28. Concurrency:
    - `guest_request_create` resolves the token, locks the `dining_tables` row `for update`,
      persists stale rows, then merges or inserts. Two partial unique indexes back AC 12
      (see Data).
    - `requests_take` is `update … where status = 'open'` and checks no version. If no row
      matches, it returns `GR004 already_taken` with the taker's name; the row refreshes and
      shows "Taken by <name>".
    - `requests_assign` and `requests_done` check the expected version (`stale_version`).

### D. Plans, demo, data lifetime (008a)

29. Every new guest and staff function checks `private.tenant_is_active` (spec 009a3,
    reusing the existing tenant error) and `guest_requests` with
    `private.tenant_has_feature`. After a
    downgrade, open requests stay in the table but are not shown and cannot change; the
    lazy expiry of AC 20 closes them on the next upgrade.
30. Guest requests are pruned by `private.prune_expired_data` 30 days after they are
    resolved, cancelled or expired. They carry no personal data, so they are not part of
    `private.erase_guest_data`. The request secret hash is cleared when the request leaves
    the open state. `prune_expired_data` gains a `guest_requests` count in its result, and
    pgTAP 030 (which asserts the exact counts JSON) is updated.
31. Demo: `private.reset_demo_tenant` starts from its latest body
    (`20270113000000_billing.sql`). It creates table codes for the sample floor; if the
    reset keeps the tables, it regenerates their codes explicitly, so a printed demo code
    stops working the next night.
    - Table S2 is seeded seated, with an open order and **no** open request, so a visitor can
      try call, bill and extras. (Clarification 2026-12-26: the sample floor has no table "3";
      the product owner accepted S2.) Two open requests (a call, and a bill request on a seated
      table) go on other tables, plus three resolved ones today.
    - The demo login page (spec 013) gains **Try it as a guest at table S2**, which opens that
      table's guest page in a new tab. The page reads the code through a server-only
      service-role call to a private function that answers only when the tenant is flagged
      `is_demo`. (The review said "when DEMO_MODE is on"; the project has no demo
      environment flag, the demo is the `is_demo` tenant only, per CLAUDE.md.) This use of
      the service role is added to CLAUDE.md's list of allowed uses in 008b.

## Tests

### pgTAP (`supabase/tests/032_guest_requests.test.sql`)

- RLS: tenant A's members cannot read or write tenant B's `table_codes` or
  `guest_requests`; waiters, hosts and kitchen cannot read `table_codes`; nobody but
  definers can write either.
- `guest_request_create`: unknown or replaced token, another tenant's token (`GR001`),
  missing feature, deactivated tenant, `no_open_order` for the bill, dedupe and merge rules
  of AC 12, the tenant cap, `bill_requested_at` set without a version bump.
- Hours (AC 9): closed with an open order is accepted; closed with no order is `GR002`; the
  demo outside hours is accepted; a tenant with no hours rows is accepted;
  `private.tenant_open_at` across midnight and on a DST day.
- `guest_request_cancel`: wrong secret, taken request (`GR005`), success; a cancelled bill
  request clears `bill_requested_at` only if it set it.
- Order end (AC 13a): closing or cancelling the order ends all three kinds;
  `pos_set_bill_requested(false)` ends the bill request.
- `guest_request_status` returns no staff names and no other table's data.
- Staff functions: claim, `already_taken`, hand-off to a member of another tenant, an
  inactive member or another role refused (`GR007`), `stale_version` on assign and done,
  computed expiry at 30 and 60 minutes, `requests_serve_ready`, a deactivated member's
  requests back to open.
- Grants: `guest_request_create` and `_cancel` are `service_role` only. pgTAP 031 changes
  in three places: the anon array becomes 10 names; `guest_request_status` joins the stable
  list; the writes table and the `service_role` count go from 5 to 7.
- pgTAP 030: the `prune_expired_data` counts JSON gains `guest_requests`.
- Realtime policy: `:requests` readable by owner, manager and waiter with the feature only.

### Vitest

- Domain: inbox ordering, the **Only my tables** filter, the guest state of AC 9, the
  "Resolved today" counts, from pure functions in `lib/domain/`.
- Actions: Zod parsing, rate-limit order (parse, limit, then `guestRpc`), the cookie
  handling of AC 11, error mapping.
- `GUEST_WRITE_FUNCTIONS` pin test updated to seven names.

### Playwright (desktop and tablet unless noted)

- Guest (phone): call, see "A waiter is coming" after a waiter takes it, cancel before it
  is taken; bill request with card and separately; extras; replaced code shows the 404.
- Waiter: the request appears live, take, hand off, done; a ready order served from the
  inbox; **Only my tables**.
- Manager: download a table code, print view, replace a code.
- Plan: a Service-plan tenant has no nav item, `/pos/requests` is gated, and the guest page
  shows "Ask a member of staff".
- Every spec imports `test` from `./support/test`.

## Out of scope

- Ordering from the guest's phone, paying from the phone, or splitting the bill on the
  phone (real payments are out of scope for the project).
- Free-text requests (Q2) and staff names on the guest page (Q1).
- Web Push or sound to staff for new requests (notes for later).
- Assigning tables to waiters as a roster. "My tables" is derived from who opened the
  order and from hand-offs only.
- Hand-off of ready orders, and kitchen-side requests other than ready orders.
- Statistics on response times beyond "Recently resolved" (could join `stats_full` later).
- Translating the guest page (phase 14).

## Screens and flows

- Guest page: `LaMasa.dc.html` (screen 19), with the differences of AC 7 and AC 8.
- Inbox: `Solicitari.dc.html` (screen 10, tablet) and `M-Solicitari.dc.html` (screen M11,
  phone). The design's labels are Romanian ("De rezolvat", "Preiau", "Dă-o unui coleg");
  the app's language is English until phase 14, so they become "To resolve", "I'll take
  it", "Hand to a colleague".
- Table codes: the existing `/manage/qr` page; no design screen, it follows the menu code's
  layout.

Flow: guest scans → guest page → **Call the waiter** → row appears in the inbox and the badge
counts it → a waiter taps **I'll take it** → the guest page shows "A waiter is coming" on its
next poll → the waiter taps **Done**, or the guest's bill request is done when the order closes.

## Data

| Entity | Columns (main) | Read | Write |
| --- | --- | --- | --- |
| `table_codes` | `table_id` pk (fk to `dining_tables` on delete cascade), `tenant_id`, `token` text unique (22 base64url chars, stored plainly so it can be printed again), `created_at`, `replaced_at` | owner, manager | trigger on table insert; `manage_replace_table_code` (owner, manager, manage token) |
| `guest_requests` | `id`, `tenant_id`, `table_id`, `order_id` (nullable; set for bill requests), `kind` (`call`, `bill`, `extras`), `extras` (text[] of `water`, `cutlery`, `napkins`, `high_chair`; non-empty only for `extras`), `payment` (`card`, `cash`; bill only), `separate` (bool; bill only), `set_bill_flag` (bool; bill only, AC 13), `status` (`open`, `taken`, `done`, `cancelled`, `expired`), `taken_by`, `assigned_to`, `resolved_by` (all nullable), `created_at`, `taken_at`, `resolved_at`, `secret_hash` (bytea, nullable), `version` | owner, manager, waiter (never `secret_hash`: column grant or a view) | definer functions only |

- Two partial unique indexes (AC 12):
  - `(tenant_id, table_id, kind)` where `kind in ('call','bill') and status in
    ('open','taken')`;
  - `(tenant_id, table_id)` where `kind = 'extras' and status = 'open'`.
- An index on `(tenant_id, created_at)` for the 300-per-hour tenant cap, which counts
  inserts, not merges.
- Foreign keys: `(tenant_id, table_id)` references `dining_tables` on delete cascade;
  `(tenant_id, order_id)` references `orders` on delete set null (`order_id`); `taken_by`,
  `assigned_to` and `resolved_by` reference `auth.users` on delete set null.
- Error codes: `GR001` unknown token, `GR002` closed, `GR003` no open order, `GR004`
  already taken, `GR005` not cancellable, `GR006` tenant cap, `GR007` invalid assignee,
  plus the existing `stale_version`, plan and tenant errors. Mapped in `packages/shared`.
- Functions: `guest_request_create(p_slug, p_token, p_kind, p_extras, p_payment,
  p_separate)` returns the request and a one-time secret; `guest_request_cancel(p_slug,
  p_token, p_request_id, p_secret)`; `guest_request_status(p_slug, p_token)` (anon) returns
  the table label, the open state per kind and whether the tenant is open and has the
  feature; staff: `requests_inbox`, `requests_take`, `requests_assign`, `requests_done`,
  `requests_serve_ready`; `manage_table_codes`, `manage_replace_table_code`. Private:
  `tenant_open_at`, `guest_request_state`, and the demo code reader of AC 31.
- Realtime: `tenant:<tenantId>:requests`, broadcast by a trigger on `guest_requests` with
  ids and status only (no extras, no names), as `:queue` does.

## Notes for later

- Staff Web Push for new requests, reusing spec 005's push plumbing for members.
- A response-time chart in stats (`stats_full`).
- Ordering from the table code once payments are in scope.

## Owner choices (decided 2026-12-26; Q1/Q2/Q5 owner's 24h runs out 2026-12-28)

Both reviews (product owner and tech) approved with edits; the edits are applied above. The
questions were answered as recommended. Q1, Q2 and Q5 are also with the owner; until their
24 hours run out on 2026-12-28 the recommended answers apply, and a different answer comes
as an amendment.

- **Q1. Staff name on the guest page:** no name, "A waiter is coming" (AC 7).
- **Q2. "Something else" with free text:** not in this phase; the four fixed items only
  (AC 8).
- **Q3. Requests outside opening hours:** refused, with "We're closed now", except for a
  table with an open order, the demo tenant and a tenant without hours (AC 9).
- **Q4. Expiry times:** 30 minutes open, 60 minutes taken (AC 20).
- **Q5. Who may see the inbox:** owner, manager and waiter (AC 17, AC 27).
