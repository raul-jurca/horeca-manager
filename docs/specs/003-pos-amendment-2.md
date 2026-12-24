# Spec 003, amendment 2: open orders list (003c)

Author: product owner (drafted by tech lead) · Status: approved (product owner + tech reviewer agents, 2026-12-24) · Amends `docs/specs/003-pos.md`, delivered in PR 003c
Source: design review `docs/design/reviews/2026-12-24.md`, item S3. Depends on amendment 1 (order numbers and display names).

## Problem

During service, staff need one place that lists every open order: what it is waiting
for, how long it has waited and how much it adds up to. The table map shows state per
table, but not the whole room as a list that can be filtered and searched.

## User stories

- As a **waiter or host**, I open a list of every open order, filter it by state and search
  it by table or order number, then tap a row to open that order.
- As a **manager**, I switch between the open orders and today's closed orders (spec 003,
  AC 26).

## Acceptance criteria

1. `/r/[tenant]/pos/orders` lists every open order of the tenant, and every member can open
   it, the host included. Each row shows:
   - the table label and the order number;
   - when the order was opened;
   - a short item summary: the first two lines that are not voided, drafts included, in the
     order they were added, with quantities, then "and N more";
   - the waiter's short name (amendment 1);
   - the order state (AC 2), as text;
   - the waiting time;
   - the total of the sent lines that are not voided.
2. The order state is derived by a pure function in `lib/domain/`, and the first matching rule
   wins:
   1. any line is `ready`: **Ready**;
   2. `bill_requested_at` is set: **Bill requested**;
   3. any line is `preparing`: **Preparing**;
   4. any line is `sent`: **Sent**;
   5. there is at least one line that is not voided, and every one of them is served: **Served**;
   6. there are lines, and all of them are voided: **No items**;
   7. otherwise: **Not sent**.
3. The waiting time is measured from the moment the oldest unserved sent line was sent, using
   server time corrected for the clock offset. It shows "—" when nothing is waiting.
4. A header shows how many orders are open and the sum of their totals. Filter chips show a
   count each: All, Preparing, Ready, Bill requested and Served.
   The counts on the chips need not add up to All.
5. **Search:**
   - A query of digits, optionally starting with "#", matches an order number exactly or a
     table label exactly. "52" finds order #52 and a table labelled 52. "7" finds the table
     labelled 7, but not order #57 and not table 17.
   - Any other text matches the start of a table label, ignoring case and any "Masa" or
     "Table" prefix.
6. **Default order:**
   - First come the orders that have something waiting, the longest wait first.
   - Then come the orders with nothing waiting (Served, Bill requested with everything
     served, Not sent, No items), oldest opened first.
7. Tapping a row opens that table's order screen.
8. The list updates live through the tenant's orders channel (spec 003, AC 30):
   - a new order appears, and a closed or cancelled order disappears;
   - every event reloads the snapshot, debounced, and the list never patches totals from the
     payload;
   - the list also reloads its snapshot when it (re)subscribes.
9. Every member, the host included, sees the list, and hosts get no write actions on it.
   - **Closed today** (spec 003 AC 26) is a second tab, shown only to owners and managers.
     The database enforces the same rule for money (variant C, product owner and tech
     reviewer, 2026-12-25). Payments and payment lines of closed or cancelled orders are
     readable only by owners and managers. Orders and order lines stay readable by every
     member with `pos` or `kds`, so the kitchen Recall still works. Payments of open
     orders stay readable by members, because the bill needs them. When an order closes
     while a waiter has its bill open, the waiter is sent back to the map.
   - Its data loads only after `requireMember(slug, ["owner", "manager"])`.
   - A waiter or host who opens the tab's URL directly gets the open list, never closed
     orders.
10. The `/pos` top bar has an **Orders** link next to the kitchen and bar links.
11. On phones, each order is a card, and the filter chips scroll sideways. On tablets, the
    list is a table.

### Tests

12. Vitest covers:
    - the order state function: every rule and the precedence between them;
    - the item summary;
    - the search matching, including that "7" returns neither #57 nor table 17;
    - the default order.
13. Playwright covers:
    - reaching the list through the Orders link;
    - the list shows open orders with their totals and states, in the default order;
    - the Ready filter and its count;
    - search by order number and by table;
    - a line marked ready on another device changes its row live;
    - a host sees the list with no actions;
    - a waiter sees no Closed today tab, and opening the tab's URL directly shows no closed
      orders;
    - a row opens its order.

## Out of scope

- Sorting controls, past days and export.

## Data

No new tables. The list reads `orders`, `order_lines`, `order.number` and the opener's
`display_name` from amendment 1, through a loader that runs at request time on the user's
RLS-bound client.

## Open questions

- None blocking. This amendment does not depend on the answer to Q4 (paying part by part),
  which changes only the bill screen. Only the visible wording depends on Q1, which decides
  between an English and a Romanian UI.
