# Spec 002: Public menu

Author: product owner (drafted by tech lead) · Status: approved · Phase 2 of 7 (see `docs/ROADMAP.md`)

## Problem

A guest sits down, scans the QR code on the table and wants to see what the
restaurant serves, what it costs, and what is in each dish, on a phone, often
on a weak connection. Someone searching for the restaurant online should find
its page with its address, opening hours and menu. The manager needs a QR code
to print for the tables.

Phase 1 already shows the restaurant name and a plain menu list at
`/r/[tenant]`. This phase turns that into a real public page and QR menu.

## User stories

- As a **guest at a table**, I scan the QR code and see the menu by category
  within a second or two on my phone, without logging in or installing anything.
- As a **guest with an allergy**, I see each dish's allergens and can open a
  dish to read its full description.
- As a **guest planning a visit**, I see the address, phone and opening hours,
  and whether the restaurant is open right now.
- As a **manager**, I open `/manage`, get the QR code for my menu, and download
  it to print.
- As the **restaurant**, my page shows up in search results with the right name,
  description and a link preview when shared.

## Acceptance criteria

### Public restaurant page (`/r/[tenant]`)
1. Shows the restaurant name, a short description, address, phone (as a
   `tel:` link) and the weekly opening hours.
2. Shows "Open now" or "Closed" (text, not colour alone), with the next
   opening or closing time, computed in the tenant's timezone. The logic is a
   pure function in `apps/web/lib/domain/` with Vitest tests. The tests cover
   hours that pass midnight, closed days and the switches to and from
   summer time (DST).
3. Has a clear link to the menu (`/r/[tenant]/menu`).

### QR menu (`/r/[tenant]/menu`)
4. Lists the available categories in `sort_order`. Items within each category
   are also in `sort_order`. Each item shows its name, a short description,
   its price formatted as in the design README ("42,00 lei", mono, tabular
   figures) and its allergen and dietary labels.
5. A category bar sticks to the top and jumps to each category. It works
   without JavaScript (anchor links); JavaScript may only add things on top,
   such as highlighting the current category.
6. Unavailable items are still shown, muted, with a "Sold out" label.
   Categories with no items are hidden.
7. Allergens use the 14 EU allergens (Regulation 1169/2011), shown as text
   labels, optionally with an icon. Dietary labels are `vegetarian`, `vegan`
   and `spicy`. Items with no allergens show nothing, not "none".
8. Tapping an item opens `/r/[tenant]/menu/[itemId]`, a page with the full
   description, the full allergen list with names, and a back link. Sharing
   that link opens the page directly. An unknown item, or an item that
   belongs to another tenant, returns 404.
9. Works the same through the subdomain (`bistro.localhost:3000/menu`) and the
   path (`localhost:3000/r/bistro/menu`).

### Fast on mobile
10. The public page, the menu and the item page are Server Components and are
    cached with Next.js Cache Components (`"use cache"` with a tenant cache
    tag). The menu page sends no client JavaScript except optional progressive
    enhancement.
11. Lighthouse on a mobile profile, against a production build, scores at
    least 90 for performance, 95 for accessibility and 95 for SEO on
    `/r/bistro/menu`. The scores are recorded in the PR.
12. There are `loading` states and no layout shift when the content loads
    (CLS below 0.1).

### SEO
13. `generateMetadata` on all three routes sets the title, the description,
    a canonical URL (path form on `NEXT_PUBLIC_SITE_URL`) and Open Graph tags.
14. The public page has JSON-LD for a schema.org `Restaurant` (name, address,
    telephone, opening hours, `hasMenu`). The menu page has JSON-LD for a
    schema.org `Menu` with its sections and items.
15. `sitemap.xml` lists every tenant's public page and menu. `robots.txt`
    allows these routes and disallows `/r/*/pos`, `/r/*/manage` and
    `/r/*/login`. Pages for unknown tenants return 404 and are not indexed.

