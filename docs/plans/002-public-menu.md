# Plan 002: Public menu

Spec: `docs/specs/002-public-menu.md` · Status: **approved** (product owner, 2026-12-20: "draft spec 002 and implement it")
Integration branch: `feat/002-public-menu` (from `main`)
Task branches: `feat/<issue>-<slug>`, each started from `feat/002-public-menu`

## Product owner decisions (2026-12-20)

- **D1:** one QR code per restaurant, pointing to `/r/[tenant]/menu`. There is no per-table code.
- **D2:** sold-out items stay visible, muted, with a "Sold out" label.
- **D3:** the new dependency `qrcode` (+ `@types/qrcode`) is approved. It generates the QR code on the server, with no third-party call.
- **D4:** canonical URLs use the path form on `NEXT_PUBLIC_SITE_URL`.
- **D5:** no dish photos and no `/manage` editing in this phase (both are phase 6).

## Tech lead decisions

- **L1:** keep the existing pattern of cookie-less `createPublicClient()` + `"use cache"` +
  `cacheTag`. Tags: `tenant:<slug>` (identity and profile), `tenant:<id>:menu`,
  `tenant:<id>:hours`. Phase 6 edits and the phase 7 reset must call `revalidateTag`.
- **L2:** `tenants` uses column grants for anonymous reads (`select *` is denied).
  T1 must grant `select` on the new public columns explicitly.
- **L3:** QR downloads are Route Handlers under `/r/[tenant]/manage/qr/`, so the
  proxy gate (`STAFF_AREAS.manage`) covers them. Each handler also calls
  `requireMember(slug, ["owner","manager"])` itself. The menu URL is built from
  `NEXT_PUBLIC_SITE_URL` + the route slug, never from request headers or the query string.
- **L4:** the open/closed status is computed at request time. The cached page
  passes the hours, and a small server component inside `<Suspense>` calls
  `connection()` and then the pure domain function. That way the rest of the
  page stays cacheable.

## Tech lead decisions during delivery

- **L5 (T2):** known limitation, accepted. During the repeated hour on the night
  the clocks go back, a period that closes inside that hour (03:00–04:00 in
  Bucharest) can report a stale status until the hour ends. It is documented
  in `opening-status.ts`.
- **L6 (T3):** `zod` added as a direct dependency of `apps/web`, the same version
  as `packages/shared`, for validating `NEXT_PUBLIC_SITE_URL`.
- **L7 (T3):** `next build` needs `NEXT_PUBLIC_SITE_URL`, because it prerenders
  `robots.txt` and `sitemap.xml`. It is set at workflow level in `ci.yml`, and
  Vercel needs it too.
- **L8 (T3, corrected by T6):** `proxy.ts` does not rewrite `/robots.txt` or
  `/sitemap.xml` on a tenant subdomain: `STATIC_FILE` in
  `lib/domain/tenant-host.ts` passes `.txt` and `.xml` through unchanged. Both
  files are still only meaningful on the root host, because canonical URLs
  always use the path form (D4).
