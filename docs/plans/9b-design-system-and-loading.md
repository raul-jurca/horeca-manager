# Plan 9b: design system and loading states

Specs: `docs/specs/014-loading-states.md` and issue #202 · Phase 9b · Tech lead

Phase 9b moved every screen onto the shared `components/ui` components (#202) and gave every route a spec 014
loading state. Each area was its own pull request, so no PR changed more than 50 files.

| PR | Issue | Area |
| --- | --- | --- |
| #206 | #202 part 1 | The `components/ui` components and the component-layer lint rules |
| #209 | 014 part 1 | Skeleton primitives, composed skeletons, `LoadingRegion`, tokens, README "Loading" section |
| #214 | #210 | `/manage` |
| #215 | #211 part 1 | POS: map, orders, table, bill |
| #216 | #211 part 2 | POS: kitchen and bar, reservations, staff queue, TV |
| #218 | #212 | Public page, booking and queue pages |
| this PR | #213 | Admin and account area, the route-wide tests (spec 014 AC 22 and 24) and these docs |

## Deviations as built

Where the build differs from the wording of spec 014 or of #202, and why.

- **No outer page Suspense, instead of sharing one skeleton (AC 6).** AC 6 allowed two ways to keep one
  placeholder per route: render the same composed skeleton in `loading.tsx` and in the page's outer `<Suspense>`
  inside one wrapper, or drop the outer Suspense. Every route took the second way. Two boundaries rendering the same
  skeleton still remount it and restart its fade, and the page is simpler without the second one. Inner Suspense
  boundaries remain only for sections that stream on their own.
- **No `loading.tsx` on the cached public pages: home, the menu and the item page.** They are cached and
  prerendered. A loading boundary above them streams their content behind a script, and with JavaScript off the page
  was blank (the no-JS e2e tests caught it). On a hard load their content is in the cached HTML, so there is nothing to
  hold a skeleton for. The Vitest glob test (`app/loading.test.tsx`) also asserts these three files do not exist.
  The same judgement was applied to the auth pages, and it found the same fault in `/admin/forgot-password`: a
  static page under `app/admin/loading.tsx`, whose form streamed behind a script (and showed the restaurants
  skeleton first). The admin list and its `loading.tsx` moved into an `(list)` route group, so no admin boundary sits
  above the forgot-password page any more. The auth pages (`/admin/login`, `/admin/reauth`, `/auth/*`, `/invite/[id]`
  and the restaurant `/login` and `/forgot-password`) have no `loading.tsx`: each is one small card, and a sign-in
  form behind a script is worse than a short wait.
- **AC 8's rows are `DataTableSkeleton` rows in the activity list.** The activity log is a list, not a `DataTable`
  (a table does not fit an entry on a phone). "Load 50 more" still shows 3 `DataTableSkeleton` rows
  (`showHeader={false}`) shaped like a log entry, below the entries already on screen.
- **`FormNotice` is kept as a focus wrapper.** `Notice` does not move focus. `FormNotice` is a thin wrapper that
  mounts a new `Notice` for each result and focuses it, because ten call sites in `/manage` relied on a keyboard user
  landing on the result. The admin and account forms use it too (`ResultNotice` maps an account result to it).
- **`PendingButton` instead of `Button loading`.** The `loading` spinner changes the width of the button (AC 7 says
  it keeps its width). `PendingButton` lays the idle and the pending label in one grid cell, so the button is as wide
  as the longer one, is disabled and carries `aria-busy`. `Button loading` stays for callers that have no pending
  label.
- **Error notices are now `role="alert"`.** They were `role="status"`. `Notice` makes `success` and `info` polite and
  `warning` and `danger` interrupting. Unit and e2e selectors changed with it. A warning that is always on screen
  (the currency warning in the admin) is an alert too; it is only announced when it appears.
- **The `Notice` tone word.** `Notice` shows a bold word (Info, Success, Warning, Error) as well as an icon and the
  colour. The screens that already had a prefix ("Error:", "Done:", "Saved:") pass it as the `label`, so the copy is
  unchanged. The login error used to carry only a warning sign; it now starts with "Error:".
- **The time grid has no `LoadingRegion`.** The booking form's time grid shows `TimeGridSkeleton` while a day
  loads, but its "Loading times" status line already announces it. A second region would announce it twice.
- **The raw touch-target rows are kept.** Rows that are a whole-row touch target (the open orders list, `DayList`,
  `RequestList`, the queue `EntryRow`) stay hand-built: a table row cannot be a 44 px touch target the same way.
  `MessageList` also stays because the e2e tests read its `data-status`. In `/manage`, the staff list stays as cards, the
  activity list stays an `ol`, and the chips with drag handles stay hand-built.
- **`OrdersTabs` in brand.** `OrdersTabs` became `LinkTabs`, so the selected tab is now brand (as the README says)
  and no longer a dark fill.
- **The detail cards stack on phones.** The booking confirmation and the live queue page show the term above its
  value on a phone, and side by side from `sm` up, because `DescriptionList layout="inline"` does so. The same list is
  used for the money format and the details of a restaurant in the admin.
- **`HoursList`.** `HoursTable` became `HoursList`, a `DescriptionList`: each weekday is a block on a phone, with no
  sideways scroll. The e2e tests read the hours as a `dl`.

Also decided in the admin and account area (#213):

- **The restaurants list is a `DataTable`**, not cards. On a phone only the name, the plan and the Details link stay
  in view and the table scrolls sideways with the name pinned. Rows carry `data-testid="tenant-row-<slug>"` for the
  e2e tests.
- **Page-specific loading files for the admin.** `/admin` (the list, in the `(list)` route group),
  `/admin/tenants/[id]`, `/admin/tenants/new` and `/admin/account` each have their own, because their shapes differ;
  `AdminHeaderSkeleton` keeps the header bar's height so the page does not jump. There is no `/admin/loading.tsx`.
- **The delete confirmation panel stays hand-built** (a danger-tinted group with two buttons), because it is a
  confirmation step, not a message.

## Tests that cover the whole phase

- **AC 22, `app/loading.test.tsx` (Vitest).** It globs `app/**/loading.tsx`, renders each file and checks one
  `aria-busy="true"` region, one `role="status"` label "Loading <what>…", hidden shapes and no hand-drawn
  `animate-pulse`. It replaced the per-area public test.
- **AC 24, `e2e/loading-states.spec.ts` (Playwright).** Reduced motion, layout shift on a hard load, and no skeleton on
  a refresh. See the file header and the notes in the pull request for how each one holds a route back or triggers a
  refresh.
