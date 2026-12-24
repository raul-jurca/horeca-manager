# Spec 003, amendment 4: split payments with stored parts, paid items and tips (003c)

Author: product owner (owner decision Q4, drafted by tech lead) · Status: approved (product owner + tech reviewer agents, 2026-12-24) · Replaces spec 003 AC 22 and changes AC 21 and AC 23–26, delivered in 003c
Source: design review `docs/design/reviews/2026-12-24.md` Q4 (and the tips part of Q5) and the owner's answer

## Problem

Groups pay one person at a time. Some split the bill equally, and some pay for what
they had. Spec 003 made the split a calculator on one device that resets after every
payment, so paying in parts was impossible, and a second device could not see what was
already paid. Tips were out of scope. The owner has decided that splits and paid items
are stored, and that tips are recorded with each payment.

## User stories

- As a **waiter**, I split the bill equally among N people, and take each person's part
  with an optional tip. Every device shows which parts are paid.
- As a **waiter**, I select the items one guest is paying for. Once paid, those items show
  as paid on the order, and nobody can select them for another payment.
- As a **manager**, I void a wrong payment, and its items or part become unpaid again.

## Acceptance criteria

### Payments and tips
1. A payment records:
   - `amount_minor`, the part of the bill it pays (above 0);
   - `tip_minor`, from 0 to 1 000 000 (a sanity cap), 0 by default;
   - a `method` and a `client_key`.

   The tip is not part of the bill. It does not lower the balance, and it does not count
   towards Close. The cash change shown on screen is the amount received minus
   (amount + tip).
2. The balance is the total minus the sum of `amount_minor` over payments that are not
   voided. Close (spec 003 AC 26) still needs a balance of 0, and tips never affect it.
   The closed-orders list (AC 26) shows the tips beside the total.

### Mode 1: pay by item
3. On the bill screen, a waiter selects lines, or units of a line's quantity (for example
   2 of 3 beers), and records one payment for them.
   - The server computes the amount from the stored unit prices (unit price × units) in
     the same transaction. The client never sends the amount for an item payment.
   - The server writes one `payment_lines` row per line: payment, order line and quantity.
4. **Paid marks.** A line shows "Paid" when all its units are covered by payments that
   are not voided, and "n of q paid" when only some are.
   - Paid units cannot be selected again.
   - The function locks the order row and rejects any selection that goes beyond a
     line's unpaid units (`already_paid`). Two devices therefore cannot pay the same
     item twice.
5. Only lines that are sent, not voided and not draft can be paid by item.

### Mode 2: equal split
6. A waiter splits the **remaining balance** equally into N parts (2–20), with
   `pos_set_split`. The split is stored on the order and versioned, so every device sees
   it.
   - The server stores `split_parts = N`, increments `orders.split_seq`, and stores
     `split_base_minor`, which only records what was split.
   - `pos_set_split` rejects a remaining balance of 0, or one smaller than N
     (`invalid_split`).
7. **One formula for part amounts.** The unpaid parts share the current remaining
   balance, in part order. The remainder in minor units goes one unit each to the first
   unpaid parts. Paid parts keep the amount they were paid with.
