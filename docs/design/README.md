# Horeca Manager — design system

Horeca Manager is a management platform for restaurants and bars: POS, table
map, kitchen display, reservations and a live queue, plus each restaurant's
public page and QR menu. The look is **warm, calm and premium**: a restaurant
with linen tablecloths, not a fast-food kiosk. Warm neutrals carry almost
every screen; a deep bordeaux and a touch of brass give it character.

## Principles

1. **Neutral first, colour with meaning.** 90% of every screen is `canvas`,
   `surface` and `ink`. `brand` appears once per view as a fill (the main
   action or the selected item). Status colours appear only when something
   has that status.
2. **Readable at arm's length.** POS and kitchen screens are used on tablets
   in a busy room. Text never goes below `body-sm`; numbers use the mono face
   with tabular figures.
3. **Status is never colour alone.** Every table state, order state and queue
   state has a label or an icon next to its colour.
4. **Both themes are first-class.** Dark mode is for dim dining rooms and
   bars at night, not an afterthought. Every pair below is tested in both.

## Colour

All colours are semantic tokens with a `light` and a `dark` value. Use the
token name, never the hex.

### Neutrals

| Token | Use |
| --- | --- |
| `canvas` | Page background |
| `surface` | Cards, panels, table tiles, order sheet |
| `surface-raised` | Popovers, menus, modals, toasts (with `shadow-lg`) |
| `surface-sunken` | Inputs, segmented controls, alternate rows |
| `line` | Hairline dividers and card borders (decorative) |
| `line-strong` | Borders of inputs, checkboxes, outline buttons |
| `ink` | Primary text and icons |
| `ink-muted` | Secondary text |
| `ink-subtle` | Placeholders, helper text, disabled labels |

### Brand and accent

- **`brand` — Bordeaux.** Primary button, selected navigation item, active
  table outline. Text on it is `on-brand`. Hover is `brand-hover`. As text
  (links, active tab) use `brand-ink`; as a background tint use `brand-soft`.
- **`accent` — Brass.** Small premium highlights: featured menu items,
  rating stars, the "bill requested" table state. Text on it is `on-accent`
  (dark in both themes). As text use `accent-ink`; tint `accent-soft`.

Never put brand and accent fills next to each other at the same size: brass
works as a highlight against bordeaux or neutrals, not as a second primary.

### Status

Each status has four tokens: the fill (`success`), text on the fill
(`on-success`), a tint (`success-soft`) and text for use on surfaces or on
the tint (`success-ink`). Same pattern for `warning`, `danger`, `info`.

| Status | Means |
| --- | --- |
| `success` | Free table, confirmed reservation, order ready |
| `warning` | Long wait in the queue, delayed order, low stock |
| `danger` | Errors, destructive actions (void, cancel), needs attention |
| `info` | Reserved table, upcoming reservation, queue notices |

Badges use the tint with the `-ink` text (`success-soft` + `success-ink`).
Solid fills are for strong signals only (a table tile on the map, a toast).

### Table map states

Aliases so the table map reads the same everywhere:

| Token | State | Tile |
| --- | --- | --- |
| `table-free` | Free | `surface` tile, `table-free` outline and dot, label "Free" |
| `table-seated` | Seated, order open | `brand-soft` tile, `table-seated` outline, guest count and time seated |
| `table-reserved` | Reserved within 60 min | `info-soft` tile, `info-ink` reservation time |
| `table-bill` | Bill requested | `accent-soft` tile, `table-bill` outline, receipt icon |
| `table-attention` | Needs a waiter | `danger-soft` tile, `table-attention` outline, bell icon |

### Focus and overlays

- Keyboard focus: a 2px gap in the current surface colour, then a 2px ring in
  `focus` (`0 0 0 2px var(--hm-surface), 0 0 0 4px var(--hm-focus)`).
- Modals and drawers sit on `scrim`.

### Contrast

Checked with WCAG 2.1 in both themes:

