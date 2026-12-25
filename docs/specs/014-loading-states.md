# Spec 014: Loading states with animated skeletons

Author: tech lead, from the product brief of 2026-12-25 (product owner agent) · Status: approved (product owner agent, 2026-12-25; tech review 2026-12-25, with 8 edits applied)

Builds on issue #202 (design-system components). It starts after #202's component PR, after
phase 9 (006f) and before phase 10 (009 amendment 3). See Delivery.

## Problem

Today the route `loading.tsx` files are drawn by hand, some with an `animate-pulse` block and
some with plain text, and there is no shared skeleton component. `/manage` pages without a file of
their own fall back to the `manage/(area)` one, whatever their shape. When a page or a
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
   - every `app/**/loading.tsx` (found by glob), with the hand-drawn ones replaced;
   - a page-specific `loading.tsx` for each `/manage` page whose shape differs from the
     `manage/(area)` one.
6. Given a Suspense boundary inside a page that streams its own section, when it is pending, its
   fallback is a composed skeleton.
   - **One top-level placeholder per route.** Where a route has a `loading.tsx` and the page also
     wraps its content in an outer `<Suspense>`, either both render the same composed skeleton
     inside the same wrapper element (so React keeps the DOM and the animation), or the page drops
     its outer Suspense and relies on `loading.tsx`. The skeleton must never disappear and come
     back during one navigation.
   - Inner Suspense boundaries are only for sections that stream on their own.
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
    shown. To guarantee it:
    - a refresh is a client state update, or `router.refresh()` inside a transition, which keeps
      committed Suspense content;
    - a refresh never changes the key of a Suspense boundary or its parent, and never remounts it;
    - polling and Realtime handlers never call `router.push` or `router.replace` to the same URL.

    Moving between tables (`/pos/tables/A` to `/pos/tables/B`) is a navigation and may show the
    skeleton.

### Motion and accessibility

11. The animation is a pulse (an opacity change), not a shimmer.
12. `docs/design/tokens.json` gains three tokens:
    - a `skeleton` colour equal to `surface-sunken`, in light and dark;
    - `motion.skeleton-duration`: 1.6 s, ease-in-out, infinite;
    - `motion.skeleton-delay`: 150 ms.

    They become `--hm-` CSS variables like the other tokens. `docs/design/README.md` gains a
    "Loading" section with these rules and one reference example.
13. Given `prefers-reduced-motion: reduce`, the pulse is off and the placeholder is static.
    - The appearance (opacity 0 to 1 after `skeleton-delay`) is a separate animation from the
      pulse, with `animation-fill-mode: backwards`.
    - Under reduced motion the appearance becomes a step with no fade, and the 150 ms delay
      stays (AC 17).
    - While invisible, the skeleton keeps its box: it is hidden with opacity, never with
      `display` or `visibility`, so AC 15 holds.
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
    "Try again" button appears.
    - The timer is a small client component inside the (server) `loading.tsx`. It is cleared when
      the fallback unmounts.
    - "Try again" reloads the current URL with a full document load (`location.reload()`), because
      `router.refresh()` does not restart a navigation that is still pending.
20. An error goes to the route's `error.tsx`, as today.

### Failed refreshes and offline

21. When a poll or Realtime refresh fails, or the device is offline, the current content stays
    (AC 10). The offline banner, the offline order queue and its wording belong to 007.

### Tests

22. One Vitest test builds its route list by globbing `app/**/loading.tsx`, so a new route is
    covered without editing a list. It fails if a file does not render `aria-busy="true"` and the
    `role="status"` label. Announcements themselves are not tested, only the attributes.
23. For each composed skeleton, a Vitest test checks that it has the same rows and columns as its
    real component for the same props.
24. Playwright checks three things:
    - **Reduced motion:** under `emulateMedia({ reducedMotion: "reduce" })`, the computed
      `animation-name` of the pulse is `none`.
    - **Layout shift:** on a hard load in Chromium, on the seeded tenant, the sum of the
      `layout-shift` entries without `hadRecentInput`, from navigation start until the content's
      test id is visible, is 0.1 or less on the three pages in AC 15.
    - **No skeleton on refresh:** a `MutationObserver` records any `[aria-busy="true"]` or skeleton
      test id. A real refresh is triggered: a second page writes an order through the POS and the
      test waits for the Realtime update, or the poll is reached by advancing the clock with
      `page.clock`. The observer must record nothing.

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

014 starts after #202's component PR, which brings `DataTable` and `Notice`. `DataTableSkeleton`
takes its columns from `DataTable`'s props, so it can only be built after it.

1. **Part 1:** the skeleton primitives, the composed skeletons, the tokens and the README
   "Loading" section. The README example shows a skeleton on `surface` and says not to place
   skeletons on `surface-sunken` panels, where they would not be visible.
2. **Part 2:** adoption per area, in or after #202's PR for that area, so the two never edit the
   same files in parallel. Each PR changes at most 50 files.

AC 8 needs the 006f activity page, which is merged (#204).

## Open questions

- None. Every decision is taken in the product brief of 2026-12-25 and the tech review of the
  same day.
