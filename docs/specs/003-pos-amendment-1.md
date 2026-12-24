# Spec 003, amendment 1: order numbers, staff names and station display details (003b)

Author: product owner (drafted by tech lead) · Status: approved (product owner + tech reviewer agents, 2026-12-24) · Amends `docs/specs/003-pos.md`, delivered in PR 003b
Source: design review `docs/design/reviews/2026-12-24.md`, items S1 and S2

## Problem

Waiters and cooks talk about orders by number ("#52 is ready") and by person ("Andrei's
table"). Spec 003 gives orders no number and staff no name, so the station display, the
order screen and the header can only show table labels and email addresses. The station
display also needs a quick summary of the load and clearer whole-ticket buttons.

## User stories

- As a **cook**, I see at a glance how many tickets are open and how long the oldest one has
  waited, and every ticket shows its table, its order number and its waiter.
- As a **waiter**, I see the order number and who opened the order on the order screen, and my
  own name and role in the header instead of my email.

## Acceptance criteria

### S1: order number and staff display name

1. Every order gets a number per tenant. If a tenant's last order was #57, the next order it
   opens is #58. Numbers are unique per tenant and never reused, including after a cancelled
   order.
   - **Where numbers come from:** a `BEFORE INSERT` trigger on `orders` assigns `number` when
     it is null. It takes the next value from a per-tenant counter, created on first use with
     `insert … on conflict do update … returning`. The trigger also covers direct inserts from
     `seed.sql` and the pgTAP fixtures.
   - **An explicit number moves the counter on:** when an insert gives `number`, the trigger
     runs the same upsert with
     `last_number = greatest(order_counters.last_number, new.number)`. Right after the
     backfill, the migration sets each tenant's counter to its highest `number`.
   - **No gaps on an idempotent open:** `pos_open_order` first locks the tenant's counter row,
     creating it if it is missing:
     `insert into private.order_counters (tenant_id, last_number) values ($1, 0) on conflict (tenant_id) do update set last_number = order_counters.last_number`.
     It then checks again for an open order on the table and returns that order if there is
     one. Only after that does it insert, which takes a number. Returning an existing open
     order never uses up a number.
2. Each tenant counts on its own. When two tenants each open an order, each gets the next
   number from its own counter.
3. Every member has a display name, from 1 to 60 characters. A `BEFORE INSERT` trigger on
   `tenant_members` sets it from the local part of `auth.users.email` when it is null. If
   the email is null, it uses "Member". The result is cut to 60 characters, so direct
   inserts keep working and the checks never fail. The seed gives every demo account a real name.
   - **Short form:** wherever a screen shows the person who opened an order (the order screen,
     tickets, and later the orders list), it shows a short form of their display name. A
     pure function in `lib/domain/` derives it, and Vitest tests it:
     - It trims spaces and collapses repeated ones.
     - "Andrei Popa" becomes "Andrei P.".
     - With several names, the first word is the first name and the last word gives the
       initial, so "Ana Maria Pop" becomes "Ana P.".
     - A single word is shown whole, so "Andrei" stays "Andrei".
   - **Missing member:** if the opener is no longer a member, the screen shows "—" instead
     of an error.
4. Every `/pos` page header shows the signed-in member's display name and role in place of
   their email. `requireMember` and `getMembership` also select `display_name`. The same
   `StaffHeader` serves `/manage`, so `/manage` changes too.
5. Members of a tenant can read only their own tenant's display names and order numbers. A
   pgTAP test shows that a member of tenant B reads no rows from tenant A.

### S2: station display details

6. A summary line sits above the columns: the number of tickets on the display, and how
   long the oldest unbumped ticket that is not yet ready has been waiting (for example
   "6 tickets · oldest waiting 14 min"). When nothing is waiting, it says so (for example
   "4 tickets · nothing waiting").
7. Each ticket's header shows the table label in large type, the minutes since the ticket
   was sent, and "#<number> · <waiter short name>".
8. The whole-ticket buttons are named for each step:
   - **Start** moves every `sent` line to `preparing`.
   - **Ready** moves every `sent` or `preparing` line to `ready`. Served and voided lines
     stay as they are.
   - **Handed over** is spec 003's Bump. It sets `bumped_at`, and the ticket leaves every
     display. Its lines stay `ready` until a waiter marks them served.
9. Recall, Late and the single-line buttons stay as spec 003 describes them.

### Tests

10. pgTAP:
    - numbers go up by one per tenant, through the function and through a direct insert;
    - two opens on the same table, at once, return one order and use up one number;
    - an order inserted with an explicit #57 makes the next `pos_open_order` return #58;
    - a number is not reused after a cancel;
    - an idempotent open does not use up a number;
    - two tenants count separately;
    - cross-tenant reads of `display_name` and `number` return nothing;
    - clients cannot write `display_name`.
11. Playwright covers the station display and the order screen:
    - the order number and the opener's short name on the order screen;
    - the summary line;
    - each ticket header shows its table, order number and waiter;
    - Start, Ready and Handed over;
    - the header shows the display name.

## Out of scope

- "Switch user" on the user chip, and avatars beyond initials (design review Q10).
- Editing display names, which comes with staff admin in phase 6.
- Splitting stations into hot, cold and bar (Q9), and course labels (Q6/Q7).

## Data

| Entity | Change | Read | Write |
| --- | --- | --- | --- |
| `orders` | + `number int not null`, `unique (tenant_id, number)`, assigned inside `pos_open_order` from a per-tenant counter, under a row lock. Existing rows are backfilled in `opened_at` order. | members | functions only |
| `tenant_members` | + `display_name text not null` (1–60 characters, trimmed). Seed values for every demo account. Existing rows are backfilled from the email's local part. | members of the same tenant (existing policy) | seed and migration only in phase 3; staff admin in phase 6 |
| `private.order_counters` | new: `tenant_id` primary key, `last_number int`. In the `private` schema; clients can neither read nor write it. | none | the `orders` insert trigger, and `pos_open_order` (an upsert to create and lock the row) |

The orders payload whitelist in `private.pos_broadcast` adds `number`. It still carries no
names. The phase 7 nightly reset must restore the counters together with the orders.

## Timing

This amendment's migration is the only schema change in 003b. It lands as task T7a before T7.

## Open questions

- None blocking. Only the visible wording depends on Q1, which decides between an English
  and a Romanian UI.
