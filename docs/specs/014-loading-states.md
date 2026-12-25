# Spec 014: Loading states with animated skeletons

Author: tech lead, from the product brief of 2026-12-25 (product owner agent) · Status: approved (product owner agent, 2026-12-25)

Builds on issue #202 (design-system components). Delivered with #202, after phase 9 (006f)
and before phase 10 (009 amendment 3).

## Problem

Today 16 route `loading.tsx` files exist. Only 8 show a placeholder, each one an `animate-pulse`
block drawn by hand, and most `/manage` pages have no loading state at all. When a page or a
section loads, a guest or staff member sees a blank area or a jump when the content arrives.
On the POS, a flashing placeholder during a refresh would interrupt staff at work.

## User stories

- As a guest on the public menu or booking page, I want to see that content is coming, so that
  I don't think the page is broken.
- As a manager in `/manage`, I want a placeholder shaped like the stats or the list, so that the
  page doesn't jump when the figures arrive.
- As a waiter, cook or host, I want refreshes on the POS, kitchen display and queue screens to
  update in place, so that nothing flashes while I work.
- As a screen-reader user, I want to hear once what is loading, and not hear the placeholder
  shapes.
- As a user who prefers reduced motion, I want a still placeholder.

## Acceptance criteria

### Components

1. `apps/web/components/ui` has the skeleton primitives `Skeleton.Line` (a text line, width as a
   percentage), `Skeleton.Block` (any box, with a radius token) and `Skeleton.Circle`.
2. It has one composed skeleton per real component, and no more:
   - `CardSkeleton`;
   - `DataTableSkeleton` (a `rows` prop and the same columns as `DataTable` from #202);
   - `ListRowsSkeleton`;
   - `StatBlockSkeleton`;
   - `TableMapSkeleton` (the area grid with neutral tiles);
   - `KdsTicketSkeleton`.

   StatusPill has no skeleton of its own; a pill-sized `Skeleton.Block` stands in for it.
3. Each composed skeleton uses the same layout primitives as the component it stands for. For the
   same props it renders the same number of rows and columns, so the sizes match.
4. Skeletons are built only from tokens. There are no raw hex values and no default Tailwind
   palette.

### Where skeletons appear

5. Given any route with a `loading.tsx`, when it loads, a skeleton shaped like the page's content
   is shown. This covers:
   - the 16 existing files, with the 8 hand-drawn ones replaced;
   - a new `loading.tsx` for every `/manage` page that has none.
6. Given a Suspense boundary inside a page that streams data, when it is pending, its fallback is
   a composed skeleton.
7. Given a form submit or a POS action, when it is pending, no skeleton is shown:
   - the button shows its pending label ("Saving…", "Sending…");
   - it stays disabled and keeps its width;
   - the item being changed shows its pending state.
8. Given the activity log, when "Load 50 more" is pending, 3 `DataTableSkeleton` rows are shown
   below the list and the existing rows stay.
9. Given the stats page, when Refresh is pending, the current numbers stay with an "Updating…"
   text label next to "Up to HH:MM". No skeleton is shown.
10. Given a polling or Realtime refresh on the POS, the kitchen and bar display, the queue screens
    or the TV screen, when new data arrives, the content updates in place. A skeleton is never
    shown.

### Motion and accessibility

11. The animation is a pulse (an opacity change), not a shimmer.
12. `docs/design/tokens.json` gains three tokens:
    - a `skeleton` colour equal to `surface-sunken`, in light and dark;
    - `motion.skeleton-duration`: 1.6 s, ease-in-out, infinite;
    - `motion.skeleton-delay`: 150 ms.

    They become `--hm-` CSS variables like the other tokens. `docs/design/README.md` gains a
    "Loading" section with these rules and one reference example.
13. Given `prefers-reduced-motion: reduce`, the placeholder is static, with no animation.
14. The loading region has `aria-busy="true"` and one visually hidden `role="status"` label,
    "Loading <what>…" (for example "Loading orders…"). The skeleton shapes are `aria-hidden`.
    When the content arrives, `aria-busy` is removed.
15. The skeleton reserves the final width and height. Cumulative layout shift is 0.1 or less on
    the public menu, the POS table map and the `/manage` stats page.
16. A skeleton never imitates a status colour. The tiles in `TableMapSkeleton` are neutral and
    show no status.

### Timing

17. The skeleton fades in after 150 ms (a CSS animation delay), so a load faster than that shows
    nothing.
18. There is no minimum time on screen. Real content is never held back.
19. Given a load still pending after 10 s, the status label changes to "Still loading…" and a
    "Try again" button refreshes the route.
20. An error goes to the route's `error.tsx`, as today.

### Offline

21. Offline never shows a skeleton. The cached content stays, with a persistent text banner that
    uses the `Notice` component from #202. The offline order queue, its wording and the sync
    state belong to 007.

### Tests

22. One parametrised Vitest test runs over the list of routes. It checks that every `loading.tsx`
    renders `aria-busy="true"` and the `role="status"` label.
23. For each composed skeleton, a Vitest test checks that it has the same rows and columns as its
    real component for the same props.
24. Playwright checks three things:
    - with reduced motion emulated, no skeleton animates;
    - CLS is 0.1 or less, measured with a `PerformanceObserver`, on the three pages in AC 15;
    - a POS poll refresh shows no skeleton.

    No pixel snapshots.

## Out of scope

- Progress bars for uploads (the app has no uploads).
- A route progress bar at the top of the page.
- Spinners as a general pattern. They appear only inside pending buttons, if #202 provides one.
- Skeletons for third-party embeds.
- The offline order queue and sync behaviour (007).
- Translating the labels (phase 14, i18n). English for now.

## Screens and flows

No new canvas frames. The "Loading" section in `docs/design/README.md`, with its reference
example, is the source of truth. If the owner wants frames later, they are drawn on the canvas
and synced; agents don't draw them.

## Data

None. No schema or server changes.

## Delivery

One part, together with #202, in at most 50 files. That covers the components and tokens plus
about 20 `loading.tsx` files. If it doesn't fit, it is split into:

1. components, tokens and the README section;
2. adoption in the routes, the client-side waits and the tests.

## Open questions

- None. Every decision is taken in the product brief of 2026-12-25.