### QR code in `/manage`
16. `/r/[tenant]/manage/qr` (owner and manager only, as with the rest of
    `/manage` today) shows a QR code for the tenant's menu URL. The URL is
    built on the server from `NEXT_PUBLIC_SITE_URL` and the route tenant,
    never from client input.
17. The manager can download the code as SVG and as PNG (at least 1024 px).
    A print view fits one code with the restaurant name and "Scan for the
    menu" on an A6 card.
18. Generating the QR code needs no network call to a third-party service.

### Data
19. Migration adds to `tenants`: `description` (≤ 500 characters),
    `address`, `phone` and `og_image_url` (all nullable). Anonymous users
    can read them through the existing public read policy, or a narrowed one.
20. A new table, `opening_hours` (`tenant_id`, `weekday` 0–6, `opens_at`,
    `closes_at`; closing time may be past midnight; more than one row per day
    is allowed for split shifts). It has RLS, anonymous users can read it,
    and only `owner` and `manager` of that tenant can write it.
21. `menu_items` gains `allergens text[]` and `dietary text[]`, each limited to
    its fixed list of codes by a check constraint. The codes live in
    `packages/shared` as constants with Zod schemas.
22. pgTAP: anonymous users can read tenant A's opening hours and new public
    fields but cannot write them; a manager of tenant B cannot write tenant
    A's opening hours; invalid allergen codes are rejected.
23. The seed gives both tenants a description, address, phone and realistic
    opening hours (one with hours past midnight, one with a closed day), and
    allergens and dietary labels on the menu items.

### Tests
24. Playwright tests: the public page shows hours and the open/closed state;
    the menu shows categories, prices and allergens; the item page opens and
    returns 404 for another tenant's item; the menu works by subdomain;
    `/manage/qr` works for a manager and is forbidden to a waiter; the SVG
    download works; `sitemap.xml` and `robots.txt` return what criteria 13–15
    require.

## Out of scope

- Editing the menu, the opening hours or the restaurant profile in `/manage`
  (phase 6). In this phase, the data comes only from the seed.
- Dish photos and image upload (phase 6, Supabase Storage).
- Ordering from the menu, or a per-table QR code that identifies the table
  (later; this phase uses one menu URL per tenant).
- Translating the menu or interface into other languages, and multi-currency
  menus.
- The `/manage` password re-auth token (phase 6).

## Screens and flows

- **Public page:** header with name and description, then an "Open now /
  Closed · opens at 12:00" line, a "See the menu" primary button (the single
  brand fill), address and phone, then the opening-hours table with today
  highlighted by weight and a "Today" label.
- **Menu:** sticky category chips, then category sections. Each item row has
  the name and price on one line, the description in two lines at most, then
  the allergen and dietary labels. Sold-out rows are muted and labelled.
- **Item page:** the name, the price, the full description and the allergen
  list, plus a back link to the menu at the same category.
- **Manage, QR code:** a large QR code, the menu URL as text, the buttons
  "Download SVG", "Download PNG" and "Print".

Follow `docs/design/README.md`. The `focus` token is not wired into
`globals.css` yet. This phase wires it in, because the menu needs visible
keyboard focus.

## Data

| Entity | Change | Read | Write |
| --- | --- | --- | --- |
| `tenants` | + `description`, `address`, `phone`, `og_image_url` | anonymous (public fields) | owner, manager |
| `opening_hours` | new | anonymous | owner, manager of that tenant |
| `menu_items` | + `allergens`, `dietary` | anonymous | owner, manager |

## Decisions (product owner, 2026-12-20)

- One QR code per tenant, pointing to `/r/[tenant]/menu`.
- Sold-out items are shown with a label, not hidden.
- The QR code is generated on the server with the `qrcode` npm package. The
  PR must give a one-line reason for the new dependency.
- Canonical URLs use the path form, because subdomains depend on DNS and are
  not available on Vercel Hobby without a custom domain.

## Open questions

- None blocking.
