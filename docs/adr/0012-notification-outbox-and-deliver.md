# 0012. The notification outbox and `deliver` (service role)

- Status: Accepted
- Date: 2026-12-25

## Context

Spec 004 (reservations) sends guests a message when a booking is confirmed, requested, declined,
changed or cancelled. A failed message must never block or roll back the booking, there is no
worker or cron on the Hobby plan, and the demo must never send anything. Spec 005 (queue) reuses
the same outbox. Q-Q (2026-12-25) decided the shape; this records it and the service-role use it
needs. It sits next to [ADR 0011](0011-service-role-for-admin-functions.md), which is the other
user-triggered service-role use.

## Decision

- **The database writes the outbox, the app sends.** The definer function that commits a
  booking change inserts the `notifications` rows in the same transaction and returns their ids
  (`reservation_write_result.notification_ids`, `notification_ids` of the guest create). A row is
  `queued`.
- **Template and params, not a body.** A row stores `template` and `params` (a decline or cancel
  reason, `change`, `previous_starts_at`). The text is rendered at send time by
  `lib/notifications/templates.ts` from the template, the params and the reservation row, which
  `deliver` reads with explicit columns (never `manage_token_hash`). So the SQL holds no copy of
  the guest's name or note, and a wording change needs no migration. This replaces "rendered
  text" in the spec's Data table with "rendered at send time". The guest's name and note are
  stripped of control characters, truncated, and HTML-escaped in the HTML body.
- **The private link only in a guest create.** The raw manage token exists only inside
  `reservation_create_guest`. The create action passes the link to `deliver` in memory
  (`deliver(ids, { links })`), so only that message carries it. Staff-triggered messages
  (confirm, decline, change, cancel) carry the booking details and the restaurant's phone, no
  link. The token is never stored, logged or put in a notification row.
- **`deliver(ids, opts)` is the one service-role use here.** It is `server-only`, builds the
  service client per call, and is called by Server Actions through `after()` from `next/server`,
  so the user gets no delay and there is no worker. It sends only the ids it is given.
  - **Claim.** A row is claimed with a conditional update: `status = 'sending'`,
    `attempts = attempts + 1` where `id` matches, `status = 'queued'` and `attempts` is the value
    just read, returning the id. PostgREST cannot increment a column, so the read value is part
    of the condition. Two concurrent or repeated calls cannot both win a row, so a row is never
    sent twice. A trigger on `notifications` (E1) also forbids moving `sent` back.
  - **Columns.** It writes only `status`, `attempts`, `last_error` and `sent_at`. The service
    role has a column grant for exactly those four on `notifications`, select on the outbox, and a
    column-limited select on `reservations`; it cannot write anything else.
  - **Adapters.** Per row, after the claim:
    - a tenant with `is_demo` is put back to `held` **before any adapter is chosen**, whatever
      the channel (a held row can be moved back to `queued` by the trigger's rules, so the demo
      guarantee does not rest on adapter selection);
    - `phone` is a logged stub (template id and reservation id only, never the number or text),
      then `held`;
    - `email` has no provider until phase 10 (Q-D): it logs and `held`.
  - **Failures.** It never throws (it runs in `after()`); an exception is a `failed` row with a
    truncated `last_error`. There are no automatic retries. Failed and held rows show under
    "Messages" on `/pos/reservations`, and a `queued` or `sending` row older than 5 minutes is
    shown as failed (a `deliver` that died after its claim). The phase 10 job may retry.
  - **Ids stay on the server.** `notification_ids` are never returned to the browser.
- **"Message not sent. Call the guest."** The action decides before it responds, by
  `messageWillBeHeld({ isDemo, channel })` (`lib/notifications/policy.ts`): true for the demo,
  the phone channel, or email without a provider (`EMAIL_PROVIDER_CONFIGURED`, false today, so
  always true). Phase 10 flips that one constant and the decision follows. The same constant
  drives the email adapter.
- **A narrower rule, not a reversal.** CLAUDE.md allows the service role for jobs that truly
  need it. This adds one use a user triggers: delivering the rows an action just committed. The
  ids come from the database function's return value, not from the client.

## Alternatives considered

