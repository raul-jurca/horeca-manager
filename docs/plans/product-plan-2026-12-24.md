# Product plan 2026-12-24: owner decisions 1–6

Author: product owner agent · For: tech lead (drafts the specs) · Status: plan, not a spec

This plan places the owner's six decisions of 2026-12-24 on the roadmap. It also sets
acceptance-level requirements, and it lists what changes in work already in flight. The
decisions override earlier answers where they differ:

- Q7, Q8, Q9, Q12 and Q15 are reversed.
- Approved spec 009 changes: the platform admin now sets only the currency.

**Multi-language stays last.** The owner's rule is unchanged: "This phase is always the last
one. Any phase or feature added later goes before it."

Sources:
- `docs/ROADMAP.md`;
- the roadmap change of 2026-12-24;
- spec 003 with amendments 1–4;
- spec 009 (approved);
- plan 003, on `feat/003a-pos-core` and `wt-003a-ui`.

---

## 1. Updated phase list

| Phase | Spec | Scope | What this plan adds | Kind |
| --- | --- | --- | --- | --- |
| 3 | `003-pos.md` + amendments 1–4 | POS, station display, bills | A custom tip input on every way of paying (decision 2) | Amendment to approved amendment 4. UI only, in 003c2 |
| 3 (003c1) | 009a inside 003c1 | Money format columns and `formatMoney(format)` | No code change. Only the access wording changes (§2) | Amendment to approved spec 009 |
| 4 | `004-reservations.md` | Booking, slots, table assignment in `/pos`, no-shows | Phone required. Notifications by email (the default) or phone (decision 6, Q-A) | Part of the not-yet-drafted 004 |
| 5 | `005-queue.md` | Online and walk-in queue, ETA, public screen, Web Push | Nothing, unless the owner answers Q-B differently | Not yet drafted |
| 6 | `006-manage.md` | `/manage` re-auth, menu, tables (2D editor), staff, stats | A kitchen role (decision 5). The money display settings move here (decision 1) | Part of the not-yet-drafted 006 |
| 7 | `007-pwa-demo-launch.md` | PWA, nightly reset, rate limiting, deploy | The reset also restores demo account passwords and settings | Not yet drafted |
| 8 | `008-guest-requests.md` | Guest table requests (Q3) | — | Not yet drafted (already on the roadmap) |
| 9 | `009-platform-admin.md` | Platform admin: tenant list, details, **currency only** | Narrowed (decision 1) | Amendment to approved spec 009 |
| 10 | `010-accounts.md` | **New.** "My account": profile, password, user settings | Decision 5 | New phase |
| 11 | `011-floor-and-pos-extras.md` | **New.** Move an order, join tables, Hot and Cold stations, 3D map, staff search | Decisions 3 and 4 | New phase |
| 12 | `012-i18n.md` | Multi-language UI. **Always the last phase** | Renumbered from 010 | Rename only (the spec is not written yet) |

### Why this order

- **Kitchen role in 006.** Roles are assigned in staff admin, which is phase 6. The seeded
  `kitchen@<tenant>.demo` account moves from `waiter` to `kitchen` then. Until then the
  kitchen tablet keeps the waiter account (agreed for phase 3).
- **Manager money settings in 006.** They belong in `/manage`, behind the password re-auth
  that 006 builds. Until then every tenant keeps the default "42,00 lei" (009a), so
  nothing waits on it.
- **Accounts (10) after platform admin (9), just before multi-language.** The account
  settings page is where the language choice will live, so phase 12 only adds one field to
  an existing page. Nothing earlier depends on it: managers edit staff display names in
  006.
- **Floor and POS extras (11) after launch (7).** These are the four reversed items plus
  move-order. They are useful, but none of them blocks a restaurant's core service.
  - Move-order shares its "re-point an open order to other tables" logic with joining
    tables, so they ship together.
  - The 3D map adds the first heavy client dependency, which is better after the
    Lighthouse-checked launch.
- **Numbering.** Phases 4–8, 10 and 11 are not drafted, and 012 is not written. Only the
  approved roadmap change text needs updating ("010-i18n" becomes "012-i18n"). Spec 009
  keeps its number.

---

## 2. Platform admin plan (decision 1)

### The role (unchanged from spec 009 AC 7–9)

- A platform operator, listed in `private.platform_admins`. It has its own source of truth
  outside `tenant_members`, and it is written only by migration or seed.
- It works in `/admin` on the root host. `admin.<root>` answers with a 308 redirect to
  `/admin`. Sign-in uses `adminSignIn` and a password re-auth.
- The proxy answers 307 when signed out and 403 when the user is not an admin. Every page
  and action calls `requireAdmin()`. The admin has no access to tenant operational data.
- The demo has a one-click admin on the platform landing page only, and the nightly reset
  restores what it changed.

