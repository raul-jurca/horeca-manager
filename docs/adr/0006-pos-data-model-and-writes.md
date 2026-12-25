# 0006. POS data model and writes

- Status: Accepted
- Date: 2026-12-25

## Context

The POS (spec 003) takes orders on tablets. Kitchen and bar displays and other
tablets must see a change within seconds. Several devices can act on one order at
the same time. A retry after a lost reply must not add a line twice or take a payment
twice. Roles differ: a host reads only, and only owners and managers void. Orders and
payments are records of money, so their history must stay.

## Decision

**Tables** (`supabase/migrations/20261224000000_pos.sql`, amended by
`20261225000000_order_numbers_display_names.sql`):

- Three tables: `orders`, `order_lines` and `payments`. Each has `tenant_id`, composite
  foreign keys to its tenant-scoped parents, and RLS. Members can read. No policy and
  no grant lets a client insert, update or delete.
- Foreign keys never cascade. They use `restrict`. A deleted menu item sets only
  `order_lines.menu_item_id` to null. The line keeps its name, price and station.
- A line copies the name, price, currency and station from the menu in the same
  transaction. Only draft lines can be deleted.

**Writes are functions only.**

- Every write is a `security definer` function with `search_path = ''`. Each is named
  `pos_*`, plus `set_menu_item_available`. `authenticated` may execute them. `anon` and
  `public` may not. Helpers live in the `private` schema and clients cannot run them.
- Each function calls `private.has_role` on the tenant it is given, locks the order row
  with `for update`, then checks the status and the transition. A tenant id that does
  not match a row returns not found.
- Roles: owner, manager and waiter write. Owner and manager void. The host writes
  nothing. The sold-out switch (`set_menu_item_available`) changes only `available`.

**Two concurrency rules.**

- Order-level changes pass the order's `version`: guest count, bill requested, send,
  cancel and close. A stale version fails with POS01. Each change bumps the version.
- Line and payment changes pass no version. They rely on the row lock and on
  `client_key`, and they still bump the version.
- Station moves (Start, Ready, Served, Handed over) check only the line's own status.
  They do not bump the version, so a kitchen update never makes a waiter's screen stale.

**Idempotency.** `client_key` (uuid) is unique per tenant on `order_lines` and
`payments`. The same key with the same payload returns the original row. The same key
with a different payload fails with POS07. Opening an order is idempotent through the
partial unique index on open orders.

**Order numbers.** `private.order_counters` holds the last number per tenant. A
`before insert` trigger on `orders` takes the next number. `pos_open_order` locks the
counter row first, then looks for an open order, and only then inserts. Returning an
existing order never uses a number, and a number is never reused.

**Table state** is not stored. The app derives it (`lib/domain/table-state.ts`) from the
open order, `bill_requested_at` and the line statuses. The precedence is Attention >
Bill > Seated > Free.

**Close, cancel and bump.** Close and cancel are idempotent on an order that is already
closed or cancelled. Bump (Handed over) is allowed on a closed order, so a table closed
before the kitchen bumped can still clear.

**Realtime.** Triggers on the three tables call `realtime.send` on the private topic
`tenant:<tenantId>:orders`. The trigger builds the payload from a fixed list of keys:
ids, status, version, order number, station, send batch and timestamps. It never
carries notes, names, amounts or void reasons. RLS on `realtime.messages` lets members
of the topic's tenant read. The regex check on the topic runs before the uuid cast.
There is no insert policy. Clients treat each message as a reload signal. They reload
the snapshot when they subscribe and when they reconnect, and they never change totals
from the payload.

**Display names.** `tenant_members.display_name` is 1 to 60 characters. A trigger fills
it from the email's local part, or "Member". Clients cannot write it.

**Error contract.** A failing function raises with a fixed message and a SQLSTATE.
The message is the code name. `mapPosError` (`apps/web/lib/pos/errors.ts`) maps the
name to a message for the screen. Anything else becomes `internal`, so raw database
text never reaches the UI. `POS_ERROR_CODES` in `packages/shared` mirrors the table.

| Name                 | SQLSTATE | Meaning                                                  |
| -------------------- | -------- | -------------------------------------------------------- |
| forbidden            | 42501    | the caller lacks the role on that tenant                 |
| invalid_input        | 22023    | an argument is out of range or malformed                 |
| stale_version        | POS01    | the order changed since the screen was read              |
| invalid_transition   | POS02    | the status change is not allowed                         |
| void_payment_first   | POS03    | the void would drop the total below the amount paid      |
| overpayment          | POS04    | the amount is above the remaining balance                |
| cannot_close         | POS05    | drafts, unserved lines or a balance remain               |
| cannot_cancel        | POS06    | the order has sent lines or non-voided payments          |
| idempotency_conflict | POS07    | the client key was used with a different payload         |
| unavailable_item     | POS08    | the menu item is sold out                                |
| order_not_open       | POS09    | the order is closed or cancelled                         |
| not_found            | POS10    | no row with that id in that tenant                       |

