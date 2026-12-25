# 0017. Archive instead of delete for rows with history; stats use the current opening hours

- Status: Accepted
- Date: 2026-12-25

## Context

Order lines, closed bills, reservations and queue entries refer to menu items and tables. A
closed bill and the stats read those references, so deleting a referenced row would cut the
link or change past numbers. ADR 0015 archives used menu items for this reason. Spec 006
(Q-W) applies the same rule to tables (part 006c).

The dashboard (part 006d) buckets each closed bill into a service day. A service day comes
from the opening-hours row the bill's time falls in (spec 006 AC 30, plan U15). Nothing stores
the service day when a bill closes, so the day is worked out from the hours in force when the
dashboard reads.

## Decision

- **Archive rows with history.** A row that any order, reservation or queue entry refers to
  gets `archived_at`. It leaves every active list and every availability check. An archived row
  cannot be restored in this phase. A row without history is deleted. This applies to menu items
  (ADR 0015) and dining tables (006c).
- **Archived tables.**
  - The label is unique among active tables only: a partial unique index
    (`dining_tables_active_label_key`, `where archived_at is null`). An archived label is free.
  - `area_id` may be null on an archived table only. A check constraint
    (`dining_tables_active_has_area`) requires an area on every active table.
  - Every reader and writer that picks a table ignores archived ones: the POS map and lists,
    `pos_open_order` (refused with `not_found`, detail `archived`), the booking availability
    and the queue's table choice.
- **Stats are computed on each request.** `stats_day` and `stats_range` aggregate closed orders
  and their non-voided payments. There is no snapshot table in this phase.
- **Service day uses the current hours (known limit).** A time belongs to the one opening-hours
  row it falls in, otherwise to its calendar day. The hours are read as they are now. A past day
  is therefore bucketed with today's hours. If an owner edits the hours, the figures of past
  days can move. The README says so in the Stats section.

## Alternatives considered

- **Hard delete with cascade.** Rejected. It removes closed bills' history, or it blocks the
  delete. Archiving keeps the history and hides the row.
- **Store the service date when a bill closes.** Not chosen for 006d. It would fix the limit
  for new bills, but the existing closed bills would still need a rule. The spec keeps it as a
  later option.
- **A nightly snapshot table (`tenant_usage_daily`) for the dashboard.** Not chosen for 006d.
  The snapshot is planned for the platform admin's usage in phase 10 (spec 009, amendment 3). A
  snapshot freezes the buckets of the day it is taken, so it helps the admin's history, but the
  dashboard still reads live.
- **One merged open period as the service day.** Rejected by plan U15. The row is the rule, so
  a bill after a gap between two rows of the same day counts on the row it falls in.

## Consequences

- Archived rows stay in the database and never show in an active list. Their labels can be
  reused (tables) or stay hidden (items).
- Every new reader of tables or items must filter `archived_at is null`. The pgTAP and e2e
  tests cover the exclusions in each part.
- The known limit is visible to an owner who changes hours. The README documents it. The fix
  (a stored service date on close) is a later decision.
- Stats are computed per request. They are capped at 31 days in the database and use the
  partial index `orders_tenant_closed_idx` and the index `payments_tenant_created_idx`. A
  dashboard with a long history will need the snapshot table or the stored service date.