### Scope, narrowed

- **The platform admin sets:** the restaurant's **currency** only (ISO 4217), through
  `set_tenant_currency(tenant_id, currency)`.
  - The rule is the same as before: the change is refused while an order is open, the
    menu is relabelled without converting prices, and old orders keep their own currency.
  - It takes the same per-tenant lock as `pos_open_order`.
- **The platform admin sees:** the tenant list with read-only details. These include the
  whole money format, so a support person sees how prices look.
- **The restaurant's owner and manager set, in `/manage` (phase 6):**
  - the symbol;
  - the symbol position (prefix or suffix);
  - the space between symbol and number;
  - the decimal separator;
  - the thousands separator.

  They use `set_tenant_money_display(...)`, a security-definer function that checks
  `has_role(owner, manager)` on that tenant.

### Exact changes to approved spec 009

1. **Problem and user stories.** "A platform admin sets it" becomes "a platform admin sets
   the currency; the restaurant's owner and manager set how amounts look". Replace the
   story "As a restaurant owner or manager, I cannot change the money format" with "...I
   cannot change the currency, but I can change the symbol, its position and the
   separators in `/manage`".
2. **AC 5 (009a, access).**
   - Before: "No tenant role has an update grant or a function that writes them".
   - After: "No client has an update grant on the format columns. `currency` is written
     only by the platform admin function (009b). The display fields are written only by
     `set_tenant_money_display` for owner and manager (spec 006)."
   - pgTAP in 003c1 keeps proving that direct writes fail with 42501 for every role. The
     owner and manager function, and its tests, arrive with 006.
3. **AC 9 and AC 10 (009b).**
   - `set_tenant_money_format` becomes `set_tenant_currency`, and the form has only the
     currency picker. Its live preview shows sample amounts in the new currency with the
     tenant's current display fields.
   - The form still states "relabels without converting; refused while an order is open".
4. **AC 12 (tests).**
   - The platform admin e2e changes the currency to EUR only. The public menu shows
     "1.234,50 EUR"-style output: the display fields are unchanged, and the symbol falls
     back to the ISO code until a manager sets one. JSON-LD has `priceCurrency` EUR.
   - Setting "€", prefix with a space, moves to the 006 manager e2e.
   - Add pgTAP: an owner or manager cannot call `set_tenant_currency`.
5. **Currency change and the symbol.** When the currency changes, the stored symbol may no
   longer fit (for example "lei" on EUR). Rule: changing the currency resets
   `currency_symbol` to the ISO code. The manager then picks a symbol in `/manage`. This
   prevents "42,00 lei" being shown for euros.
6. **ROADMAP line for phase 9.** "The platform admin role, the `/admin` area with the
   tenant list and read-only details, and the **currency** per restaurant". The phase 6
   line adds: "money display settings (symbol, position, separators) for owner and
   manager".
7. **Roadmap change of 2026-12-24.**
   - The money line keeps "always the restaurant's format, never the user's language".
   - "010-i18n" becomes "012-i18n", with the rule's wording unchanged.

### Changes to 009a inside 003c1

**None in code.** The columns, defaults, trigger, formatter, callers and golden test stay
as approved. Only AC 5's wording changes (point 2 above). The 003c1 tests already prove
that no client can write the columns, which still holds until 006. No in-flight PR is
redirected.

---

## 3. Requirements per decision

### D2: a custom tip on every way of paying (amendment to amendment 4, delivered in 003c2)

- **Users:** waiter, manager and owner on the bill screen.
- **What they can do:** every payment form has a tip input with a custom amount. That
  covers Pay the rest, an equal part and selected items.
  - Quick choices are allowed: None, 5% and 10% of the amount being paid, rounded to the
    minor unit.
  - "Custom" is always available.
- **Acceptance:**
  1. Given Pay the rest of 186,00, when the waiter enters a custom tip of 14,00 and pays by
     card, then the payment has amount 186,00 and tip 14,00. The balance becomes 0, and
     Close is enabled.
  2. Given an equal split of 3, when part 1 is paid with a 10% tip, then the tip is
     computed on part 1's amount, and the other parts are unchanged.
  3. Given an item payment of 2 beers (24,00), when a custom tip of 6,00 is added, then
     the payment has amount 24,00 and tip 6,00, and the beers show as paid.
  4. Given cash, then the change shown is received − (amount + tip).
  5. Given a tip above the cap (1 000 000 minor units) or a negative tip, then it is
     refused with a clear message.
- **Data:** none new. Amendment 4 already stores `tip_minor` on every payment kind.
- **Left out:** tip pooling and tip reports (phase 6 stats can sum tips by currency), and
  tips without a payment.

### D3: move an order to another table (phase 11)

- **Users:** waiter, manager and owner (host read-only in phase 3; revisit with the host
  screens).