8. A payment for an equal part records `split_seq` and `split_part` (1..N). The client
   sends the part number, the amount it displayed, the tip and the method.
   - The server computes the part's amount with AC 7's formula. If that differs from the
     amount the client sent, it rejects the payment with `part_amount_changed` ("The
     split changed, refreshed").
   - A part counts as paid when a payment that is not voided exists for
     (order, `split_seq`, `split_part`). A partial unique index on `payments`
     (`tenant_id`, `order_id`, `split_seq`, `split_part`) `where kind = 'equal_part'
     and voided_at is null` guarantees each part is paid only once
     (`part_already_paid`).
   - Every device shows each part as "Paid · method" or "Open", with its current
     amount.
9. **The modes never overlap.** `pos_record_payment` enforces this on the server, and
   rejects violations with `split_active` or `invalid_split`:
   - While a split is active, it rejects `items` and `amount` payments (`split_active`).
   - It rejects an `equal_part` payment when there is no split, when `split_seq` is not
     the current one, or when the part number is outside 1..N (`invalid_split`).
   - Item payments are allowed only before a split. The split then divides what
     remains.
   - "Clear split" (`pos_clear_split`: waiter, manager or owner, version-checked)
     removes the split, and is allowed only while no part of the current split is paid.
10. **When the balance changes during a split** (a line is sent or voided, or a payment
    is voided):
    - The unpaid parts are recomputed with AC 7's formula. Amounts may shift by one
      minor unit. Paid parts stay paid.
    - Voiding a part's payment reopens that part, and the unpaid parts are then
      recomputed.
    - If the remaining balance becomes 0 while parts are unpaid, or becomes smaller than
      the number of unpaid parts, the split clears itself and the rest is paid with
      "Pay the rest". The clear is stored: send, void line and void payment do it in the
      same transaction and bump the order version.
10a. **Clarifications** (product owner and tech reviewer, 2026-12-25).
    - **A finished split.** If every part is paid and a balance remains (for example, a
      line was sent after the split), the split clears itself, stored in the same
      transaction as the event that caused it, with a version bump. That includes the
      last part payment and a line sent to an order whose parts are all paid. "Pay the
      rest" then settles the remainder, and the bill shows "Split finished, X left to
      pay".
    - **A re-split.** Before any part is paid, `pos_set_split` on an order with a split
      acts as "clear, then set", with a new `split_seq`. Once a part is paid, it raises
      `split_active`, and the UI says "A part is already paid. Void it or pay the rest".
    - **A retry against an old split.** A payment for an old `split_seq` fails with
      `part_amount_changed` ("The split changed, refreshed") and is never applied to the
      new split. pgTAP covers this case.
11. **Pay the rest.** An `amount` payment must equal the whole remaining balance. The
    server rejects partial amounts (`invalid_amount`). It is allowed only when no split
    is active.

### Voids
12. **Voiding a payment** (owner or manager, with a reason, before Close) releases what it
    paid:
    - its `payment_lines` stop counting, so the items become unpaid and selectable again;
    - an equal part it paid becomes Open again, and the unpaid parts are recomputed
      (AC 10). A payment for a part from an earlier `split_seq` only raises the balance.
      It reopens no part of the current split;
    - its tip is voided with it.
13. **Voiding a line** is rejected while any of its units are paid by a payment that is
    not voided (`void_payment_first`). This replaces spec 003 AC 25 for those lines. For
    unpaid lines, AC 25's rule still applies: the new total must stay at or above the
    amount paid. During an equal split, AC 10 applies.

### Tests
14. Vitest covers the pure functions:
    - equal parts with remainders;
    - recomputing the split after a balance change;
    - the paid units per line;
    - the item payment amount;
    - the balance, tips, and "can close".
15. pgTAP covers:
    - an item payment computes its amount on the server, and a line from another order
      is rejected;
    - each mode rule: items or amount during a split (`split_active`); an equal part
      with no split, a stale `split_seq` or a part out of range (`invalid_split`); a
      partial amount payment (`invalid_amount`); a split of a zero balance or of a
      balance smaller than N;
    - a stale part amount (`part_amount_changed`);
    - selecting more than the unpaid units fails (`already_paid`);
    - paying the same part twice fails;
    - two concurrent payments for the same units: one succeeds;
    - voiding a payment frees its items and its part;
    - voiding a paid line fails;
    - the split is recomputed when a line is sent or voided;
    - tips do not change the balance;
    - Close with tips;
    - host and cross-tenant writes are refused.
16. Playwright covers:
    - an equal part paid with a tip;
    - an equal split of 3 with a remainder: two parts paid on device A show as paid on
      device B, then the third part is paid and the bill closes;
    - an item payment marks its items paid on both devices, and they can't be selected
      again;
    - a manager voids an item payment and the items become selectable again;
    - a tip shows in the closed-orders list.

## Out of scope

- Tip pooling, tip reports and tips paid out separately: stats come in phase 6.
- Mixing item selection inside an equal split, and storing who paid (guest names).
- The fiscal receipt hint (the rest of Q5, still open).

## Data

| Entity | Change | Read | Write |
| --- | --- | --- | --- |
| `payments` | + `tip_minor int not null default 0 check (tip_minor between 0 and 1000000)`, + `kind` (`amount` \| `items` \| `equal_part`), + `split_seq int`, + `split_part int` (1–20; both set only when `kind = 'equal_part'`); partial unique index (`tenant_id`, `order_id`, `split_seq`, `split_part`) `where kind = 'equal_part' and voided_at is null` | members | functions only |
| `payment_lines` | new: `tenant_id`, `payment_id`, `order_line_id`, `quantity int > 0`; composite foreign keys with restrict; unique (`payment_id`, `order_line_id`) | members | functions only |
| `orders` | + `split_parts int` (2–20, null when no split), + `split_base_minor int`, + `split_seq int not null default 0` | members | functions only (set and clear split are version-checked) |

New or changed functions:
- `pos_record_payment` gets a new signature: `p_kind`, `p_method`, `p_tip_minor`,
  `p_client_key`, plus either `p_lines` (order line id and quantity), or `p_split_seq`,
  `p_split_part` and `p_amount_minor` (the displayed amount), or `p_amount_minor` (pay
  the rest). The server computes and checks the amount.
  - The same migration drops the old signature, so it cannot bypass the mode rules.
  - Its callers are updated with it: the `004_pos` pgTAP. No Server Action calls it yet;
    T10 adds the first one, against the new signature.
  - The function checks that every `p_lines` line belongs to the payment's order.
- `pos_set_split` and `pos_clear_split` are new.
- `pos_void_payment` releases what the payment paid.
- `pos_void_line` gets the paid-units check.

There are new error codes: `already_paid`, `part_already_paid`, `split_active`,
`invalid_split`, `invalid_amount` and `part_amount_changed`. The idempotency payload for
payments becomes `kind`, method and tip, plus one of: the line set, the `split_seq` and
part number, or the amount.

The Realtime whitelists add `split_parts` and `split_seq` to orders, and `kind` and
`split_part` to payments. They still carry no amounts.

## Timing

This lands with 003c. It adds a database task (T10a) before T10, and it changes T10–T12.
003c's bill work waits for this amendment to be approved.

**50-file estimate.** 003c, with amendments 2 and 4, comes to about 60–70 files. It ships as
two pull requests, and each one leaves `main` green:

| PR | Tasks | Content | Files |
| --- | --- | --- | --- |
| 003c1 | T10a, T10, and the backend part of amendment 2 | database (`payment_lines`, split columns, the new `pos_record_payment`, set and clear split), the domain (bill, order state), Server Actions, the sold-out action, and the orders-list loader | about 25–30 |
| 003c2 | T11, T12, T13 | the bill UI, the sold-out switch, the `/pos/orders` UI, e2e, and docs | about 30–35 |

## Open questions

- None blocking.
