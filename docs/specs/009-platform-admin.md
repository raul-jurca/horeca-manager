# Spec 009: platform admin and money format per restaurant

Author: product owner (owner decision A, 2026-12-24, drafted by tech lead with the product owner's guidance) · Status: approved (product owner + tech reviewer agents, 2026-12-24)
Source: the owner's decision "Money format should be set at the restaurant level by platform admin", and the owner's answers to Q3 and Q5–Q15 of design review `docs/design/reviews/2026-12-24.md` (the roadmap section)

## Problem

Today, prices are formatted from a hard-coded `ro-RO` locale, with a regex that turns
"RON" into "lei". A restaurant in another country needs its own currency and format.
The owner has decided three things about that format:
- it belongs to the restaurant;
- a **platform admin** sets it, not the restaurant's own staff;
- it never depends on the viewer's language.

The platform has no role above a tenant yet. This spec defines that role, and the format
data and formatter it controls.

## Delivery

- **009a: format data and formatter.** This ships inside **003c1**, the database PR of
  003c, before the bill UI.
  - The format becomes tenant data, and every screen formats money from it.
  - The defaults reproduce "42,00 lei", so nothing already built changes visibly.
- **009b: platform admin.** This is phase 9, after phase 8 (guest requests) and before
  phase 10 (multi-language, always last).
  - It covers the role, sign-in, the `/admin` area and the money format form.
  - Until it ships, only the seed and migrations change a format.

## User stories

- As a **guest**, I see prices in the restaurant's currency and its usual format.
- As **staff**, every POS, kitchen and admin screen shows the same format as the public
  menu.
- As a **platform admin** (the platform operator), I sign in on the platform domain, see
  the list of restaurants and their read-only details, and set a restaurant's money
  format. I see a live preview before saving.
- As a **restaurant owner or manager**, I cannot change the money format.

## Acceptance criteria

### 009a: format data and formatter (in 003c1)
1. **Tenant money format.** `tenants` gets these columns:
   - `currency`: ISO 4217, `^[A-Z]{3}$`, default `RON`;
   - `currency_symbol`: 1–8 characters, default "lei";
   - `symbol_position`: `prefix` or `suffix`, default `suffix`;
   - `symbol_space`: boolean, default true; when true, a non-breaking space separates
     the symbol and the number;
   - `decimal_separator`: `,` or `.`, default `,`;
   - `thousands_separator`: `.`, `,`, a non-breaking space, or none; default `.`.

   The two separators must differ. The number of decimals is not stored. It comes from
   the currency, as `Intl.NumberFormat(…, {style: "currency", currency})
   .resolvedOptions().maximumFractionDigits`.
   - `price_minor` and every other `*_minor` value stay in the currency's minor unit. For
     a currency with 0 decimals, minor equals major.
   - The domain code (totals, splits) works in integers, so it is unaffected.
2. **One formatter.** `formatMoney(minor, format)` in `apps/web/lib/format/` is a pure
   function. It takes the tenant's format, never a locale, and the regex is removed. A
   negative amount shows a leading minus sign. Vitest covers:
   - suffix: "1.234,50 lei";
   - prefix with a space: "€ 1,234.50";
   - prefix without a space;
   - no thousands separator;
   - a currency with 0 decimals;
   - zero, large and negative amounts;
   - the fallback for an amount in another currency: "42,00 RON" while the tenant uses
     EUR;
   - a golden test that the default output equals the old `ro-RO` output for 0,00,
     42,00, 1.234,50, 12.345,00 and −42,00.
3. **Every money display uses it.** That covers:
   - the public page, the menu and the item details;
   - the POS order and bill;
   - the kitchen display, wherever it shows prices;
   - JSON-LD, which keeps `priceCurrency` = the tenant's `currency` and the price as a
     plain decimal.

   The format is loaded with the tenant and cached under its existing tag, so it adds no
   query per price.
4. **Currency of items and orders.**
   - A trigger `before insert or update of currency` on `menu_items` and `order_lines`
     requires the row's `currency` to equal the tenant's `currency`.
     - It reads the row's own `tenant_id`.
     - Updates that do not touch `currency` are never blocked. Examples: status and
       `bumped_at` updates on old lines, including `pos_bump_ticket` on closed orders.
     - It raises `23514`, so the SQLSTATEs that existing tests expect stay the same.
   - The `update (currency)` grant on `menu_items` is revoked from managers.
   - When `set_tenant_money_format` (009b) changes `currency`, it relabels every
     `menu_items.currency` of that tenant in the same transaction. Prices are never
     converted.
   - The change is rejected while the tenant has an open order (`open_orders`). Closed
     and cancelled orders keep the currency they were taken in.
   - **No race with opening an order.** Before checking for open orders,
     `set_tenant_money_format` takes the same per-tenant lock as `pos_open_order`: the
     `private.order_counters` upsert from amendment 1. It then updates `tenants.currency`
     before `menu_items`, so the trigger accepts the relabel.
   - **Old orders keep their currency when shown.** An amount from an order whose line
     currency differs from the tenant's current currency is formatted in that order's
     own currency. It uses the tenant's separators, with the ISO code as the symbol, for
     example "42,00 RON". `formatMoney` takes an optional currency code for this.
   - Totals and stats never add up amounts in different currencies. They either group
     by currency or count only the current one, and phase 6 picks which.
   - The symbol, position and separators can change at any time.
5. **Access.** The format columns are readable by `anon` and `authenticated` through the
   column grants on `tenants`, because the public pages show prices. No tenant role has
   an update grant or a function that writes them. pgTAP proves:
   - writes as owner, manager, waiter, host and anon fail with `42501`;
   - the defaults and the checks hold;
   - the currency trigger, a status update on an old line in another currency still
     working, and the revoked grant.
6. **Dates are separate.** Dates and times keep the roadmap change's rule: `en-GB` with a
   24-hour clock until the multi-language phase, then the user's language. Money never
   follows the user's language.

### 009b: platform admin (phase 9)
7. **Who.** A platform admin is a platform operator (the project owner), not a tenant
   member.
   - They are listed in `private.platform_admins (user_id references auth.users)`. The
     list is written only by migration or seed, and has no client grants.
   - `private.is_platform_admin()` (security definer, `search_path = ''`) checks it.
   - The role grants no access to tenant operational data: orders, payments,
     reservations or queue entries.
8. **Where and how they sign in.**
   - The area is `/admin` on the root host only. It is never inside `/r/[tenant]`.
   - `admin.<root>` serves nothing. It answers with a 308 redirect to `<root>/admin`, so
     there is one host and the host-only session and re-auth cookies are always set
     there.
   - The login page `/admin/login` uses a new `adminSignIn` action. The tenant `signIn`
     signs out users who are not members, so it cannot be reused. Supabase Auth itself
     (email and password) stays the same.
   - Then comes a password re-auth, which issues a short-lived httpOnly token with a
     10-minute idle timeout, like `/manage` in phase 6.
9. **Enforcement.**
   - `proxy.ts` gates `/admin`: 307 to the login page when signed out, 403 when the user
     is not a platform admin.
   - The gate reuses the staff gate's path normalisation (canonical path, double
     decoding, stripping `.` and `;` segments). Forms like `/%61dmin`, `/admin.segments`
     and `/admin.rsc` therefore fail closed.
   - Every page and every Server Action calls `requireAdmin()`, so the proxy is not the
     only check.
   - Writes go only through `set_tenant_money_format(tenant_id, …)`. It is security
     definer, checks `is_platform_admin()`, validates the fields as in AC 1 and AC 4, and
     raises `42501` for everyone else.
