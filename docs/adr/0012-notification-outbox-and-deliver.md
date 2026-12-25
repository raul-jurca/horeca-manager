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