- `ink`, `ink-muted`, `ink-subtle` and every `-ink` token reach 4.5:1 on
  `canvas`, `surface`, `surface-raised` and `surface-sunken`.
- Every `on-*` token reaches 4.5:1 on its fill; every `-ink` token reaches
  4.5:1 on its `-soft` tint.
- `line-strong` and every fill reach 3:1 on `canvas` and `surface`.
- `line` is below 3:1 by design: never the only edge of a control.

## Type

- **Geist** (sans) for all interface text.
- **Instrument Serif** (display) only for large headings on public pages and
  marketing: restaurant name, menu section titles. Never in the POS.
- **Geist Mono** for prices, order numbers and kitchen tickets, with
  `font-variant-numeric: tabular-nums`.

All three are on Google Fonts; load them with `next/font/google`.

| Style | Size / line | Weight | Use |
| --- | --- | --- | --- |
| `display-xl` | 56 / 60 | 400 serif | Restaurant name on the public page |
| `display-lg` | 40 / 44 | 400 serif | Menu section titles, landing headings |
| `title` | 22 / 28 | 600 | Page titles in POS and `/manage` |
| `heading` | 17 / 24 | 600 | Card and dialog titles |
| `body` | 15 / 22 | 400 | Default text |
| `body-sm` | 13 / 18 | 400 | Captions, meta, table footers |
| `label` | 13 / 16 | 500 | Buttons, form labels, badges |
| `price` | 15 / 20 | 500 mono | Prices and totals |
| `ticket` | 28 / 32 | 600 mono | Order numbers on the kitchen display and queue screen |

## Spacing, radius, elevation

- Spacing on a 4px base: `space-1` 4, `space-2` 8, `space-3` 12, `space-4` 16,
  `space-6` 24, `space-8` 32, `space-12` 48.
- Radius: `radius-sm` 6 (badges), `radius-md` 10 (buttons, inputs, table
  tiles), `radius-lg` 16 (cards, modals), `radius-pill` (pills, round tables).
- Elevation: `shadow-sm` for resting cards in light mode, `shadow-lg` for
  floating layers. In dark mode, elevation comes from the lighter
  `surface-raised`; shadows stay subtle.
- Touch targets in the POS are at least 44×44px.

## Do and don't

- Do: one `brand` button per view; everything else quiet (outline with
  `line-strong`, or text buttons in `ink`).
- Do: show prices as `price` in mono, with the currency after the number
  ("42,00 lei").
- Don't: gradients, glow effects, coloured shadows, emoji as status.
- Don't: use `danger` for anything that isn't an error or a destructive action.
- Don't: tint whole pages with `brand-soft`; tints are for rows, tiles and badges.

## Using it in the Next.js app

Tokens become CSS variables prefixed `--hm-` (`--hm-canvas`, `--hm-brand`, …)
with the light values on `:root` and the dark values on `[data-theme="dark"]`.
Dark mode is opt-in through `data-theme` only; following the OS setting
(`prefers-color-scheme`) is planned, not wired yet. Map them in
Tailwind v4 with `@theme inline` so classes read `bg-surface`, `text-ink`,
`border-line-strong`, `bg-brand text-on-brand`. Components never use raw hex
values or Tailwind's default palette.

Wired into `globals.css`: `focus`, as `--hm-focus` (light and dark), mapped to
`--color-focus`, and the `focus-ring` utility. The utility draws the keyboard ring
from the focus rule above (a 2px gap, then a 2px `focus` ring) and applies only on
`:focus-visible`. The gap defaults to `canvas`. Inside a card, set
`[--focus-gap:var(--hm-surface)]` on the element.

The `table-*` states (`free`, `seated`, `reserved`, `bill`, `attention`) are wired too, light and dark, as `--hm-table-*`
mapped to `--color-table-*` (`bg-table-free`, `text-table-seated`). Not wired yet: the `space-*` scale. Add it to
`globals.css` with the first screen that needs it. Until then, Tailwind's default 4px spacing (`p-4` = `space-4`) matches
the scale. `globals.css` also has radii the table above doesn't list
(`field`, `ticket`, `card`, `dock`) and a `shadow-selected`.

