# Spec 009, amendment 1: the platform admin sets only the currency

Author: product owner (owner decision 1, 2026-12-24, drafted by tech lead from `docs/plans/product-plan-2026-12-24.md` §2) · Status: approved (product owner + tech reviewer agents, 2026-12-25) · Amends `docs/specs/009-platform-admin.md` (approved)

## Problem

The owner narrowed the platform admin's role. A platform admin sets a restaurant's
**currency** only. The restaurant's owner and manager set how amounts look (symbol,
position, space, separators) in `/manage`, which comes in phase 6.

## Changes to spec 009

1. **Problem and user stories.**
   - "A platform admin sets it" becomes "a platform admin sets the currency, and the
     restaurant's owner and manager set how amounts look".
   - The owner and manager story becomes: "As a restaurant owner or manager, I cannot
     change the currency, but I can change the symbol, its position, the space and the
     separators in `/manage` (phase 6)."
2. **AC 5 (009a, in 003c1). Only the wording changes; there is no code change.**
   - Old wording: "No tenant role has an update grant or a function that writes them".
   - New wording: "No client has an update grant on the format columns. `currency` is
     written only by the platform admin function `set_tenant_currency` (009b). The
     display fields are written only by `set_tenant_money_display`, for owner and manager
     (phase 6)."
   - pgTAP in 003c1 still proves that direct writes fail with `42501` for every role. The
     owner and manager function arrives with its tests in 006.
3. **AC 4: currency changes.** `set_tenant_money_format` is renamed `set_tenant_currency(tenant_id,
   currency)`. Its rules don't change:
   - it takes the same per-tenant lock as `pos_open_order`;
   - it is refused while an order is open;
   - it updates `tenants.currency` first, then relabels `menu_items`, without converting
     prices;
   - old orders keep their own currency.

   **New:** a currency change also resets `currency_symbol` to the new ISO code (for
   example "EUR"). The manager then picks a symbol in `/manage`, so euros never show as
   "lei". This is pending the owner's answer to Q-E, and is the product owner's
   recommendation.
4. **AC 9 and AC 10 (009b).**
   - The admin form has only a currency picker.
   - Its live preview shows 0, 12,50 and 1 234 567,89 in the new currency, using the
     tenant's current display fields and the ISO code as the symbol.
   - The form still says "relabels the menu without converting prices; refused while an
     order is open".
   - The tenant list still shows the whole money format, read-only.
5. **Amounts in another currency (spec 009 AC 4, display rule).**
   - An amount in a currency other than the tenant's current one is shown with:
     - the tenant's display fields (position, space, separators);
     - that currency's ISO code as the symbol;
     - that currency's number of decimals.
   - Callers pass the line's or the order's currency, so the closed-orders list and a
     closed order's bill (spec 003 AC 26) follow this rule.
   - Vitest covers it. It lands in 003c2, with the closed-orders list and the bill.
6. **AC 11 is removed.**
   - There is no demo platform admin and no one-click admin button.
   - The `e2e-format` tenant stays seeded for local and CI only.
   - How the admin role grows (creating tenants, invites, plans) is 009 amendment 2.
7. **AC 12 (tests).**
   - The platform admin e2e changes `e2e-format` to EUR only. The public menu shows
     "1.234,50 EUR", because the display fields are unchanged and the symbol is now the
     ISO code. JSON-LD has `priceCurrency` EUR.
   - The closed RON order still shows "… RON".
   - Setting "€" as a prefix with a space moves to the phase 6 manager e2e.
   - pgTAP adds three cases. The first two are in the 009b suite and the third is in
     the 006 suite, so 003c1's pgTAP stays as approved:
     - an owner or manager cannot call `set_tenant_currency` (`42501`);
     - a currency change resets the symbol;
     - a platform admin cannot write the display fields.
8. **Data table.** The `tenants` row changes to:
   - write `currency` with `set_tenant_currency` (platform admin, 009b);
   - write the display fields with `set_tenant_money_display` (owner and manager, 006);
   - migration and seed until then.

   Either function may ship first. On the new phase order, 009b (phase 5) comes before
   006 (phase 9).

## Unchanged

- Spec 009's role, sign-in, gate and isolation rules (AC 7–9).
- 009a's columns, defaults, trigger, formatter, callers and golden tests (in 003c1).
- 003c1 needs no changes.

## Open questions

- Q-E (owner): the symbol resets to the ISO code after a currency change. The product
  owner recommends it. If the owner decides otherwise, only point 3 changes.