10. **What they do.**
    - The tenant list shows each restaurant with read-only details: name, slug, timezone
      and its current money format.
    - Opening a restaurant shows the money format form, with a live preview of 0, 12.5
      and 1 234 567.89 in the format being edited.
    - The form shows that changing the currency relabels the menu without converting
      prices, and that it is refused while an order is open.
    - Saving refreshes the tenant's cache tags (`tenant:<slug>`, `tenant:<id>:menu`) with
      `updateTag`, so the public page and the POS show the new format.
11. **Demo.**
    - Demo mode seeds one fictional platform admin, with a one-click login button on the
      platform landing page only. The button is hidden when `DEMO_MODE` is off.
    - It can change only the demo tenants. The `e2e-format` tenant is seeded only by the
      local and CI seed (`supabase/seed.e2e.sql`, or a seed section guarded so that the
      demo reset skips it). The live demo therefore never lists it, in the sitemap, at
      `/r/e2e-format` or in the admin's tenant list.
    - A format change shows to every visitor until the nightly reset, which restores
      every format. This is accepted.
12. **Tests.**
    - pgTAP: only a platform admin can set a format; tenant owners and managers can't;
      platform admins can't read tenant operational tables; `platform_admins` is not
      readable.
    - Playwright runs in the serial project, against a dedicated seeded tenant
      `e2e-format`. That tenant has one category, two items, one closed order and no
      open orders, and it is
      never used by the other tests, so no parallel test sees its format. The global
      setup resets its format to the default.
      - A platform admin changes the tenant to EUR, "€", prefix with a space, `,` and
        `.`. The public menu shows "€ 1.234,50", and its JSON-LD has
        `priceCurrency` EUR.
      - A tenant owner opening `/admin` gets 403.
      - Signed out, `/admin` redirects to the login page.
      - `/%61dmin` is gated the same way.
      - `admin.<root>` redirects to `<root>/admin`.
      - The `e2e-format` tenant has one closed RON order. After the switch to EUR, the
        closed-orders list still shows it as "… RON".
    - pgTAP: a currency change waits for or excludes a concurrent `pos_open_order` (the
      same lock), and relabels the items.
    - An ADR: the platform role versus tenant roles.