## Components

Screens are built from `apps/web/components/ui` (import from `@/components/ui`). Do not
restyle a table, select, notice, tab bar or empty state by hand in a feature component.

Layers, top to bottom: pages and loaders (fetch data, call Server Actions) → feature
components (render props) → `ui` primitives → `lib/domain` for the rules. Components under
`apps/web/components/**` may not import `@/lib/supabase/*`, `server-only`, or values from
`@/lib/manage/*` (types are fine with `import type`); ESLint enforces this. Test files are exempt.

| Component | Use it when |
| --- | --- |
| `Button`, `buttonClasses()` | Any action. One `primary` per view. `buttonClasses()` styles a link as a button. |
| `Card` | A surface that groups content (`panel`, `ticket`, `inset`). |
| `Badge`, `StatusPill` | A short label; `StatusPill` for table and order status (icon plus text). |
| `Input`, `Label`, `FieldError` | A one-line text field with label, hint and error. |
| `Textarea` | A multi-line field; `counter` shows "used / max" with `maxLength`. |
| `Select` | A native choice list with label, hint and error; controlled or uncontrolled. |
| `Checkbox` | One yes/no choice that is submitted with a form. |
| `CheckboxGroup` | Several related checkboxes under one legend, hint and error. |
| `Switch` | A setting that is on or off and applies as a state (shows On/Off words). |
| `Notice` | A message in the page: `info`, `success`, `warning`, `danger`; icon plus word, never colour alone. |
| `PendingButton` | A submit or action button for a pending server call: shows its pending label ("Saving…"), stays disabled and keeps its width. No skeleton. |
| `EmptyState` | A list or view with no data yet: icon, title, text, optional action. |
| `DataTable` | Records in rows and columns (real `<table>`). Scrolls sideways on phones with a sticky first column; `hideBelow` drops minor columns. |
| `DescriptionList` | Label and value pairs (a bill summary, a record's details). |
| `LinkTabs` | Tabs whose state lives in the URL (`?tab=`); `aria-current="page"`. |
| `Tabs` | Tabs that switch content in place; arrow keys, `aria-selected`, optional panels. |
| `Skeleton.Line/Block/Circle`, `CardSkeleton`, `DataTableSkeleton`, `ListRowsSkeleton`, `StatBlockSkeleton`, `TableMapSkeleton`, `KdsTicketSkeleton` | Loading placeholders. Always inside a `LoadingRegion`; see "Loading". |
| `LoadingRegion` | The wrapper of a placeholder: `aria-busy`, one hidden status label, delayed fade-in, "Try again" after 10 s. |
| `Modal` | A blocking dialog with focus trap and Escape. |
| `TopBar`, `StaffNav` | The page header and the staff navigation. |
| `icons` | Decorative 24px stroke icons; pass `aria-label` to make one meaningful. |

## Loading

Spec 014. A placeholder shows that content is coming and keeps the page from jumping when it
arrives. It is built only from tokens (`skeleton`, `skeleton-duration`, `skeleton-delay`, radius and
type tokens), never a raw colour.

**Where a skeleton appears**

- Every `loading.tsx` shows a skeleton shaped like the page. A `/manage` page whose shape differs
  from the `manage/(area)` one has its own `loading.tsx`.
- A Suspense boundary that streams its own section uses a composed skeleton as its fallback.
- **One placeholder per route.** If a route has a `loading.tsx` and the page also wraps its content in an
  outer `<Suspense>`, either both render the same composed skeleton inside the same wrapper element
  (React then keeps the DOM and the animation), or the page drops the outer Suspense. A skeleton never
  disappears and comes back during one navigation. Inner boundaries are only for sections that stream alone.
- A composed skeleton uses the same layout primitives as its real component, so the same props give the
  same rows and columns and the same size. There is one per real component: `CardSkeleton`,
  `DataTableSkeleton` (takes `DataTableColumnLayout[]` and `rows`), `ListRowsSkeleton`,
  `StatBlockSkeleton`, `TableMapSkeleton`, `KdsTicketSkeleton`. A status pill has none; use a pill-sized
  `Skeleton.Block`.

**Where it does not**

- A pending form submit or POS action: the button shows its pending label ("Saving…"), stays disabled and
  keeps its width; the item being changed shows its pending state.
- "Load 50 more": 3 `DataTableSkeleton` rows (`showHeader={false}`) below the list; the rows already there stay.
- Stats "Refresh": the numbers stay, with "Updating…" next to "Up to HH:MM".
- Polling and Realtime refreshes (POS, kitchen and bar display, queue, TV screen) update in place and never
  show a skeleton. A refresh is a client state update, or `router.refresh()` inside a transition. It never
  changes the key of a Suspense boundary or its parent, never remounts it, and a handler never calls
  `router.push` or `router.replace` to the same URL. Moving to another table is a navigation and may show one.
- A failed refresh or an offline device keeps the current content (offline wording belongs to spec 007).
- An error goes to the route's `error.tsx`.
- **A cached, prerendered page has no `loading.tsx`.** The public home page, the menu and the item page are
  served from the cache. A loading boundary above them would stream their content behind a script, and with
  JavaScript off the page would be blank. Their content is already in the HTML, so there is nothing to wait for.
  A page that reads the request (cookies, search params, a booking token) is dynamic and does have one.
- **An in-form placeholder has no `LoadingRegion` when a status line already says it.** The booking form's
  time grid shows `TimeGridSkeleton` while a day loads, next to its own "Loading times" status. A second region
  would announce the same thing twice.

**Motion**

- A pulse (opacity), not a shimmer: `skeleton-duration` 1.6 s, `ease-in-out`, infinite.
- The skeleton fades in after `skeleton-delay` (150 ms), so a faster load shows nothing. There is no minimum
  time on screen; real content is never held back.
- The appearance and the pulse are separate animations (`.skeleton-appear` on the wrapper,
  `.skeleton-pulse` on each shape). Under `prefers-reduced-motion: reduce` the pulse is off and the
  appearance is a step with no fade that still waits 150 ms.
- It is hidden with opacity only, never `display` or `visibility`, so it keeps its box.
- It reserves the final width and height. Layout shift is 0.1 or less on the public menu, the POS table
  map and the `/manage` stats page.

**Accessibility**

- `LoadingRegion` sets `aria-busy="true"` and renders one visually hidden `role="status"` label,
  "Loading <what>…". Every shape is `aria-hidden`. `aria-busy` goes when the content replaces the region.
- After 10 s the label becomes "Still loading…" and a "Try again" button appears. It reloads the document
  (`location.reload()`), because `router.refresh()` does not restart a pending navigation. The timer is a
  small client component and is cleared on unmount. `LoadingRegion` itself is a server component.
- A skeleton never imitates a status colour. `TableMapSkeleton` tiles are neutral: no state colour, icon or word.

**Reference example** (a table on `surface`, in a `loading.tsx`)

```tsx
import { DataTableSkeleton, LoadingRegion, Skeleton } from "@/components/ui";
import { ordersColumns } from "@/components/orders/columns"; // the same layout the real table uses

export default function Loading() {
  return (
    <LoadingRegion what="orders" className="space-y-4">
      <Skeleton.Line text="title" width={30} />
      <DataTableSkeleton columns={ordersColumns} rows={6} />
    </LoadingRegion>
  );
}
```

**Don't place skeletons on `surface-sunken` panels.** The `skeleton` token equals `surface-sunken`, so a
shape on one would be invisible. Put skeletons on `surface` or `canvas`.
