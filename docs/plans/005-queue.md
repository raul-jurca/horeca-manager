# Plan 005: queue (phase 8)

Spec: `docs/specs/005-queue.md` (approved 2026-12-25; Q-B on its recommended default).
Integration branch: `feat/005-queue`. Each part goes to `main` as its own PR of at most 50
files.

## Delivery
1. **Part 1, database and domain** (Q1, Q2, in parallel).
   - Q1, the database:
     - the queue tables and the secrets table;
     - the definer functions, including `queue_eta_inputs` and Seat with the lock order;
     - lazy expiry, RLS, Realtime, the `notifications` change;
     - the demo seed and reset, and pgTAP.
   - Q2, the pure logic: the ETA function, server-time handling, and the endpoint allowlist
     and key validators in shared.
2. **Part 2, server** (Q3).
   - Loaders and actions, the `deliver` push path with `web-push`, `/sw.js`, the anon polling
     client helper, and the headers on the live page.
3. **Part 3, guest UI** (Q4). The public card, join, the live page and the public TV screen.
4. **Part 4, staff UI** (Q5). `/pos/queue`: the list, add walk-in with a tracking QR, call,
   seat, no-show, remove, reorder, the settings form, and live updates.
5. **Part 5, e2e and docs** (Q6, Q7).

## Decisions (U)
- **U1. One estimate.** `lib/domain/queue/eta.ts` is the only place an estimate is computed.
  - Its input is the output of `queue_eta_inputs` (tables with capacity, area and `free_at`;
    waiting entries with party, area and position; `avg_turn_minutes`; `server_now`).
  - The server uses it for the first render. Polling clients run the same function in the
    browser, with server time plus elapsed `performance.now()`.
- **U2. Locks.** Taken in this order: the queue lock
  (`hashtextextended('queue:' || tenant_id, 0)`), then the reservations lock, then
  `pos_open_order`'s counter lock. Seat is one definer function. Write the rule in a SQL
  comment block, plus a pgTAP test that Seat and a concurrent reservation write don't
  deadlock.
- **U3. Secrets.** `queue_entry_secrets` has RLS on and no policies, and `deliver` reads it with
  the service role.
  - **Privileges.** The service role may select `push_subscription` and delete the row, and
    nothing else.
  - **Deletion.** The subscription is deleted when the entry closes (inside the closing
    writer).
- **U4. Endpoint allowlist.**
  - The allowlist and the `p256dh`/`auth` validators live in `packages/shared`, used by
    `deliver`.
  - SQL has its own copy, with a parity test.
- **U5. Polling.**
  - `lib/queue/poll.ts` is a client hook over the anon Supabase client's `rpc`. It pauses while
    hidden, refreshes on focus or visibility, and backs off to 30 s.
  - The live page polls every 10 s and the TV every 5 s.
- **U6. Web Push.**
  - The dependency is `web-push`. The VAPID vars are optional, and push is off without them.
  - The public key is passed to the client as a prop from a Server Component.
  - `/sw.js` is served from `apps/web/public/sw.js` and handles only `push` and
    `notificationclick`.
- **U7. Demo expiry.** For `is_demo` tenants only, joining is allowed outside hours, and an
  entry expires 30 minutes after joining or when its row ends, whichever is first. Reads report
  it, and writers persist it.

## Tasks
- **Q1 · db-architect.**
  - The migrations.
  - pgTAP `016_queue`: isolation, kitchen invisibility, secrets unreadable, public field sets
    (never a phone), limits, locks and the deadlock check, read-only expiry, demo reset.
  - Shared schemas and error codes.
- **Q2 · backend.**
  - `lib/domain/queue/eta.ts`, plus `server-clock.ts`.
  - The shared allowlist and validators.
  - A case table for pgTAP parity.
- **Q3 · backend.**
  - Actions (join, leave, subscribe, staff add, call, seat, no-show, remove, move, settings)
    and loaders.
  - The `deliver` push adapter, `sw.js` and the polling hook.
  - Headers on the live page and plan gates (the live page needs no feature).
- **Q4 · frontend.** Design screens 22, 23 and 24 and the public card.
- **Q5 · frontend.** Design screens 09 and M10, and the tracking QR (reuse the QR component from
  spec 002).
- **Q6 · qa.** Playwright per spec AC 14, plus "Notify me hidden without keys".
- **Q7 · docs-writer.** README, ROADMAP (phase 8 done), and the VAPID setup for launch (#117).

## Risks
- **Polling load on the hosted plan.** The intervals are measured in Q6, and the numbers go in
  #117.
- **iOS push** needs an installed web app (phase 10).
- **PR size.** Q1 and Q3 may each need two PRs.

## Decisions taken during implementation
- **U8. A booked table stays busy until its booking ends.** Spec AC 1 says a booked table
  "counts as busy from that reservation's start". The reservation occupies the table until its
  end, so `queue_eta_inputs` gives that table the latest `ends_at` among booked reservations
  starting within `avg_turn_minutes`, as its `free_at`. "Computed from spec 004's booked starts"
  in AC 1 means the booking window, start to end. (Tech lead, 2026-12-25.)
- **U9. A queue seat marks its table.** A table that the queue seated within the last
  `avg_turn_minutes` counts as occupied until an order on it closes, so a host's Seat (which
  opens no order) is not offered twice. Its `free_at` is the seat time plus `avg_turn_minutes`.
  (Tech lead, 2026-12-25.)
- **U10. Ties between tables.** When tables are free at the same time, the smallest goes
  first: `queue_eta_inputs` orders tables by capacity, then id. (Tech lead, 2026-12-25.)