- **L10 (CI fix for #38):** `app/sitemap.ts` calls `await connection()` so it is
  generated per request. `next build` (CI has no database) never touches the
  DB, and the data stays cached by `listTenantSlugs` (tag `tenants`).
- **L11 (QA defect D1):** with JavaScript off, the public pages showed only the
  `loading.tsx` skeleton. They now use a placeholder `generateStaticParams` and
  have no `loading.tsx`, so the content is in the prerendered HTML (ADR 0005).
  Accepted limitation: on a tenant subdomain with JavaScript off, the "See the
  menu" fallback link 404s. Production uses the path form (D4), so this was
  not fixed with a `proxy.ts` change.
- **L9 (T1):** the pgTAP table count in `001_schema_rls.test.sql` went from 6
  to 7, and managers have a column grant to update `allergens` and `dietary`.

## Dependency graph

```
T1 db ──┬── T2 backend: domain + loaders ──┬── T4 frontend: pages ── T5 qa ── T6 docs
        └── T3 backend: SEO + QR ──────────┘
```

T2 and T3 run in parallel and touch different files.

## T1 (#32) · db-architect · schema, RLS, seed, shared types (spec AC 19–23)

- A migration `supabase/migrations/20261220000000_public_menu.sql`:
  - adds `tenants.description` (≤ 500), `address`, `phone` and `og_image_url`, all nullable, with
    length checks, and grants `select` on them to `anon` and `authenticated`;
  - creates `opening_hours (id, tenant_id, weekday smallint 0–6 (0 = Monday), opens_at time,
    closes_at time, created_at, updated_at)`. `closes_at <= opens_at` means the period
    ends after midnight. The table has RLS, public read, and writes only for owners and
    managers of that tenant, plus an index and an `updated_at` trigger;
  - adds `menu_items.allergens text[] not null default '{}'` and `dietary text[] not null default '{}'`,
    each with a check constraint that limits it to its fixed codes.
- Codes: allergens are `gluten, crustaceans, eggs, fish, peanuts, soybeans, milk, nuts, celery,
  mustard, sesame, sulphites, lupin, molluscs`. Dietary codes are `vegetarian, vegan, spicy`.
- `supabase/tests/003_public_menu.test.sql` covers AC 22.
- The seed covers AC 23. `bistro` has hours past midnight on Fri and Sat. `barul-vechi` is closed on Monday.
- `pnpm db:types`. In `packages/shared`, add `ALLERGENS` and `DIETARY` constants with English labels,
  `allergenSchema`, `dietarySchema` and `openingHoursSchema`, and extend `menuItemSchema` and
  `tenantPublicSchema` (add `tenantProfileSchema` for the new fields), with tests.
- Out of scope: `apps/web/**`.
- Acceptance: `pnpm db:reset && pnpm db:test && pnpm typecheck && pnpm lint && pnpm test`,
  plus `code-reviewer` and `security-reviewer`.

## T2 (#33) · backend · domain logic and data loaders (spec AC 2, 4, 8, 10)

- `apps/web/lib/domain/opening-status.ts`: a pure function `getOpeningStatus(hours, timezone, now)` that returns
  `{ open: boolean, changesAt: Date | null, weekday }`. Vitest covers past midnight, split shifts,
  closed days, no hours at all, and the Europe/Bucharest DST changes (last Sunday of March and of October).
  Use `Intl.DateTimeFormat`, with no new dependency.
- `apps/web/lib/tenant/get-tenant-profile.ts` (cached, tag `tenant:<slug>`),
  `get-opening-hours.ts` (tag `tenant:<id>:hours`), `get-menu-item.ts` (reads from the cached
  menu and returns `null` for an unknown item or another tenant's item). `get-menu.ts` should
  already pick up the new columns through the schema; check that it does.
- Every loader has Vitest tests in the style of the existing `get-menu.test.ts`.
- Out of scope: `app/**`, components, SEO and QR files.
- Acceptance: `pnpm typecheck && pnpm lint && pnpm test`, plus `code-reviewer`.

## T3 (#34) · backend · SEO and QR code (spec AC 13–18 on the server)

- `NEXT_PUBLIC_SITE_URL` in `.env.example`, read through a small `lib/site-url.ts` that validates it
  with Zod and falls back to `http://localhost:3000` in development only.
- `lib/seo/canonical.ts` and `lib/seo/json-ld.ts` are pure builders for the `Restaurant` and `Menu`
  JSON-LD, with tests. They take plain typed inputs from `@repo/shared`. Make the JSON safe to put
  in `<script>` (escape `<`).
- `app/sitemap.ts` reads the tenant slugs through a cached public loader `lib/tenant/list-tenants.ts`.
  `app/robots.ts` covers AC 15.
- `lib/qr/menu-qr.ts` uses `qrcode` to return an SVG string and a PNG buffer (at least 1024 px).
  Route Handlers `app/r/[tenant]/manage/qr/svg/route.ts` and `png/route.ts` serve them
  with `Content-Disposition: attachment` and `requireMember` (L3). Install `qrcode` and
  `@types/qrcode` in `apps/web`.
- Tests for the builders, for `menu-qr`, and for the handlers (403 for a non-manager, as in the existing tests).
- Out of scope: pages and components (T4), the files T2 owns.
- Acceptance: `pnpm typecheck && pnpm lint && pnpm test`, plus `code-reviewer` and `security-reviewer` (`/manage`).

## T4 (#35) · frontend · pages and components (spec AC 1–9, 12, 16–17 UI)

- Read `docs/design/README.md` and `tokens.json`. Wire the `focus` token into `globals.css` and use it for
  `focus-visible` rings.
- `app/r/[tenant]/(public)/page.tsx` becomes the restaurant page: profile, an open-status line (L4),
  the hours table, a "See the menu" button, and the Restaurant JSON-LD.
- `app/r/[tenant]/(public)/menu/page.tsx` a sticky category bar with anchor links,
  sections, item rows, allergen and dietary labels (text, not colour alone), "Sold out" for unavailable
  items, and the Menu JSON-LD.
- `app/r/[tenant]/(public)/menu/[itemId]/page.tsx`: item detail and `notFound()` for an unknown item.
- `generateMetadata` on all three routes uses T3's canonical helper.
- `app/r/[tenant]/manage/qr/page.tsx` + a print stylesheet, and a QR link in the manage navigation.
- Components under `components/public/` and `components/manage/`, with Vitest tests for the label and price components.
- No client components on the menu page unless progressive enhancement needs one.
- Out of scope: `lib/**` (ask T2 or T3), SQL.
- Acceptance: `pnpm typecheck && pnpm lint && pnpm test && pnpm build`, a check by hand at 375 px and on a 10" tablet,
  plus `code-reviewer`.

## T5 (#36) · qa · end-to-end tests and Lighthouse (spec AC 11, 24)

- `e2e/public-menu.spec.ts` and `e2e/manage-qr.spec.ts` cover every item in AC 24. Update
  `e2e/public.spec.ts` where the old page assertions changed.
- Lighthouse on a mobile profile against `pnpm build && pnpm start`. Record the scores for
  `/r/bistro/menu` in the hand-back so they can go in the PR.
- Report defects with steps to reproduce. Do not fix application code.
- Acceptance: `pnpm test:e2e` is green locally (`E2E_PORT=3111`).

## T6 (#37) · docs-writer · README and ADR

- README: the public page and QR menu section, `NEXT_PUBLIC_SITE_URL`, and the new routes.
- ADR `0005-public-page-caching-and-seo.md`: cache tags, public client, request-time open status,
  canonical path form.

## Risks

- **Cache Components and request-time data:** the open status must not make the whole page
  dynamic (L4). If it does, the reviewer must flag it.
- **DST edge cases** in the open-status logic. The tests are the safeguard.
- **Lighthouse locally** is noisy. Run it three times and report the median.
- **PR size:** this phase should change about 40 files, under the limit of 50.
