# Spec 003, amendment 5: a custom tip on every way of paying (003c2)

Author: product owner (owner decision 2, 2026-12-24, drafted by tech lead from `docs/plans/product-plan-2026-12-24.md` §3 D2) · Status: approved (product owner + tech reviewer agents, 2026-12-25) · Amends `docs/specs/003-pos-amendment-4.md` (approved), delivered in 003c2 (T11)

## Problem

Amendment 4 stores a tip on every payment (`payments.tip_minor`). It doesn't say how
the bill screen takes a tip. The owner wants a tip input with a custom amount on every
way of paying: Pay the rest, an equal part, and selected items.

## Acceptance criteria

1. **Tip input on every payment form.** The Pay the rest form, the equal-part form and
   the item-payment form each have a tip control with these choices:
   - **None**, the default;
   - **5%** and **10%** of the amount being paid, rounded half-up to the minor unit;
   - **Custom**, which is always available: an amount in the tenant's money format,
     entered with a numeric keypad on a tablet.

   The chosen tip shows next to the amount ("Tip 14,00"), and the button reads "Pay
   200,00" (amount + tip).
2. **Pay the rest.** Given Pay the rest of 186,00, when the waiter enters a custom tip of
   14,00 and pays by card, then:
   - the payment stores amount 186,00 and tip 14,00;
   - the balance becomes 0, and Close is enabled.
3. **Equal part.** Given an equal split of 3, when part 1 is paid with a 10% tip, then
   the tip is 10% of part 1's amount, and the other parts' amounts don't change.
   - If the server returns `part_amount_changed` and the screen refreshes, a percentage
     tip is recomputed from the new amount.
   - A Custom tip stays as entered.
4. **Items.** Given an item payment of 2 beers (24,00) with a custom tip of 6,00, then:
   - the payment stores amount 24,00 and tip 6,00;
   - the beers show as paid.
5. **Cash change.** With cash, the screen shows the change as received − (amount + tip).
   It refuses a received amount below amount + tip. This check applies to cash only, not
   to card or other.
6. **Limits.** The form refuses a negative tip or one above 1 000 000 minor units, with a
   clear message, before it sends. The server's check from amendment 4 stays the last
   word (`invalid_input`).
7. **Tips never touch the balance** (amendment 4, AC 1–2 unchanged). The percentage is
   computed in the browser from the displayed amount. The server stores the tip value it
   receives, and it never recomputes the percentage.
8. **The math is pure and tested.**
   - `tipFromPercent(amountMinor, percent)` in `lib/domain/` uses integer arithmetic
     only: `floor((amount * percent + 50) / 100)`. Vitest covers rounding, 0, amounts
     that don't divide evenly, and a case near the int4 range.
   - The Custom field is parsed by one pure function in `lib/format/`, which uses the
     tenant's separators and the currency's number of decimals. Vitest covers "14,00",
     "14", "1.234,5" and rejected input.
9. **Copy** lives in `lib/copy/pos.ts`, and amounts use `formatMoney` with the tenant's
   format.
10. **Tests.**
    - Playwright covers each of AC 2–4 on its own E2E table, and also cash change with a
      tip.
    - A component test covers the tip control's choices and the Custom validation.

## Out of scope

- Tip pooling and tip reports. Phase 6 stats can sum tips, grouped by currency.
- Tips without a payment.
- Tips set per waiter or per restaurant, including default percentages other than 5%
  and 10%.

## Data

None. Amendment 4 already stores `tip_minor` on every payment kind, and `pos_record_payment`
already takes `p_tip_minor`. 003c1 (T10a) doesn't change.

## Timing

003c2, T11 (the bill UI). T11 doesn't start before this amendment is approved.
