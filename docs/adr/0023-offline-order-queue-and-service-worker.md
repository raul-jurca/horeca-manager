# 0023. The offline order queue lives in IndexedDB, and the service worker caches only static files

- Status: Accepted
- Date: 2026-12-26

## Context

Spec 007 (phase 11) lets a waiter keep taking orders when the restaurant's Wi-Fi drops: open a
table, add, change and remove lines, and send the order. Everything is sent when the connection is
back. It also installs the POS as an app and sends iPhone guests to the Home Screen so Web Push
works.

Two things can go wrong. A service worker sits at `/` and sees every request of the origin, public
menu pages included, so a careless cache could keep a guest's page, or an authenticated staff page
on a shared tablet, longer than it should. And a queue that replays on its own can send the wrong
person's changes, send the same change twice, or hide a conflict.

## Decision

**Storage.** Items are plain data in IndexedDB (database `hm-offline`, store `queue`), written with
the browser's own API. Each item holds a client key (UUID), the action name, its validated input,
the table, the order it belongs to, its times, its attempts and its state. Each item is indexed by
`[tenantId, userId]`, so a read, a clear and a count are always for one person on one restaurant.
`localStorage` is too small and synchronous, and a library such as `idb` would add a dependency for
fewer than a hundred lines of code. The queue holds at most 200 items, for at most 12 hours.

**Only five actions are queued:** `openOrder`, `addLine`, `editLine`, `removeLine` and `sendOrder`.
Bill, payment, split, cancel, void, moving tables, guest count, reservations and the queue need a
connection and are disabled with "Needs a connection". `/manage` and the guest pages never queue.

**Replay.**

- It runs on the `online` event, then every 15 seconds while items remain.
- It runs strictly in creation order, inside `navigator.locks.request('pos-replay:<tenant>:<user>')`,
  so two tabs of the same user never replay at once. Without `navigator.locks` (old browsers) a
  per-page flag is used, which is weaker: two tabs could replay together, and the server's
  idempotency below is then what keeps the data right.
- An item stores the **name** of its action, never a Server Action id. Ids change between
  deployments, so the replay looks the name up in a registry (`lib/offline/pos-ops.ts`) compiled
  into the current bundle.
- Each action is idempotent on the server. `addLine` reuses the item's key as `p_client_key`.
  `editLine` sets absolute values. `removeLine` of a line that is gone is done. `sendOrder` reads
  the order's current version at replay time (and retries once on `stale_version`), and an order
  with nothing to send is done. `openOrder` carries `p_client_key`, stored on `orders.client_key`:
  the same key returns the same order, and a different open order on the table raises POS17
  `table_opened_elsewhere`.
- An order that does not exist yet is referred to as `key:<open item key>`. When its open item is
  replayed, the items that depend on it are rewritten to the real order id before the open item is
  deleted, so a crash in between replays the open item with the same key.
- Prices, availability and plan are never stored. The server decides them at replay time.

**Conflicts are never silent.** A refused item becomes "Needs attention" with the server's message,
Retry and Discard. Later items of the same order wait, items of other orders go on. A table opened
elsewhere offers "Add to that order" or "Discard" (with a confirm that counts the items). An expired
session pauses the replay ("Sign in again to send N changes") and keeps the items. An item older
than 12 hours is never sent on its own.

**Shared tablets.** Items belong to a user. Another user on the same device neither sees nor sends
them. Signing out asks first, with the count, and then deletes that user's items.

**Service worker.** `public/sw.js` keeps spec 005's push code and adds a fetch handler, with a pure
function `decideRequest(method, url, origin, mode)` (Vitest-tested, including a public path):

| Request | Decision |
| --- | --- |
| `GET /_next/static/*`, `/icons/*`, `/offline.html` | cache-first (`hm-static-v1`, at most 300 entries) |
| a navigation under a tenant's `/pos` or `/manage`, or `/queue/<token>`, path or subdomain form | network, and `/offline.html` if the network fails |
| everything else: public pages, RSC payloads, Server Actions, API and Supabase calls, any non-GET | passed through untouched (no `respondWith`) |

A response is stored only if it is a plain 200 without `Cache-Control: no-store`, so a deactivated
tenant's 503 is never kept. Nothing that is HTML or data is cached, so a page behind a sign-in can't
outlive the sign-out. The worker is registered only in production builds, and only from the POS,
`/manage` and the queue live page.

**Manifests.** Staff: `/r/<tenant>/manifest.webmanifest` (and `/manifest.webmanifest` on the
subdomain), start URL the POS, colours imported from `docs/design/tokens.json` at build time.
Guest: one per queue token, `no-store` and `noindex`, 404 once the place is gone. The proxy lets
both paths reach the route for a deactivated restaurant, which then answers 404 instead of 503.

## Alternatives considered

- **Background Sync or Workbox.** Rejected. Background Sync is not in Safari, and the queue must run
  with the app open anyway to show "Needs attention". Workbox is a dependency for a cache policy of
  three lines.
- **Cache HTML for a real offline start.** Rejected. It is the exact case that leaks pages after a
  sign-out. A cold offline start is out of scope: the table is loaded online first.
- **Queue every action.** Rejected. Payments and closing an order need the server's answer.
- **Last write wins on a table opened twice.** Rejected. Two waiters would be merged without
  knowing it. The waiter chooses.

## Consequences

- A change a waiter queues while a replay is running is refused for a moment ("Sending changes. Try
  again in a moment.") when it would edit a queued line the replay is about to send.
- A queue is per browser profile. Another device never sees it, and clearing site data loses it.
  The sign-out confirm says so.
- The 12-hour limit and the 200-item limit are constants in `lib/offline/types.ts`.
- `fake-indexeddb` is a dev dependency, so Vitest runs the real store code.