## Out of scope

- Converting amounts between currencies.
- More than one currency per restaurant.
- Tax or VAT display.
- Platform admin powers beyond viewing tenants and setting the money format, such as
  creating or suspending tenants, or billing.

## Data

| Entity | Change | Read | Write |
| --- | --- | --- | --- |
| `tenants` | + `currency`, `currency_symbol`, `symbol_position`, `symbol_space`, `decimal_separator`, `thousands_separator` (defaults and checks as in AC 1) | anon, authenticated (column grants) | 009a: migration and seed only. 009b: `set_tenant_money_format` (platform admin) |
| `menu_items`, `order_lines` | `currency` must equal the tenant's `currency` (trigger `before insert or update of currency`); managers lose `update (currency)` on `menu_items` | unchanged | unchanged; 009b relabels `menu_items.currency` on a currency change |
| `private.platform_admins` | new in 009b: `user_id` primary key | none (definer functions only) | migration, seed |

## Change to the approved roadmap change of 2026-12-24 (Q1)

- The "Money" line becomes: "Money: always the restaurant's format (spec 009), never the
  user's language. The default is '42,00 lei'."
- The "this mix is deliberate" line now covers dates only.
- The note about the `formatMoney` regex is removed, because 009a removes the regex.
- Multi-language becomes phase 10, `010-i18n.md`. The rule's wording stays the same:
  "This phase is always the last one. Any phase or feature added later goes before it."

## Changes to `docs/ROADMAP.md`

The owner's answers to Q3 and Q5–Q15 go into these scope lines. Multi-language stays
last.

| Phase | Spec | Scope (changes only) |
| --- | --- | --- |
| 3 | `003-pos.md` (+ amendments 1–4) | 003c1 also carries 009a (money format data and formatter), about 10–12 files, so 003c1 comes to about 37–42 files. If it goes over 50, the callers of `formatMoney` move to 003c2 |
| 4 | `004-reservations.md` | Bookings are confirmed instantly when a slot is free, and staff can cancel; no "propose another time"; table assignment in `/pos`, not `/manage`; "Reserve" becomes the main button on the public page |
| 5 | `005-queue.md` | The phone number is optional and only for staff; notifications by Web Push and the live page, no SMS |
| 6 | `006-manage.md` | Tables admin includes the 2D map editor (amendment 3); staff admin adds a kitchen role; stats never add up different currencies (they group by currency or count only the current one, and 006 picks which) |
| 7 | `007-pwa-demo-launch.md` | The nightly reset also restores order counters and money formats |
| 8 | `008-guest-requests.md` | New: guests call the waiter or ask for the bill from a per-table QR code, and staff get a "to resolve" inbox. Until then, Attention on the map means food is ready |
| 9 | `009-platform-admin.md` | New: the platform admin role, the `/admin` area with the tenant list and read-only details, and the money format per restaurant |
| 10 | `010-i18n.md` | Multi-language UI. **Always the last phase** |

These decisions are recorded for the specs that will use them, and need no change now:
- Q6: rounds are labelled "Round N", grouped by send batch, with drinks separate.
- Q9: the only stations are kitchen and bar.
- Q10: no staff PIN, no user switching, and no "forgot password" in the shared demo.
- Q15: no search button in the staff top bar.
- Q5: the bill hint "fiscal receipt from the cash register" is plain text only.
- Q8: no joining or splitting tables.
- Q7 and Q12: moving an order to another table, the 3D map and the floor-plan builder
  are reconsidered after phase 7.

## Open questions

- None blocking. The owner may still pull the `/admin` screen into phase 6.