## Alternatives considered

- **Direct table writes with RLS policies.** Policies cannot express the transition,
  version and balance rules together. They would also let a client set columns such as
  `unit_price_minor`. Rejected.
- **Several client queries in a row.** PostgREST calls do not share a transaction, so
  two devices could interleave between them. Rejected.
- **A version on every write.** Kitchen moves would make waiter screens stale. Rejected:
  only order-level changes carry a version (spec 003, AC 13).
- **Row locks and client keys only, with no version.** Guest count and close would act
  on a screen that is out of date. Rejected for those changes.
- **A sequence for order numbers.** A sequence is global, so numbers would not count per
  restaurant. Rejected.
- **Postgres Changes instead of Broadcast.** It works per table, not per tenant topic,
  and it sends whole rows. Rejected.
- **Broadcast with whole rows.** The payload would carry notes and names, and a column
  added later would leak too. Rejected. The key list is a whitelist.
- **Soft deletes and cascades for later deletes.** Order history must survive. Rejected.
- **A stored table state.** It would need updating on every line and payment write.
  Rejected. It is derived instead.

## Consequences

- Each new write needs a function, its grants, a pgTAP test for the role and tenant
  rules, and a Server Action that calls it through `runPosAction`.
- Callers keep the version they last read. After POS01 they refresh. Each intent gets
  one `client_key`, reused on a retry.
- Each function runs with the owner's rights. A missing role or tenant check would be a
  security hole. The pgTAP role tests and the security review are the guard.
- Opening orders in one restaurant is serialised by the counter lock. Opens are short,
  so this is acceptable at restaurant scale.
- Realtime is a hint, not the record. A missed message is repaired by the reload on
  reconnect.
- The trigger's key list must change with the schema. A new column is not broadcast
  until it is added to the list.
- The phase 7 nightly reset must restore `private.order_counters` together with the
  orders.
- On a hosted Supabase project, Realtime "Allow public access" must be off
  (README, production notes).

## 2026-12-25: payments, splits and closed-order money

Spec 003 amendments 4 and 5 add payments by item, equal splits, tips and the money
format. This section records how they fit the rules above. The rules above still hold.

**Decision**

- **Payments.** `payments` gets `kind` (`amount`, `items` or `equal_part`) and `tip_minor`.
  `payment_lines` has one row per line and number of units that an items payment pays.
- **Server-computed amounts.** The server computes an items payment from the stored unit
  prices. For an equal part, the client sends the amount it showed, and the server rejects
  it (`part_amount_changed`) if its own figure differs. A tip is stored as received. It
  never changes the balance, and the server never recomputes it.
- **Split state on the order.** `orders` gets `split_parts`, `split_base_minor` and
  `split_seq`. A split is stored, not kept on the screen. A partial unique index allows
  one payment per part of the current `split_seq`. A payment for an earlier `split_seq`
  fails and is never applied to the new split.
- **Self-clear rule.** A split clears in the same transaction as the event that breaks it,
  and the version is bumped. That covers a balance of 0 with unpaid parts, a balance smaller
  than the unpaid parts, and every part paid with a balance left (for example after a
  line is sent). Send, void line, void payment and record payment all apply it.
- **Closed-order money (variant C).** Payments and `payment_lines` of a closed or cancelled
  order are readable only by owners and managers. The check is `private.order_is_open`,
  a definer helper, so it does not depend on the caller's own read access to `orders`.
  Payments of open orders stay readable by every member with `pos`, because the bill needs
  them. `orders` and `order_lines` stay readable by members with `pos` or `kds`, so the
  kitchen Recall still works.

**Remaining limit.** Waiters and hosts can still read the contents of past orders through
the API. That includes the lines, the notes, the unit prices and the names, so the totals
of closed orders can be worked out. Variant C protects the payments only. Accepted for
phase 3. A later change could move closed orders to a separate read path.

**Replayed `client_key`.** A repeated `client_key` with the same payload returns the stored
payment, as the idempotency rule above says. If that payment was voided later, the replay returns it with
`voided_at` set, and it does not count as paid. This can show a closed payment to a
member who already knows the key and the payload. Accepted as low risk: no money moves,
and the caller already has the data.

**Consequences**

- The split and payment rules are guarded by the Vitest tests of `lib/domain/bill.ts` and
  by the pgTAP tests of the payment functions (spec 003 amendment 4, AC 14 and 15). A change
  to a rule changes both.
- The demo reset function also clears `payment_lines` and restores the money format
  (migration `20261227000000_split_payments_money_format.sql`).
