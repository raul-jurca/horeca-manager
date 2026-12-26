# Spec 007: PWA, offline orders, nightly jobs, rate limits, email, legal pages and guest-data erasure

Author: product owner (roadmap phase 11; Q-D and Q-K accepted 2026-12-25; guest-data erasure scope and defaults
confirmed 2026-12-26), drafted by the tech lead · Status: draft

## Problem

The product works for one restaurant on one good connection. Before real restaurants use it:
- **Waiters lose orders when the Wi-Fi drops.** The POS writes every change through a Server Action, so a dead
  connection means a lost line or a waiter re-typing the table.
- **Nothing runs on a schedule.** The demo reset (spec 013), the activity pruning (spec 006, amendment 1) and the usage
  snapshot (spec 009, amendment 3) are built but nobody calls them.
- **Public forms have no IP limit.** Booking and queue forms have per-phone and per-tenant caps (specs 004 and 005),
  and sign-in has none at all (#89). Real tenants don't get reservations or the queue before this lands (#117).
- **No email leaves the system.** Booking messages for real tenants stay `held` (spec 004, AC 13), because the
  provider was left to launch (Q-D).
- **Guest personal data is kept forever.** Bookings and queue entries keep the guest's name, phone and email. The
  owner asked on 2026-12-26 that they are erased 24 hours after the visit, and that the terms and privacy pages say
  so (`docs/specs/roadmap-change-2026-12-26.md`).
- **There are no terms or privacy pages** (Q-K).

This spec is the app side of the launch only. Environments, hosting, hosted Auth settings and secrets per
environment are phase 15 (ROADMAP).

## Delivery

Phase 11 ships this spec as part 007, in four PRs (see "PR split"):
- **007a:** the database: erasure, rate-limit store, maintenance jobs, pgTAP.
- **007b:** rate limiting in the app, on every public form and every sign-in.
- **007c:** production email, the legal pages, the erasure in the app and the nightly workflow.
- **007d:** the PWA and the offline order queue, the README and the ROADMAP.

## User stories

- As a **waiter**, I want to keep adding lines and sending orders when the Wi-Fi drops, so that I don't lose the
  table's order or type it twice.
- As a **waiter**, I want to see what hasn't reached the kitchen yet, so that I can tell the kitchen by voice if the
  connection stays down.
- As a **waiter or host**, I want to install the POS on the tablet's home screen, so that it opens full screen like an
  app.
- As a **guest on an iPhone**, I want to be told how to get a notification when my table is ready.
- As a **guest**, I want my booking emails to arrive, and my phone and email to be erased after my visit.
- As a **guest**, I want to read what the restaurant and the platform do with my details before I book.
- As an **owner or manager**, I want to erase a guest's details on request, without waiting for the automatic
  erasure.
- As the **platform**, I want public forms and sign-in to resist scripted abuse, and the demo to reset itself every
  night.

## Acceptance criteria

### A. Guest-data erasure (007a, 007c)

The rules are the owner's (2026-12-26). "Erasing" a row overwrites the personal fields in place; the row stays,
anonymous, for stats and the activity feed.

1. **What is erased.**
   - **Booking (`public.reservations`):**
     - `phone`, `email` and `note` become null;
     - `name` becomes the guest's initials (AC 3);
     - `erased_at` is set.
   - **Queue entry (`public.queue_entries`):**
     - `phone` becomes null;
     - `name` becomes the initials;
     - `erased_at` is set;
     - in `public.queue_entry_secrets`, `push_subscription` becomes null. The token hash stays, so the link can say the
       visit has ended (AC 5).
   - **Notification outbox (`public.notifications`):** `recipient` and `params` are cleared and `redacted_at` is set
     (AC 4).
   - **What stays:** the time, party size, table, area, status, source, the events (`reservation_events`,
     `queue_events`), and the links to orders.
2. **When.** A booking or queue entry is erased by the first hourly run (AC 13) at least 24 hours after its end:
   - a booking that is `cancelled`, `declined` or `no_show`: 24 hours after `updated_at`, whatever its date. A
     cancelled booking for next month is erased the day after the cancel;
   - any other booking (`seated`, and `booked` or `requested` rows nobody closed): 24 hours after `ends_at`;
   - a queue entry that is `seated`, `no_show`, `left`, `removed` or `expired`: 24 hours after `closed_at`;
   - a `waiting` or `called` entry past `expires_at`, which spec 005 expires lazily: 24 hours after `expires_at`;
   - a booking or entry that hasn't ended is never erased.
   - **Why hourly, not nightly:** a nightly run would keep data up to 48 hours, and the owner chose 24. The privacy
     page says "within 25 hours" (AC 22).
3. **Initials.**
   - The first character of each of the first two words of the name, upper-cased, each followed by a full stop and
     separated by a space: "Ana Maria Pop" becomes "A. M."; "ion" becomes "I."; "Élodie" becomes "É.".
   - A name whose first word starts with a non-letter keeps that character, for example "2 friends" becomes "2. F.".
   - The rule is one SQL function, `private.initials(text)`, with its cases in pgTAP. The result always meets the
     existing name checks (1–60 characters for bookings, 1–30 for the queue).
4. **Notification outbox.**
   - `recipient` and `params` are cleared:
     - in the same run, for every message of an erased booking or entry;
     - and 24 hours after `created_at` for every message in a final state (`sent`, `failed` or `held`), even when its
       booking hasn't ended yet. A booking made today for next month keeps its address on the booking row, not in the
       outbox.
   - `deliver` (ADR 0012) still writes only status fields. Clearing happens in the hourly job, so the service-role
     scope of `deliver` doesn't grow.
   - Staff's "Messages" view (spec 004, AC 9) shows "Address erased" for a redacted row.
5. **Guest links after erasure.**
   - **Booking:** `/book/<token>` shows "This booking has ended." with the restaurant's name and phone. It has no
     details, no cancel and no `.ics`. The `.ics` route answers 404.
   - **Queue:** `/queue/<token>` shows "This place in the queue has ended." with the restaurant's name.
   - Both stay `noindex` and set no referrer (spec 004, AC 7).
   - The lookups (`reservation_lookup`, `queue_live`) return an `ended` state for an erased row and no personal field.
6. **Erase now (owner and manager, bookings only).** This handles the privacy page's "ask for earlier deletion"
   (AC 22).
   - On `/pos/reservations`, a booking that has ended or is cancelled, declined or no-show gets "Erase guest details".
   - A confirm dialog reads: "Erase this guest's name, phone and email now? This can't be undone."
   - The action calls `public.reservation_erase_guest(p_tenant_id, p_reservation_id)`, which:
     - applies the same erasure as AC 1;
     - is for owner and manager only;
     - refuses a booking that hasn't ended: RS012 "Cancel the booking first";
     - is idempotent;
     - writes the event `erased` (a new action value in `reservation_events`) with the member as actor and no
       details.
   - Waiters and hosts don't see the button, and the function refuses them (42501).
   - Queue entries get no such button: `/pos/queue` lists no closed entries, and a closed entry is erased
     automatically within 25 hours anyway.
7. **Constraints.** 007a relaxes the checks that require personal data, only for erased rows:
   - `reservations.phone`: `not null` becomes `check ((phone is not null) or (erased_at is not null))`;
   - `reservations_email_channel_has_email` also accepts `erased_at is not null`;
   - the matching rule on `notifications.recipient` accepts `redacted_at is not null`.

   A row can't be "un-erased": a trigger refuses any update that clears `erased_at` or `redacted_at`.
8. **Audit.**
   - Each run writes one row to `private.maintenance_runs` (AC 15) with counts only, for example
     `{"reservations": 4, "queue_entries": 11, "notifications": 9}`. It has no ids, names or tenants.
   - A member's "Erase now" is recorded by its event (AC 6).
9. **Demo and deactivated restaurants.**
   - Erasure runs for every tenant, including the demo between resets and deactivated restaurants (spec 009,
     amendment 3).
   - `private.reset_demo_tenant` needs no change: it deletes and reseeds the demo's bookings and queue.

### B. Rate limits (007a, 007b)

10. **Where limits apply.** Every public form and every sign-in, checked on the server before any work. Each is
    "attempts per window", counting successful attempts too, so a limit says nothing about whether an account exists.

    | Form | Per client IP | Per target |
    | --- | --- | --- |
    | Tenant sign-in (`signIn`) | 20 per 15 min | 10 per 15 min per email |
    | Admin sign-in and admin re-auth (`adminSignIn`, `adminReauth`) | 10 per 15 min | 5 per 15 min per email |
    | `/manage` password re-auth | 20 per 15 min | 10 per 15 min per user |
    | Forgot password (tenant and admin) | 5 per hour | 3 per hour per email |
    | Invite accept (`/invite/<id>`) | 20 per hour | — |
    | Demo login buttons | 30 per hour | — |
    | Booking (`/book`) | 10 per hour per restaurant, 30 per hour across all | the existing 2 per phone or email (spec 004, AC 8) |
    | Guest cancel from the booking link | 30 per hour | — |
    | Queue join | 6 per hour per restaurant, 30 per hour across all | the existing caps (spec 005, AC 6) |
    | Queue leave and push subscribe | 30 per hour | — |

    The numbers live in one table in `packages/shared` (`RATE_LIMITS`), so changing one is a one-line edit.
11. **Over the limit.**
    - The form shows "Too many attempts. Try again in N minutes." as its error notice (`role="alert"`). N is rounded
      up from the window's end.
    - Nothing else runs: no Supabase Auth call, no definer call, no email.
    - Server Actions return `{ ok: false, error: { code: "RATE_LIMITED", retryAfterSeconds } }`, so a form never gets
      an HTML 429 page.
    - The honeypots (specs 004 and 005) stay. A filled honeypot counts as an attempt.
12. **How it is stored.** This is a new service-role use, recorded in ADR 0021 and the CLAUDE.md list.
    - `private.rate_limits` holds `(bucket, key_hash, window_start, hits)`.
      - Keys are never stored raw. `key_hash` is the HMAC-SHA-256 of the IP or the lower-cased email, made with the
        server secret `RATE_LIMIT_SECRET`.
      - Rows are pruned 24 hours after their window (AC 15).
    - `public.rate_limit_take(p_bucket text, p_key_hash bytea, p_limit int, p_window_seconds int)` returns whether
      the attempt is allowed and, when it isn't, the seconds until the window ends. It increments the counter
      atomically and refuses a key that isn't 32 bytes.
      - It is executable by `service_role` only, never `anon` or `authenticated`. If anon could call it, a client
        could fill a victim's bucket.
    - The app calls it from `lib/rate-limit/take.ts`, which imports `server-only` and uses the service client for
      this call only.
    - **Without `RATE_LIMIT_SECRET`**, the limiter fails closed: the form answers with a generic error and the
      server logs the missing variable. CI and `.env.example` carry a value.
13. **Client IP.**
    - The IP is read from `x-real-ip`, then from the first value of `x-forwarded-for`, then falls back to the one
      shared bucket `unknown`. One helper, `clientIp(headers)`, has unit tests.
    - The deploy platform must overwrite these headers. Phase 15 checks this (added to #117).
    - In e2e, each browser context sends its own `x-real-ip` from 198.51.100.0/24 (a documentation range), so specs
      don't share buckets. A dedicated spec uses a fixed IP to reach the limits.
14. **The rest of #89.** The admin re-auth token is bound to the Supabase session id (`sid`), as the `manage` token
    already is (`lib/auth/reauth-token-core.ts`). Signing out or in again invalidates it. Unit tests cover a
    mismatched and a missing `sid`.

### C. Scheduled jobs (007a, 007c)

15. **The functions.** Each is a `private` function owned by the database owner. None has a grant to `anon` or
    `authenticated`. Each writes one `private.maintenance_runs` row (`job`, `started_at`, `finished_at`, `counts`).
    - `private.erase_guest_data()` covers AC 1 to 4 and returns its counts.
    - `private.prune_expired_data()` deletes:
      - `private.rate_limits` rows 24 hours past their window;
      - `private.manage_sessions` revoked or idle for more than 24 hours;
      - `private.demo_plan_changes` older than one day;
      - `private.password_checks` older than 30 days.
    - Already built, called as they are:
      - `private.reset_demo_tenant(id)`, once for each tenant with `is_demo`;
      - `private.prune_tenant_activity()` (12 months);
      - `private.snapshot_tenant_usage()`.
16. **The workflow (`.github/workflows/maintenance.yml`).**
    - **Schedules:**
      - **hourly** at minute 7: `erase_guest_data`;
      - **nightly** at 01:17 UTC (03:17 in Bucharest in winter): `snapshot_tenant_usage`, `prune_tenant_activity`,
        `prune_expired_data`, then the demo reset, in that order.
      - Plus `workflow_dispatch`, with a choice of `hourly`, `nightly` or one job.
    - **How it connects (spec 009, amendment 3, edit 10):** `psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -q -c "select …;"`,
      one `psql` call per job, using the repository or environment secret `SUPABASE_DB_URL`.
      - It runs as the database owner. No public wrapper is added, so nothing new is reachable through the API.
      - A failing job doesn't stop the next one; the workflow fails at the end if any job failed.
    - **No secret yet.** Until phase 15 sets the secret, each run prints the notice "SUPABASE_DB_URL is not set:
      skipped" and succeeds, so the schedule doesn't go red.
    - **Concurrency:** group `maintenance`, no overlapping runs, a 10-minute timeout.
    - **Logs:** only the job names and their counts. The connection string is never echoed.
    - **CI test:** `ci.yml` (dispatch-only) runs the same commands once against the local stack, using the local
      `db` URL, and checks that each writes a `maintenance_runs` row.
    - The README notes two platform limits:
      - GitHub disables scheduled workflows of a public repository after 60 days without activity;
      - the hourly job keeps a free Supabase project from pausing.
17. **By hand.** The README lists each job's `psql` line, as spec 009 amendment 3 already does for the snapshot.

### D. Production email (007c)

18. **Adapter.**
    - `sendEmail` gets a real adapter, chosen by the environment:
      - `RESEND_API_KEY` and `EMAIL_FROM` set: the provider adapter (Q1). It calls the provider's HTTP API with
        `fetch`, so no new package is needed;
      - otherwise `MAILPIT_URL` set (local and CI only): the local mail catcher, if the planning check confirms that
        the bundled Mailpit accepts sends over HTTP; otherwise this branch is dropped and e2e checks the adapter
        through Vitest only;
      - neither set: as today, the row is logged and marked `held`.
    - The demo tenant stays `held` whatever is set (spec 004, AC 13; Q-D).
    - The adapter gets the rendered message from `lib/notifications/templates.ts` and returns `sent`, `held` or
      `failed` with a short error. It never logs the address or the body.
19. **What goes out.**
    - From the moment the adapter is configured, new messages of non-demo tenants are sent.
    - Rows that were `held` before that are not sent later. They are old by then, and a confirmation for a past or
      changed booking would mislead.
    - There is no automatic retry: a `failed` row stays visible to staff, as today. Spec 004 allowed a retry by the
      scheduled job, but a retry a day later would be worse than staff calling the guest.
20. **Message content.**
    - Every booking email ends with: "Your contact details are erased automatically 24 hours after your visit.
      Privacy: <link>".
    - `EMAIL_FROM` is the sender. There is no reply-to; the body already carries the restaurant's phone.
21. **Auth emails** (invites, recovery and sign-in links) keep going through Supabase Auth SMTP (spec 010).
    - Pointing the hosted project's SMTP at the same provider is a phase 15 task in #117.
    - Locally they keep using Mailpit.

### E. Legal pages (007c)

22. **`/privacy`.** It is served on the platform host as a static, cached page. Each tenant's public footer, the
    booking form and the queue join form link to it by absolute URL (`NEXT_PUBLIC_SITE_URL`). It says, in plain
    language:
    - **Roles:** the restaurant is the controller of its guests' data and the platform is its processor. For staff
      accounts the platform is the controller.
    - **What is collected:**
      - when booking: name, phone, optional email, an optional note, party size and time;
      - when joining the queue: name, an optional phone and party size;
      - for staff: email, display name, and the activity on orders and tables.
    - **Why:** to confirm the visit and contact the guest about it, and to run the restaurant.
    - **How long:**
      - guest contact details are erased automatically within 25 hours after the visit ends, or after it is cancelled,
        declined or a no-show. Only initials remain, with the time and party size, for the restaurant's statistics;
      - staff activity is kept for 12 months (spec 006, amendment 1);
      - rate-limit records keep a one-way hash of the IP or email for at most 24 hours after their window;
      - accounts are kept until they are deleted;
      - backups keep data until they expire. The hosting provider's backup window is filled in at deploy (phase 15),
        and until then the text reads "until the backups expire".
    - **Earlier deletion:** a guest asks the restaurant, by the phone on its page, and the restaurant erases the
      details at once (AC 6). Staff ask the platform contact (Q2).
    - **Cookies:** only strictly necessary ones (the sign-in session and the `/manage` unlock token), so there is no
      cookie banner. The theme choice is stored on the device, not in a cookie.
    - **Push:** a queue notification subscription is erased with the queue entry.
    - **Who to contact:** the operator and the privacy contact (Q2), and a "Last updated" date.
23. **`/terms`.** It is served the same way. It says:
    - what the platform does for a restaurant and for a guest;
    - that bookings and queue places are agreements between the guest and the restaurant;
    - acceptable use: no automated booking or scraping, and the rate limits apply;
    - that the demo restaurant is fictional and resets every night;
    - that the service is provided as is, with no payments taken;
    - the operator and contact (Q2), and a "Last updated" date.
24. **Consent wording.**
    - Under the booking form's and the queue join form's submit button: "We use your details only for this visit and
      erase them 24 hours after it. Privacy · Terms". The text is plain links, not a checkbox: the legal basis is the
      visit itself, not consent.
    - The platform landing page footer links both pages.
25. **Text ownership.** The texts live in `lib/copy/legal.ts`, so phase 14 can translate them. The operator name and
    contact come from `LEGAL_OPERATOR_NAME` and `LEGAL_CONTACT_EMAIL` (Q2). Until they are set, the pages say "the
    platform operator" and leave out the contact line.

### F. PWA (007d)

26. **Staff manifest.**
    - `/r/<tenant>/manifest.webmanifest`, or `/manifest.webmanifest` on the tenant's subdomain, resolved the same way
      as every tenant route (ADR 0002).
    - **Name:** "<restaurant name> · Staff". The short name is the restaurant name cut to 12 characters.
    - **`start_url`:** the tenant's `/pos`, with `scope` set to the tenant's base path. Both are relative to the host
      that served the manifest.
    - **Display:** `display: standalone`.
    - **Colours:** `theme_color` and `background_color` come from `docs/design/tokens.json` (surface and brand),
      written into the JSON by a build-time import, never typed by hand.
    - **Icons:** generic platform icons at 192 and 512 px, plus a 512 px maskable one, all static in `public/`.
    - The POS and `/manage` layouts link it. A deactivated or unknown tenant answers 404 (spec 009, amendment 3).
27. **Guest manifest (iPhone push).**
    - `/queue/<token>/manifest.webmanifest`: `start_url` is that same live page and `display` is `standalone`. It
      answers `Cache-Control: no-store` and `noindex`, and returns 404 for an unknown, ended or erased token.
    - The live page links it.
    - **On iPhone Safari** (push needs an installed web app), when the page is not running standalone, the "Notify
      me" control is replaced by: "To get a notification on iPhone, tap Share, then Add to Home Screen, and open this
      page from there." Opened from the Home Screen, the existing push control appears (spec 005, AC 9).
    - Other browsers keep today's behaviour.
28. **Install on the POS.**
    - Where the browser fires `beforeinstallprompt` (Chrome, Edge, Android), the POS menu shows "Install app".
    - On iPad Safari it shows "Add to Home Screen" with the same Share hint.
    - Nothing shows once the app runs standalone.
29. **Service worker caching** (`public/sw.js`, extending spec 005's file).
    - Cache-first for `/_next/static/*`, the icons and `/offline.html`. These files are immutable or static.
    - Never cached: HTML pages, RSC payloads, Server Action responses, API or Supabase calls, any non-GET request, and
      any response with `Cache-Control: no-store`, which includes the tenant-closed 503 of spec 009, amendment 3.
      Authenticated pages must not outlive a sign-out on a shared tablet.
    - A navigation that fails because the device is offline gets `/offline.html`: a static page with no tenant data,
      saying "You're offline. Open orders saved on this device are sent when the connection is back."
    - The push and notification-click handlers are unchanged.
    - A new worker activates on the next load (`skipWaiting` and `clients.claim`). Its cache name carries a version,
      and old caches are deleted on activate.
    - The worker is registered on the POS, on `/manage` and on the queue live page. Public menu pages don't register
      it.

### G. Offline order queue (007d)

30. **Going offline.**
    - The POS counts as offline when `navigator.onLine` is false, or a POS Server Action fails with a network error.
      A server error answer doesn't count.
    - The POS header then shows the banner "Offline: N changes not sent" (`role="status"`), which spec 014, AC 21
      handed to this spec. It shows "Back online, sending…" while replaying, and is hidden when the queue is empty.
31. **What can be done offline**, on the order screen already open or the map already loaded:
    - open an order on a table the map shows as free;
    - add a line;
    - change the quantity or note of a draft line;
    - remove a draft line;
    - send the order.

    Everything else is disabled with the hint "Needs a connection": bill, payments, split, close, cancel order, void,
    moving tables, guest count, the kitchen display's status changes, reservations and the queue.
32. **The queue.**
    - Changes are stored in IndexedDB on the device, keyed by tenant id and user id. Each item holds:
      - a client key (UUID);
      - the action name and its validated input;
      - its creation time, attempts and state.
    - The queue survives a reload and a browser restart.
    - Signing out deletes the signed-out user's items, after a confirm that says how many will be lost.
    - Items of another user are never replayed: on a shared tablet the next waiter doesn't send someone else's
      changes.
    - At most 200 items. When the queue is full, the next change is refused with "Too many unsent changes; reconnect
      to continue".
33. **Showing queued changes.**
    - Lines that are queued show on the order screen with a "Not sent" badge (icon and text, never colour alone).
    - A queued "send" shows "Not sent to the kitchen yet" on the order.
    - A table opened offline shows on the map as "Opening…".
34. **Replay.**
    - Starts on the `online` event, then retries every 15 seconds while items remain and the device is online.
    - Runs strictly in creation order, one at a time, through the same Server Actions as online.
      - Every replayable action is idempotent for its client key. `pos_add_line` already takes a `client_key` (POS07
        on a different payload). `pos_open_order` returns the open order of the table. A draft line already removed,
        or an order with nothing left to send, counts as done.
      - Where an action has no idempotency today, 007a adds a `p_client_key` with the same POS07 rule.
    - A line added to an order opened offline refers to it by the open item's client key; replay maps it to the
      server id.
    - After the last item the POS reloads its snapshot, and Realtime takes over.
    - Prices, availability and plan come from the server at replay time.
35. **Conflicts.**
    - When the server refuses an item, it moves to "Needs attention", with the server's message and Retry and Discard.
      This covers an item turned off, an order closed or cancelled on another device, a plan without the POS, a
      deactivated restaurant and a duplicate key.
    - Later items for the same order wait until it is resolved. Items for other orders continue.
    - An expired session pauses the replay and shows "Sign in again to send N changes". The items are kept for the
      same user.
    - Items older than 12 hours are never replayed automatically. They show under "Needs attention" as "Older than 12
      hours".
    - Nothing is dropped silently.
36. **No offline for the guest side or `/manage`.** The guest pages, the queue screen and `/manage` don't queue
    anything. If they are offline, they keep their content and show nothing new (spec 014, AC 21).

### H. Launch notes and CI (007c, 007d)

37. **README "Launch preparation (phase 11)"** covers:
    - the jobs and their `psql` lines;
    - the environment variables: `RATE_LIMIT_SECRET`, `RESEND_API_KEY`, `EMAIL_FROM`, `MAILPIT_URL`,
      `LEGAL_OPERATOR_NAME`, `LEGAL_CONTACT_EMAIL`, and the `SUPABASE_DB_URL` secret;
    - the limits table;
    - what offline does and doesn't do;
    - how to install the POS;
    - the retention summary;
    - what phase 15 must still do, with a pointer to #117.
38. **#117 split.**
    - **Done here:** the CI config check moves from grep to a JSONC parse, so `auth.enable_signup == false` and
      `auth.email.enable_confirmations == true` are checked as values and a commented-out line no longer passes.
    - **Stays in #117 for phase 15:** the hosted Auth settings, Auth SMTP, seed safety (`--include-seed`), and the
      trusted IP header (AC 13). The issue gets a comment saying so.
39. **Launch gates.** The reservations and queue launch gates of specs 004 and 005 (#117) are met by AC 10–13. The
    README says that real tenants may now get the Full plan once phase 15 is done.

## Tests

### pgTAP

- **`029_guest_erasure.test.sql`**
  - **Timing:**
    - a booking 25 hours after `ends_at` is erased; one 23 hours after it is not;
    - a cancelled booking 25 hours after `updated_at` is erased, even when it is for next month;
    - a no-show and a declined booking are erased;
    - a `booked` or `requested` booking nobody closed is erased 25 hours after `ends_at`;
    - a closed queue entry 25 hours after `closed_at`, and a lazily expired waiting entry 25 hours after `expires_at`,
      are erased;
    - a future booking and a waiting entry are untouched.
  - **Initials:** the cases of AC 3, run through `private.initials`.
  - **No personal data left:**
    - nothing remains: the original name, phone, email or note appears nowhere in the erased row's `row_to_json`, in
      its events or in its notifications;
    - the push subscription is null.
  - **Outbox:**
    - notifications 25 hours after creation in a final state are redacted; a `queued` one is not;
    - the notifications of an erased row are redacted in the same run.
  - **Runs:**
    - the second run erases nothing (count 0);
    - each run writes one `maintenance_runs` row whose `counts` holds numbers only;
    - the triggers refuse an update that clears `erased_at` or `redacted_at`.
  - **Guest lookups:** `reservation_lookup` and `queue_live` return `ended` and no personal field for an erased row.
  - **Erase now:**
    - an owner and a manager can erase an ended booking;
    - a future booking is refused (RS012);
    - a waiter or host is refused (42501), and so is tenant B's owner on tenant A's row;
    - each call writes an `erased` event.
  - **Grants:** `anon` and `authenticated` can't execute `erase_guest_data`, `prune_expired_data` or `initials`.
- **`030_rate_limits_maintenance.test.sql`**
  - **`rate_limit_take`:**
    - it allows up to the limit and refuses after, returning the seconds left;
    - a new window starts at 0;
    - two keys or buckets are independent;
    - a key that isn't 32 bytes is refused;
    - only `service_role` can execute it.
  - **`private.rate_limits` and `private.maintenance_runs`:** no client grants.
  - **`prune_expired_data`:** it deletes each kind of old row it covers, keeps the fresh ones, and returns the counts.
  - **Idempotency:** the new `p_client_key` parameters (AC 34) follow the POS07 rule.
- **Existing tests:** 004 and 016 are updated for the relaxed constraints (AC 7), and for the `erased` event value and
  the `ended` lookup state.

### Vitest

- **Rate limiting:**
  - `clientIp`;
  - the HMAC key builder;
  - the `RATE_LIMITS` table shape;
  - every listed action returns `RATE_LIMITED` before its work, with mocks proving no Auth or definer call;
  - the admin re-auth token's `sid` binding.
- **Email adapter:**
  - the request shape;
  - `sent`, `failed` and `held`;
  - the demo is always held;
  - the address and body are never logged.
- **Offline queue** (with fake IndexedDB):
  - ordering and the client-key mapping;
  - the per-user isolation;
  - the 200-item and 12-hour rules;
  - conflict blocking per order;
  - delete on sign-out.
- **Service worker:** the cache policy, run as pure functions, as spec 005 does for `parsePayload`. Nothing is cached
  for HTML, RSC, POST or `no-store`.
- **`legal.ts`:** the operator fallback.

### Playwright (desktop and tablet unless noted)

- **`rate-limits.spec.ts`:**
  - the 11th booking within an hour from one IP shows the message, and another IP still books;
  - the 11th tenant sign-in for one email is refused, even with the right password;
  - forgot password is limited too.
- **`guest-erasure.spec.ts`:**
  - after a booking is erased by a support helper that calls the function, its link shows "This booking has ended"
    and the `.ics` is 404;
  - the staff list shows the initials;
  - a manager uses "Erase guest details" on an ended booking, and a waiter doesn't see the button;
  - the queue link after erasure.
- **`legal.spec.ts`:**
  - `/privacy` and `/terms` render;
  - the public footer, booking form and queue form link to them, on both path and subdomain hosts;
  - the booking email in Mailpit ends with the privacy line (only if AC 18's Mailpit branch exists).
- **`pwa.spec.ts`:**
  - the staff manifest's fields on path and subdomain hosts;
  - the guest manifest returns 404 for an ended token;
  - the service worker is registered on `/pos`;
  - an offline navigation shows `/offline.html`;
  - the iPhone hint, with a Safari iPhone user agent and no standalone mode.
- **`offline-orders.spec.ts`:**
  - **Basic flow:** with `context.setOffline(true)`, open a free table, add two lines and send. The banner shows 4
    changes, and the lines show "Not sent". Going online empties the banner, the kitchen display shows the ticket
    once, and a second replay sends nothing twice.
  - **Conflict:** an item turned off by a manager while the waiter is offline ends in "Needs attention".
  - **Shared tablet:** another user signing in on the same context doesn't replay the first user's items.
- **Maintenance:** run in CI as `psql` steps, not Playwright (AC 16).

## Out of scope

- **Deploy (phase 15):**
  - environments, Vercel, the Supabase cloud projects;
  - the hosted Auth settings and SMTP;
  - secrets per environment, including setting `SUPABASE_DB_URL`;
  - the backup window in the privacy text.
- **Not built here:**
  - SMS or WhatsApp (Q-A non-goal);
  - Stripe;
  - CAPTCHA;
  - automatic email retries;
  - backfilling old `held` rows;
  - Web Push for staff;
  - offline bills, payments, KDS or reservations;
  - starting the POS offline from cold: a page that wasn't open shows `/offline.html`;
  - data export on request (the guest data kept is the visit itself, and erasure covers deletion);
  - a cookie banner (only strictly necessary cookies are used);
  - translations (phase 14).

## Screens and flows

`docs/design/SCREENS.md` has no screen for the legal pages, the offline banner, "Needs attention" or the install hint.
They are built from `components/ui` (Notice, Badge, Card, Modal, Button) and the design README, following the POS
header and order screen layout already built. Nothing in the screens conflicts with this spec.

## Data

| Object | Change | Read by | Written by |
| --- | --- | --- | --- |
| `public.reservations` | `erased_at`; `phone` nullable for erased rows; email-channel check relaxed | as today | definers; `erase_guest_data`, `reservation_erase_guest` |
| `public.queue_entries` | `erased_at`; name kept as initials | as today | definers; `erase_guest_data` |
| `public.queue_entry_secrets` | `push_subscription` cleared at erasure | as today | as above |
| `public.notifications` | `redacted_at`; `recipient` check relaxed; `params` cleared | as today; "Address erased" | `erase_guest_data` |
| `reservation_events` | new action `erased` | as today | `reservation_erase_guest` |
| `private.rate_limits` | new: `bucket`, `key_hash` (32 bytes), `window_start`, `hits` | nobody | `rate_limit_take` (service role), `prune_expired_data` |
| `private.maintenance_runs` | new: `job`, `started_at`, `finished_at`, `counts` | nobody (README query) | the job functions |
| `public.rate_limit_take` | new | service role only | — |
| `private.initials`, `private.erase_guest_data`, `private.prune_expired_data` | new | database owner (psql) | — |
| `public.reservation_erase_guest` | new | owner and manager of the tenant | — |
| `pos_*` replayable actions | a `p_client_key` added where missing (AC 34) | as today | — |

Every new table is outside tenant data (`private`, no `tenant_id`) and has no client grants, which pgTAP 030 proves.
`reset_demo_tenant` is unchanged (AC 9).

New error codes: RS012 (`booking_not_ended`) and the app-level `RATE_LIMITED`. 007a checks the number is free.

New environment variables:
- `RATE_LIMIT_SECRET`, required;
- `RESEND_API_KEY` and `EMAIL_FROM`, optional (Q1);
- `MAILPIT_URL`, local and CI only;
- `LEGAL_OPERATOR_NAME` and `LEGAL_CONTACT_EMAIL`, optional (Q2).

New repository secret: `SUPABASE_DB_URL`, set in phase 15.

## PR split

Each PR stays under 50 files.

- **007a, database (about 14 files):**
  - migrations for erasure, the erase-now function, the outbox redaction, the rate-limit store, the maintenance
    jobs and runs, and the `p_client_key` additions;
  - pgTAP 029 and 030, plus the updates to 004 and 016;
  - `db.types.ts`, shared Zod schemas, `RATE_LIMITS`, and the error codes.
- **007b, rate limiting (about 35 files):**
  - `lib/rate-limit`, `clientIp`, and the limit check in every action of AC 10;
  - the admin `sid` binding;
  - ADR 0021 and the CLAUDE.md service-role line;
  - the e2e `x-real-ip` support and `rate-limits.spec.ts`;
  - CI and `.env.example` values.
- **007c, email, legal, erasure in the app, workflow (about 35 files):**
  - the email adapter;
  - the privacy line in messages;
  - `/privacy`, `/terms` and the form wording;
  - the "This booking has ended" and queue pages;
  - "Erase guest details" and "Address erased";
  - `maintenance.yml` and the `ci.yml` `psql` steps;
  - the JSONC config check;
  - ADR 0022 (scheduled jobs and erasure);
  - `guest-erasure.spec.ts` and `legal.spec.ts`.
- **007d, PWA and offline (about 40 files):**
  - the manifests, icons, the service worker caching and `/offline.html`;
  - the install entries;
  - the iPhone hint;
  - the offline queue, banner, badges and "Needs attention";
  - ADR 0023 (offline queue and service-worker caching);
  - `pwa.spec.ts` and `offline-orders.spec.ts`;
  - the README launch section and the ROADMAP row.

007b, 007c and 007d depend only on 007a and can run in parallel. 007d merges last because it carries the ROADMAP row.

**Reviews:**
- code-reviewer on all four;
- security-reviewer on 007a, 007b and 007c, because they touch SQL, auth, the service role, public forms and personal
  data;
- security-reviewer also on 007d's service worker caching.

## Notes for later

- **Phase 15:**
  - sets `SUPABASE_DB_URL` per environment and fills the backup window in `/privacy`;
  - points Auth SMTP at the provider;
  - confirms the platform overwrites `x-real-ip` and `x-forwarded-for`.
- **Phase 14** translates `lib/copy/legal.ts` and the email footer.
- If abuse grows past the IP limits, a CAPTCHA can be added to the booking and queue forms. It would be a new
  dependency, behind the same limiter check.

## Open questions

- **Q1. Email provider (Q-D left it unnamed).**
  - Recommended: Resend, called through its HTTP API with `fetch`, so no new package is needed.
  - Its SMTP serves Supabase Auth in phase 15.
  - Any provider with an HTTP send API fits the same adapter.
- **Q2. Operator identity on the legal pages.**
  - Which name and privacy contact email should `/privacy` and `/terms` show, and does the owner want the texts
    reviewed by a lawyer before real tenants?
  - Recommended: the pages read `LEGAL_OPERATOR_NAME` and `LEGAL_CONTACT_EMAIL`, which are set in phase 15, and show
    "the platform operator" until then.
  - The owner approves the wording in the 007c PR. A legal review stays an item in #117 before the first real tenant.