- **Render the body in SQL.** Rejected: it copies the guest's name and note into a second table
  and ties wording to migrations.
- **Let the user's session update the outbox.** Rejected: it lets a staff member (or a stolen
  session) mark rows `sent` or rewrite recipients through the REST API. The service role with a
  four-column grant is narrower.
- **A cron worker or a queue.** Rejected for now: no infrastructure on Hobby, and `after()` is
  enough for a handful of messages per booking. The outbox keeps the door open.
- **A `select … for update skip locked` claim.** Would need an RPC. The conditional update is
  equivalent for a single row and needs no new function.

## Consequences

- A guest or staff action never waits for a message, and a provider outage cannot fail a booking.
- `after()` work is best effort: if the instance dies, the row stays `queued` and surfaces as
  failed after 5 minutes.
- The service role key is on one more request path. A bug in `deliver` could change the status
  of any outbox row it is handed, never other columns or tables. A reviewer checks that its
  input is only ids from a database function's result.
- A row left in `sending` by a crash is never retried automatically: the status trigger does not allow `sending` to `queued`, which is what keeps "never send twice". It shows as failed after 5 minutes and staff call the guest.
- Spec 005 reuses the outbox: add templates and a link policy; the claim and adapters stay.

## Queue push (spec 005, added 2026-12-25)

The queue adds one channel, `push` (Web Push), to the same outbox and the same `deliver`. The claim, the
four-column write grant and "never throws" are unchanged.

- **The row.** A queue call inserts a `notifications` row with `channel = 'push'`, `template = 'queue_called'`,
  `queue_entry_id` set (and `reservation_id` null) and `params {table_label}`. It stores no endpoint. The call only
  queues it when the guest has a subscription.
- **The subscription stays in `queue_entry_secrets`.** `deliver` reads `entry_id, tenant_id, push_subscription`
  with the service role (the only select grant on that table; the token hash is not granted) and checks that the
  secret's tenant is the row's tenant. A missing subscription, or missing VAPID keys, makes the row `held`
  (logged without the endpoint or the keys), never an error.
- **SSRF.** Before sending, `deliver` checks the endpoint again with `isAllowedPushEndpoint` and the key shapes
  (`isValidP256dh`, `isValidAuth`) from `packages/shared`, not trusting the subscribe function. A failure is
  `failed` ("subscription not allowed") and nothing is sent. `web-push` uses `https.request`, which follows no
  redirects, with a 5 s timeout, so a 3xx or a slow host is a failure.
- **Gone.** A 404 or 410 calls the definer function `queue_clear_push_subscription(entry_id)` (the service role
  may execute only that, and select the subscription) and fails the row. Other failures keep the subscription.
- **Payload.** `{ title, body, url }`, rendered at send time by `lib/notifications/push-payload.ts` from the
  template, the params and the restaurant's name ("Your table at <restaurant> is ready", the table label when the
  call named one). The raw token is not stored, so the notification cannot carry the live link: `url` is the
  restaurant's queue page, and the service worker focuses an open queue page first. The text is stripped of control
  characters and truncated.
- **VAPID.** `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` and `VAPID_SUBJECT` are optional server vars, read in one
  place (`lib/notifications/vapid.ts`). `getPushConfig()` returns `{ enabled, publicKey }` for a Server Component
  to pass down as a prop; it is `enabled: false` unless all three are set, and the private key never leaves the
  adapter.
- **The demo.** The rule "a demo tenant's rows are `held` before any adapter" now has one exception, channel
  `push`: it reaches only the visitor's own browser (they subscribed on their own device). Email and phone rows of
  the demo stay `held`, and a demo push row without VAPID keys is `held` too.
- **Service role.** This is the same use as above (delivering the rows an action just committed, from ids a
  database function returned), in the same `server-only` file. The new reads are one column set of
  `queue_entry_secrets` and one `execute`; nothing else widens. CLAUDE.md's service-role line names the seed and
  the nightly reset; ADR 0011 and this ADR are the two user-triggered additions to that list.
- **Dependency.** `web-push` (VAPID signing and payload encryption), listed in `serverExternalPackages` because it
  is a Node-only package.
