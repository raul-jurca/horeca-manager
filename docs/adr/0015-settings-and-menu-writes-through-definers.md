# 0015. Settings and menu writes only through definer functions; used items are archived

- Status: Accepted
- Date: 2026-12-25

## Context

Spec 006 (AC 6, 7, 9, 10 and 21, the Q-W and Q-X decisions) adds the owner's settings and the
menu admin. The rules for these writes span rows and tables. The timezone cannot change while
an order is open or a booking or queue entry is live (MG008). Opening hours must not overlap,
across midnight and Sunday to Monday, and are validated once for the whole week (MG001). A
manager may set the star but not the price. The demo's profile text is read-only (Q-Y). The
country is typed in the tenant's format. Each rule needs the role, the feature `menu_admin` and
the tenant id checked on the server, never taken from the client.

Order lines reference menu items with a foreign key (`pos` migration). A closed bill and the stats
read the line, so an item with history cannot be removed without changing that history.

## Decision

- **Definers only.** The `authenticated` role has no insert, update or delete on
  `menu_categories`, `menu_items` and `opening_hours`, and no update on `tenants`. The owner
  write policies for these tables are dropped. Every write is a `security definer` function with
  `search_path = ''`: `manage_update_profile`, `set_tenant_money_display`, `manage_replace_hours`,
  and the category and item writers. Each checks the session, the role (owner or manager), the
  feature and the tenant from the row. The POS sold-out switch (`set_menu_item_available`) stays
  a definer for owner, manager, host and waiter, but not kitchen.
- **Reads stay with RLS.** Select policies remain. Archived items are hidden from `anon` and
  `authenticated` by the select policy itself, so no public loader can show one by mistake.
  Definers bypass RLS and filter archived rows themselves.
- **Archive, do not delete, used items.** `manage_delete_item` sets `archived_at` when any order
  line references the item, and deletes the row otherwise. Archived items cannot be restored in
  this phase. `pos_add_line` refuses an archived item.
- **Hours are validated in one call.** `manage_replace_hours` deletes the week, inserts it, then
  runs the overlap check once. A failed check rolls back the whole save.

## Alternatives considered

- **Table grants and RLS write policies per role.** Rejected. The rules above need the other
  tables (open orders, bookings, queue entries) and the week as a whole. A policy cannot express
  them without repeating the checks in each policy, and one missed policy would open a write.
- **Column-level grants on `tenants` and the menu.** Rejected. The timezone rule and the demo
  profile rule would still sit outside the grant. One definer per action keeps each rule in one
  place.
- **Hard delete for every item.** Rejected. The order line keeps a foreign key to the item, so the
  delete would have to cut the link or change closed bills and stats. Archiving keeps the history
  and hides the item.
- **Soft delete (archive) for every item and category.** Rejected for categories. A category with
  live items is refused (MG002), and an empty one has no history to keep, so it is deleted.

## Consequences

- Every new settings or menu write needs a definer, its grant, and a pgTAP test that a direct
  write from each role fails with 42501. The hardening test covers the current tables.
- The PR that adds a writer lists the direct writes it removed from `apps/web` and `e2e/`.
- An archived item stays in the database. The demo reset restores archived items, so the demo
  shows the archive path on every reset.
- A loader that reads the table directly still sees only active items, because of the select
  policy. A definer must filter `archived_at is null` itself.
- Opening hours periods are computed in two places: `private.hours_period_end` in SQL and
  `periodEnd` in TypeScript. A shared case table (`packages/shared/src/hours-cases.ts`) and tests
  on both sides keep them equal.
