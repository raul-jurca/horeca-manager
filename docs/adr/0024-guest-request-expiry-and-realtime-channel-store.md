# 0024. Guest request expiry is computed on read, and one Realtime subscriber per tab feeds the /pos screens

- Status: Accepted
- Date: 2026-12-26

## Context

Spec 008 limits every guest request in time. An open request expires 30 minutes after it was made. A taken
request closes as done 60 minutes after it was taken (AC 20). A guest creates the request without a login, so
nothing touches the row when the time passes.

The staff inbox listens to the private Realtime topic `tenant:<id>:requests`. A Supabase client hands out one
channel per topic name, so two components that each subscribe to the same topic in one tab would share one
channel. The nav badge, the inbox and the table map all need the requests signal. The inbox also needs the
`orders` topic, for orders that are ready at the pass.

## Decision

**(a) Expiry is computed, not scheduled.**

- `private.guest_request_state(status, created_at, taken_at, now)` returns the effective state of a request.
  The open clock is `created_at`, or the time the request went back to open after a hand-off (`reopened_at`).
- `guest_request_status` and `requests_inbox` apply it. Both stay `stable`, and the anonymous read writes nothing.
- The write functions persist the stale rows of their own table under the table lock (AC 28).
  `private.prune_expired_data` persists them before it deletes.
- No job runs at the expiry time, and nothing is broadcast when a request expires. The inbox hides a row on a
  timer once its `expires_at` passes. The guest page returns to its first state on its next poll.
- The clock is the database clock (`now()`). A device clock does not change when a request expires.

**(b) One subscriber per tab.** `RequestsLive` (`apps/web/components/requests/RequestsLive.tsx`) is the only
subscriber to `tenant:<id>:requests` on a /pos page. It keeps the open count and the connection status in
module-level state. The nav badge, the inbox and the table map read that state. The `orders` signal reaches it
through the tab-local event in `apps/web/lib/realtime/channel.ts` (`emitTenantChange` and `onTenantChange`):
`useTenantChannel` emits it after each debounced broadcast. The event is a `window` event, so it does not
leave the tab.

## Alternatives considered

- **A scheduled job that expires rows.** Rejected. A 30-minute limit needs a writer that runs every few
  minutes. The hourly maintenance job is too slow, and a new job would add a workflow to operate.
- **A broadcast when a row expires.** Rejected. Something would have to write the row at that moment, which is
  the scheduled job again. The guest page polls anyway.
- **Persist the state on every read.** Rejected. The anonymous read must stay `stable` and write nothing.
- **Subscribe to the topic in each component.** Rejected. The components would share one channel object for the
  same topic name, and each would manage its lifecycle.
- **React context for the shared state.** Rejected. `RequestsLive` is a renderless sibling in the /pos layout,
  which keeps the layout's element tree flat. A context would need a provider around the layout.
- **A client state library.** Rejected. It would add a dependency for one count and one status.

## Consequences

- A stale row stays in the table until the next write for its table or the nightly prune. Readers are still
  correct, because they apply the helper. Any new read of `guest_requests` must apply `guest_request_state`
  too, or it will show expired rows as open.
- The inbox can show a row for a short time after its limit passes, until the timer hides it. The hiding happens
  in the client, so it depends on the client running the timer.
- The module-level state lives in one tab and exists only in the browser. `RequestsLive` resets it when /pos
  unmounts, and tests reset it with `resetRequestsLive()`. Only the /pos layout mounts it, because a second mount
  in the same tab would open a second subscription.
- The tab-local event reaches a listener only while the hook that emits it is mounted. A listener on a topic
  whose owner is not on the page receives nothing.