- **What they can do:** from the order screen, "Move to table…" lists the free tables of
  any area. Picking one moves the open order there.
- **Acceptance:**
  1. Given an open order on table 7 and table 12 free, when the waiter moves it, then table
     12 shows the order's state and table 7 is Free, on every device within seconds.
  2. Given the move, then the lines, payments, split, number and version history stay with
     the order. Station tickets show the new table label live.
  3. Given table 12 already has an open order, then it is not offered. Merging orders is
     joining (below).
  4. Given a stale version, then the move is refused with "This order changed, refreshed".
  5. Given a host or a member of another tenant, then the move is refused (pgTAP).
- **Data:** `orders.table_id` changes through a version-checked function. The one open
  order per table index still holds. An audit field (`moved_at`) is optional.
- **Left out:** moving single lines between orders, and moving a closed order.

### D4: joining tables, Hot and Cold stations, the 3D map, staff search (phase 11)

**Joining tables**
- **Users:** waiter, manager and owner.
- **What they can do:** select two or more tables in an area and join them. The group holds
  one order. "Separate" undoes the join.
- **Acceptance:**
  1. Given tables 7 and 8, with at most one open order between them, when joined, then the
     map draws them linked with one state and the label "7+8", and the order belongs to the
     group.
  2. Given both tables have open orders, then the join is refused. Merging two orders is
     out of scope.
  3. Given the group's order closes, then the group separates by itself, and both tables
     are Free.
  4. Given "Separate" while an order is open, then the order stays on the first table.
- **Data:** a `table_groups` table (tenant_id, RLS, member read, writes through functions)
  with its member tables. Each table belongs to at most one group.
- **Left out:** joining across areas, and the 3D view of joins.

**Hot and Cold stations**
- **What changes:** the kitchen splits into Hot and Cold. The bar stays.
  - A category's station is `hot`, `cold` or `bar`. The existing `kitchen` becomes `hot`.
  - The kitchen display has filters for All, Hot and Cold. `/pos/bar` is unchanged.
- **Acceptance:**
  1. Given a category set to Cold, when its items are sent, then they show under Cold and
     under All, not under Hot.
  2. Given an order with hot and cold items in one send, then the station shows two tickets,
     one per station, as in spec 003's ticket rule.
  3. Given the 006 menu admin, then a manager can set a category's station.
- **Data:** the station check changes, with a migration from `kitchen` to `hot`. The seed
  marks salads and desserts as Cold.
- **Left out:** per-item stations and routing rules.

**3D map**
- **What it is:** a read-only 3D view of the same area data: shapes, sizes, the bar, stools,
  walls and the entrance. It sits behind a 2D / 3D switch, and the choice is remembered per
  device.
- **Acceptance:**
  1. Given the 3D view, then every table shows its state with a text label, and tapping a
     table selects it as in 2D.
  2. Given the 2D view, then no 3D code is downloaded. The view loads lazily, and the
     `/pos` Lighthouse performance does not drop.
  3. Given a device without WebGL, then the 3D option is hidden.
- **Data:** none new.
- **Left out:** editing in 3D, and the floor-plan builder beyond the 006 2D editor.

**Staff search (top bar)**
- **What it is:** one search box in the `/pos` top bar. It finds tables by label, open
  orders by number, and menu items by name.
- **Acceptance:**
  1. Given "7", then table 7 and order #7 are offered, and choosing one opens it.
  2. Given "tira", then Tiramisu is offered with its sold-out state, and a waiter can mark
     it sold out from the result.
  3. Given the keyboard, then the search opens with "/", and results are reachable with the
     arrow keys.
- **Data:** none new. It reads the existing loaders. Matching follows amendment 2's rules
  (exact for numbers).
- **Left out:** searching closed orders, guests or reservations.

### D5: accounts (phase 10) and the kitchen role (phase 6)

**Kitchen role (in 006)**
- **What changes:** a new tenant role `kitchen`.
  - It can open only `/pos/kitchen` and `/pos/bar`, where it can make station transitions,
    Bump and Recall.
  - It cannot open orders, take payments, void anything or switch items to sold out.
  - Staff admin assigns it.
- **Acceptance:**
  1. Given a kitchen user, when they open `/pos`, then they are sent to `/pos/kitchen`.
     Opening the table map or an order returns 403.
  2. Given a kitchen user, then calling the record-payment or open-order function fails
     (pgTAP 42501).
  3. Given the seed, then `kitchen@<tenant>.demo` has the role `kitchen`.
- **Data:** the role check gains `kitchen`. `STAFF_AREAS` gets a per-route rule for
  `/pos/kitchen` and `/pos/bar`. The write functions' role lists are reviewed.

**Accounts (phase 10, new)**

Proposed scope; see Q-C:
- **Users:** every signed-in staff member. Platform admins also get it.
- **What they can do:** a "My account" page, reached from the user chip, with:
  - **Profile:** display name and email, read-only.
  - **Password change:** current password plus the new one twice.
  - **Settings:** a section that holds user preferences. It ships empty or with one
    harmless preference, and phase 12 adds the display language there.
  - **Forgot password:** a reset email from the login page. It works outside demo mode
    only.
- **Acceptance:**
  1. Given a signed-in waiter, when they change their display name, then the header, their
     tickets and the orders list show the new short name.
  2. Given the wrong current password, then the change is refused.
  3. Given `DEMO_MODE=true`, then password change and forgot password are disabled for the
     seeded demo accounts, with a note saying why. This keeps the shared demo usable (Q10,
     plan 001's follow-up).
  4. Given `DEMO_MODE=false`, then forgot password sends a Supabase Auth reset email, and
     the link sets a new password.
- **Data:** a `user_settings` table (user_id primary key; the user reads and writes only
  their own row). The display name stays per tenant in `tenant_members`; editing it here
  updates the current tenant's row only.
- **Left out:** deleting an account, changing email, two-factor auth, and avatars.

### D6: reservation notifications (in 004)

- **Users:** a guest booking online, and staff creating a booking in `/pos`.
- **What they can do:** the phone number is **required** on every booking. The guest
  chooses how to be notified: **Email**, which is the default and makes email required, or
  **Phone**.
- **Notifications:**
  - the booking confirmation;
  - a cancellation by staff;
  - a change of time or table by staff.
- **Acceptance:**
  1. Given a booking without a phone, then it is refused, online and in `/pos`.
  2. Given channel Email, then a confirmation goes to that address with the booking
     details, the private manage link and the restaurant's phone.
  3. Given channel Phone, then the notification goes through the phone channel, whose
     behaviour depends on Q-A.
  4. Given demo mode, then no real message leaves the system. Each one is written to an
     outbox that staff can view in `/pos` reservations, so a recruiter can see it. This also
     closes a spam path: a public form that emails any address.
  5. Given the notifications, then they are sent from the server after the booking commits,
     a failure never blocks the booking, and each attempt is logged with its status.
- **Data:**
  - `reservations.phone` (required);
  - `reservations.email` (required when the channel is email);
  - `reservations.notify_channel` (`email` or `phone`);
  - a `notifications` outbox (tenant_id, RLS, member read; written by server code only).
- **Provider:** behind a small interface, `sendEmail` and `sendSms`. Email uses a
  transactional provider. The dependency needs a one-line reason in the PR, and it is
  switched off in the demo. Phone follows Q-A.
- **Left out:** reminders before the booking, two-way replies, and marketing messages.

---

## 4. Changes to work in flight

| Work | Change | Why it can't wait, or why it can |
| --- | --- | --- |
| Amendment 4 (approved), 003c2 T11 and T12 | Add D2's tip input on all three payment forms, plus its acceptance points | The data already supports it. 003c2's UI is not built yet, so changing the amendment now avoids building the bill screen twice. No change to 003c1 or T10a |
| Spec 009 (approved), 009a in 003c1 / T10b | Only the AC 5 wording (§2, point 2) | No code changes. The 003c1 PR is not redirected |
| Spec 009 (approved), 009b (phase 9) | §2, points 1 and 3–6 | Not started, so there is no cost |
| Roadmap change of 2026-12-24 (approved) | "010-i18n" becomes "012-i18n"; the ROADMAP lines for phases 6, 9, 10 and 11 | Docs only |
| Amendment 1 (`kitchen@` as waiter) | Unchanged in phase 3. 006 switches the account to `kitchen` | No redirection |
| 003a and 003b | None | — |

---

## 5. Questions for the owner (one line each, with my recommendation)

- **Q-A, phone notifications:** notifying by phone needs SMS or WhatsApp, and the roadmap
  rules out Twilio. **Recommend:** the phone is always required and stored. Notifications
  go by email now. The phone channel sits behind a provider interface: a logged stub in
  the demo, and a real provider only if you lift the "no Twilio/SMS" non-goal.
- **Q-B, queue phone:** should the queue (005) follow the reservation rule? **Recommend:**
  no. In the queue the phone stays optional and staff-only, and notifications go by Web
  Push and the live page (Q13), so walk-ins aren't slowed down.
- **Q-C, "Account":** does it mean profile, password change and user settings, plus forgot
  password outside the demo? **Recommend:** yes, as phase 10, with password changes
  disabled for the shared demo accounts.
- **Q-D, email in the demo:** **Recommend:** no real emails from the public demo. Messages
  go to a visible outbox, and a real provider is used only when `DEMO_MODE` is off.
- **Q-E, currency symbol after a currency change:** **Recommend:** it resets to the ISO
  code ("EUR") until the manager sets a symbol in `/manage`, so euros never show as "lei".
