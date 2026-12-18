# Plan 001: Foundation

Spec: `docs/specs/001-foundation.md` · Status: **awaiting product owner approval**
Integration branch: `feat/001-foundation` (from `main`)
Task branches: `feat/<issue>-<slug>`, each started from `feat/001-foundation`

## Product owner decisions (2026-12-18)

- **D1 `/pos`:** everything under `apps/web/app/r/[tenant]/pos/` is implemented
  by the product owner, with an agent as pair, including the phase-1
  placeholder. For every `/pos` section the tech lead writes a very granular,
  step-by-step guide. Delegated agents build only what `/pos` consumes
  (`requireMember`, `StaffHeader`) and its tests. `CLAUDE.md` stays as it is.
- **D2:** spec task 6 is split. `backend` does the CI workflow and Claude Code
  hooks. `docs-writer` writes the `new-feature` skill.
- **D3:** the tech lead adds branch protection on `main` (required CI checks)
  with `gh api` as `raul-jurca`, once the CI check has run at least once.
- **D4:** every demo user's password is `Password@123!`. It appears in
  `seed.sql`, the demo login code and the README. This is acceptable because
  all data is fictional.

## Tech lead decisions during delivery

- **L1 (T1):** `cacheComponents` and `partialPrefetching` stay on (Next.js 16.5
  default). Code that reads the session must follow
  `node_modules/next/dist/docs/app/guides/authentication-with-cache-components.md`
  (request-time reads inside `<Suspense>` or after `await connection()`). T13 adds
  ADR `0004-cache-components.md`.
- **L2 (T1):** `db:reset`, `db:test`, `db:types` and `test:e2e` are plain root
  scripts, not Turbo tasks. Turbo adds nothing to Supabase CLI or Playwright calls.
  The other five scripts go through Turbo (spec AC 2, accepted deviation).
- **L3 (T1):** Supabase CLI 3.7 writes `supabase/config.jsonc`, not `config.toml`.
- **L4 (local env):** port 3000 on the product owner's machine is used by an
  unrelated Docker container. Local e2e uses `E2E_PORT=3111`; CI uses 3000.
- **L5 (T10):** hook tests use Node's built-in test runner (`pnpm test:hooks`)
  instead of Vitest, so `.claude/hooks/` needs no workspace package or new
  dependency. CI runs them in the `checks` job.
- **L9 (T6, corrected by #18):** `instant = false` only controls Next's
  instant-navigation validation (it removes the dev "Issue" error for gating
  layouts). It does **not** give real HTTP statuses: with `cacheComponents` the
  prerendered shell streams with 200 before any layout or page check.
- **L10 (#18):** the proxy is the gate. `lib/routing/gate-tenant.ts` answers
  before streaming: unknown tenant → 404, signed out on a staff area → 307 to
  login, non-member or wrong role → 403 (route handler), auth/DB error → 503.
  Staff areas and their roles live in `lib/domain/staff-areas.ts` (`STAFF_AREAS`:
  `manage` = owner/manager, `pos` = any member). `requireMember` stays in every
  staff layout and before every private data access or Server Action. Rules:
  a staff `page.tsx` must not prerender private content (read it at request
  time with the user's RLS-bound client); every `"use server"` action calls
  `requireMember` itself (the proxy does not cover actions); a new top-level
  staff area (e.g. `/kds`) needs an entry in `STAFF_AREAS`. T13 writes this
  into ADR 0003.
- **L8 (T10):** the Bash guard is a guardrail for cooperative agents, not a
  sandbox. After three security passes, bypasses that need deliberate
  obfuscation (interpreters, stdin-fed shells, variable command words, git
  aliases) are documented in the script header instead of being chased. Allowed
  roots are all git worktrees of the repo. The guard also blocks `gh pr merge`
  (agents never merge). The hooks fail open if the script is missing.
- **L6 (T1):** `.gitignore` extended at the product owner's request (local Claude
  files, editor/OS files, logs, tool caches, Playwright auth state, keys).
- **L7 (T4):** the tenant comes from a valid tenant subdomain, otherwise from
  `/r/<slug>`. A tenant subdomain never serves `/r/...` (404). `/api/*` is never
  rewritten: route handlers are platform-level and derive the tenant
  server-side. Per-tenant `robots.txt`/`sitemap.xml` are deferred to spec 002.
  Supabase and manage cookies are host-only (no `Domain=` attribute).
  Paths are canonicalised before the `/r` guard. 404s rewrite to
  `/_not-found-tenant`, so the root not-found page renders with status 404.

## Follow-ups from reviews

- **T2:** the DB slug check must match `TENANT_SLUG_PATTERN` (no leading or
  trailing hyphen) and reject `xn--` punycode slugs.
- **T5:** `/r/[tenant]` layout re-validates `params.tenant` and calls `notFound()`.
  In production, a missing `ROOT_DOMAIN` must disable subdomain resolution
  instead of falling back to `localhost:3000`.
- **T13 (ADR 0002):** Route Handlers, Server Actions and auth emails never take
  the tenant or an absolute URL from `Host`/`X-Forwarded-Host`.
- **Spec 002:** on a tenant subdomain, static-looking paths (`/menu.json`,
  `/qr.png`) are not rewritten. Per-tenant files need `/r/<slug>/...` or a
  matcher change. Per-tenant `robots.txt`/`sitemap.xml` too.
- **T5:** switch `apps/web/lib/domain/tenant-host.ts` to `tenantSlugSchema`
  from `@repo/shared` (the app pattern still accepts `xn--`/`ab--` slugs).
  Tenant queries must name columns (`id,slug,name,timezone`); `select *` is denied.
- **Spec 002:** `get-menu.ts` selects `*` from menu tables; list columns (or
  narrow the anon grant) before any private menu column is added.
- **T8 / phase 6:** the proxy does no authorization. `/pos` and `/manage` call
  `getMembership(tenant.id)` themselves; `/api/*` handlers take the tenant from a
  validated param plus membership, never from `Host`. The `/manage` re-auth
  token is a separate httpOnly cookie.
- **#18 follow-ups:** (a) on the first Vercel preview, check that per-segment
  prefetch URLs such as `/manage.segments/__PAGE__.segment.rsc` are refused;
  (b) restrict the Host echoed into the login `Location` to hosts under
  `ROOT_DOMAIN`; (c) make `tenants.slug` immutable (the proxy caches tenant
  lookups for 30 s); (d) rate-limit unknown-slug lookups with the phase 7 IP
  limiter.
- **Phase 7 (demo reset):** a demo visitor can change a demo account's password
  (`secure_password_change` is off). The nightly reset must restore demo passwords
  (the seed uses `on conflict do nothing`) and refuse to run unless `DEMO_MODE=true`.
  Consider column-level INSERT grants so clients can't set `id`/`created_at`.
- **Product owner, later:** more reserved names (`mail`, `static`, `cdn`,
  `status`, `auth`) before tenant sign-up is self-service.

## Dependency graph

```
T1 scaffold ──┬─> T2 schema+RLS ─> T3 seed+types ─┐
              ├─> T4 slug parsing + proxy ─────────┴─> T5 Supabase clients + tenant loader ─┬─> T6 public pages
              │                                                                             └─> T8 auth + guards ─> T7 staff pages ─┬─> T7-PO /pos (owner)
              ├─> T9 CI workflow                                                                            T7 ─> T7-T tests ┘
              │                                                                       (T6, T7, T7-PO) ─> T11 qa e2e
              ├─> T10 Claude Code hooks
              └─> T12 new-feature skill (no dependency, can start anytime)
T11 + T9 green ─> T13 README + ADRs ─> integration, PR ─> T14 branch protection
```

Parallel work never touches the same files (see "Files in scope" for each task).

## Tasks

### T1 — Monorepo scaffold · `backend`
Spec AC 1, 2, 4 (and AC 3 once T3 lands).
- pnpm workspaces + Turborepo. `packageManager` pinned to pnpm 12.30.1. Node ≥ 22 in `engines`.
- `apps/web`: Next.js 16 App Router, strict TypeScript, Tailwind, ESLint + Prettier.
  Only a placeholder home page.
- `packages/shared`: empty package with an `index.ts` barrel, Zod dependency,
  build/typecheck wired.
- Vitest in `apps/web` and `packages/shared` (one sample test each). Playwright
  config in `e2e/` with `baseURL` `http://localhost:3000` and `webServer` starting the app.
- `supabase init` (`config.jsonc` with CLI 3.7, no migrations).
- Root scripts work through Turbo: `dev build lint typecheck test test:e2e db:reset db:test db:types`.
  `db:types` writes `packages/shared/src/db.types.ts`.
- `.env.example` with a comment on every variable: `NEXT_PUBLIC_SUPABASE_URL`,
  `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` (server-only, seed/reset only),
  `DEMO_MODE`, `ROOT_DOMAIN` (e.g. `localhost:3000`). `.gitignore` ignores `.env*` except `.env.example`.

**Acceptance:** `pnpm install && pnpm typecheck && pnpm lint && pnpm test && pnpm build` pass;
`pnpm dev` serves `localhost:3000`.
**In scope:** root config files, `apps/web/**` (scaffold only), `packages/shared/**`, `e2e/playwright.config.ts`, `supabase/config.toml`, `.env.example`, `.gitignore`.
**Out of scope:** migrations, `proxy.ts`, any feature page, `.github/`, `.claude/`.
**Depends on:** nothing.

### T2 — Schema, RLS, pgTAP · `db-architect`
Spec AC 5–8.
- Migrations: `tenants`, `tenant_members` (role enum `owner|manager|waiter|host`),
  `areas`, `dining_tables` (area_id, label, seats, pos_x, pos_y), `menu_categories`,
  `menu_items` (name, description, price_minor int, currency default `RON`,
  available, sort_order). `tenants.timezone` defaults to `Europe/Bucharest`.
- `tenant_id` + `created_at`/`updated_at` + an index that starts with `tenant_id` on every tenant-owned table.
- Check constraint on `tenants.slug`: format (lowercase letters, digits and hyphens) and not one of `www|dashboard|api|admin|app`.
- RLS on every table. Helper functions `is_member(tenant_id)` and `has_role(tenant_id, roles[])`
  (`security definer`, `stable`, fixed `search_path`).
- Anonymous users can read the tenant's public columns and the menu (categories + items).
  Everything else is readable by members only. Writes are allowed for `owner`/`manager` only.
- Anonymous users get the public tenant columns through a view or column grants,
  never `select *` on `tenants`.
- pgTAP: anonymous can read tenant A's menu but not its members or tables;
  a tenant B member can't read or write tenant A's private rows; a waiter can't
  insert/update/delete menu rows; reserved slugs are rejected.

**Acceptance:** `pnpm db:reset && pnpm db:test` green; `security-reviewer` approves.
**In scope:** `supabase/migrations/**`, `supabase/tests/**`.
**Out of scope:** seed, app code.
**Depends on:** T1.

### T3 — Seed, generated types, Zod schemas · `db-architect`
Spec AC 9, 10, 3.
- `supabase/seed.sql`: tenants `bistro` and `barul-vechi`, each with 2 areas,
  8–12 tables with x/y positions, and a Romanian menu (4–5 categories, RON prices).
- Auth users (password `Password@123!`): `manager@bistro.demo`,
  `waiter@bistro.demo`, `manager@barul-vechi.demo`, `waiter@barul-vechi.demo`,
  `staff@barul-vechi.demo` (member of `barul-vechi` only, for isolation tests).
- `pnpm db:types` output committed. Zod schemas in `packages/shared/src/schemas/`
  for tenant, member/role, area, dining table, menu category, menu item.
- A small Vitest test for the Zod schemas.

**Acceptance:** fresh `pnpm db:reset` loads the seed; `pnpm db:test`, `typecheck`, `test` green.
**In scope:** `supabase/seed.sql`, `packages/shared/src/**`.
**Out of scope:** migrations (except a fix-up migration if T2 review requires it), app code.
**Depends on:** T2.

### T4 — Tenant slug parsing + `proxy.ts` · `backend`
Spec AC 11, 12 (routing part), 20.
- Pure function in `apps/web/lib/domain/tenant-host.ts`: given host + pathname +
  root domain, returns `{ kind: 'platform' } | { kind: 'tenant', slug } | { kind: 'reserved' }`.
  Handles ports, `localhost`, `*.localhost`, apex vs subdomain, nested subdomains, case, and reserved names.
- Vitest coverage for all of the above.
- `apps/web/proxy.ts` (Next.js 16 convention; check the current docs) rewrites
  `<slug>.<root>` to `/r/<slug>/...`. Reserved subdomains are not rewritten.
  `/r/<slug>` works directly.

**Acceptance:** unit tests green; `bistro.localhost:3000` and `localhost:3000/r/bistro` reach the same route (placeholder is fine).
**In scope:** `apps/web/proxy.ts`, `apps/web/lib/domain/tenant-host*.ts`.
**Out of scope:** Supabase, pages.
**Depends on:** T1. Can run in parallel with T2/T3.

### T5 — Supabase clients + tenant loader · `backend`
Spec AC 12 (404), support for 13–16.
- `@supabase/ssr` server client (cookies), browser client, and a `server-only`
  admin client used by nothing in request paths (exists for later phases; may be deferred).
- Session refresh added to `proxy.ts`, so it now does both the rewrite and the session refresh.
- `getTenantBySlug(slug)` (cached per request) returns the public tenant or calls `notFound()`.
- `getMenu(tenantId)` returns categories with their items, sorted.

**Acceptance:** unit tests for the loaders with Supabase mocked; typecheck/lint/test green; `security-reviewer` approves.
**In scope:** `apps/web/lib/supabase/**`, `apps/web/lib/tenant/**`, `apps/web/proxy.ts`.
**Out of scope:** pages, auth actions.
**Depends on:** T3, T4.

### T6 — Public pages · `frontend`
Spec AC 11 (landing), 12 (404 page), 13, 18 (banner).
- Platform landing page at `app/(platform)/page.tsx`.
- `app/r/[tenant]/layout.tsx` + `page.tsx`: restaurant name and menu grouped by
  category, Server Components, `generateMetadata` with title, description and Open Graph.
- `not-found.tsx` for unknown tenants. `DemoBanner` ("Demo — data resets every
  night") in the root layout when `DEMO_MODE=true`.
- Mobile-first; loading and empty states.

**Acceptance:** screenshots of landing, `/r/bistro` and 404 on a phone and a desktop viewport; typecheck/lint/test green.
**In scope:** `app/layout.tsx`, `app/(platform)/**`, `app/r/[tenant]/layout.tsx`, `app/r/[tenant]/page.tsx`, `app/r/[tenant]/not-found.tsx`, `components/public/**`, `components/DemoBanner.tsx`.
**Out of scope:** `login/`, `pos/`, `manage/`, `lib/`.
**Depends on:** T5.

### T8 — Auth actions, role guards, demo login · `backend`
Spec AC 14–16 (server side), 18 (server side).
- Server Actions: `signIn` (Zod: email, password, tenant slug), `signOut`, and
  `demoSignIn(role: 'manager'|'waiter')`. `demoSignIn` returns
  `{ ok:false }` unless `DEMO_MODE=true`, and maps the tenant slug + role to the seeded user server-side.
- `requireMember(slug, roles?)`: no session → redirect to `/r/<slug>/login?next=…`
  (only relative `next` values allowed, no open redirect). Not a member → `forbidden()`
  (or a 403 route if `forbidden()` is still experimental in Next 16; check the docs).
  Wrong role → 403. Returns `{ tenant, user, role }`.
- Vitest: the guard's redirect/403/ok branches, `next` sanitising, demo off returns `{ok:false}`, Zod rejects bad input.

**Acceptance:** tests green; `security-reviewer` approves.
**In scope:** `apps/web/lib/auth/**`, `apps/web/app/r/[tenant]/login/actions.ts`.
**Out of scope:** UI.
**Depends on:** T5. Can run in parallel with T6.

### T7 — Login page, 403, `StaffHeader`, `/manage` placeholder · `frontend`
Spec AC 14–18 (UI), except the `/pos` files.
- `app/r/[tenant]/login/page.tsx`: email/password form using `signIn`. When
  `DEMO_MODE=true`, it also shows "Log in as manager" and "Log in as waiter" buttons.
  After login, redirect to `next`, or to `/pos` for waiters and `/manage` for managers.
- 403 page.
- `components/staff/StaffHeader.tsx`: Server Component with props
  `{ tenantName, userEmail, role, tenantSlug }` (restaurant name, user, role,
  sign-out button that calls `signOut`). Touch-friendly. `/pos` and `/manage` share it.
- `app/r/[tenant]/manage/layout.tsx` + `page.tsx`: `requireMember(slug, ['owner','manager'])`,
  then `StaffHeader` + "Admin area, coming in phase 6".

**Acceptance:** screenshots; typecheck/lint/test green.
**In scope:** `app/r/[tenant]/login/page.tsx` + components, `app/r/[tenant]/manage/**`, `components/staff/**`, the forbidden page.
**Out of scope:** `app/r/[tenant]/pos/**` (human-owned), `lib/`, actions, public pages.
**Depends on:** T8.

### T7-T — Tests for the `/pos` placeholder · `test-writer`
Written before the product owner implements T7-PO (test-first).
- Vitest `app/r/[tenant]/pos/layout.test.tsx`, with `requireMember` and
  `StaffHeader` mocked. Checks that the layout awaits `params`, calls
  `requireMember(slug)` with no role restriction, and passes the tenant name,
  email and role to `StaffHeader`. Marked `describe.skip` until the files exist.
  The product owner removes the `.skip`.

**In scope:** `app/r/[tenant]/pos/*.test.tsx` only. **Depends on:** T7.

### T7-PO — `/pos` placeholder · **product owner** (with an agent as pair)
Spec AC 15–17 for `/pos`. Done on branch `feat/<issue>-pos-placeholder` from
`feat/001-foundation`. The step-by-step guide is in Appendix A.
**Acceptance:** T7-T tests un-skipped and green; typecheck/lint/test green;
the `/pos` cases in T11 pass. I review it like any other task.
**Depends on:** T7, T7-T.

### T9 — CI workflow · `backend`
Spec AC 22.
- `.github/workflows/ci.yml` runs on `pull_request` and on pushes to `main`: pnpm
  install (cache), lint, typecheck, unit tests, build, then `supabase/setup-cli` +
  `supabase start` + `pnpm db:reset` + `pnpm db:test`, then Playwright (Chromium)
  with the report uploaded on failure.
- One final job named `ci` that depends on all the others, so branch protection can require a single check.

**Acceptance:** green run on the task PR (Playwright step may run zero tests until T11 lands).
**In scope:** `.github/**`.
**Depends on:** T1.

### T10 — Claude Code hooks · `backend`
Spec AC 23. Read the current Claude Code hooks documentation first.
- `.claude/settings.json`: a `PostToolUse` hook on `Edit|Write` that runs ESLint
  `--fix` + Prettier on the edited `*.ts`/`*.tsx` file. A `PreToolUse` hook on `Bash`
  that blocks `git push` to `main`, `git push --force`/`-f`/`--force-with-lease`,
  `supabase db push`, and `rm -rf` on paths outside the repo.
- Hook scripts in `.claude/hooks/` with `node:test` tests on the block/allow decision for sample commands (L5).

**In scope:** `.claude/settings.json`, `.claude/hooks/**`.
**Out of scope:** `.claude/agents/**`.
**Depends on:** T1.

### T12 — `new-feature` skill · `docs-writer`
Spec AC 24. `.claude/skills/new-feature/SKILL.md` encodes the tech-lead workflow
(spec → questions → plan + approval → issues → integration branch → delegate →
verify → integrate → PR → next spec), taking the spec path as its argument.
Includes the D1 rule for POS phases.
**In scope:** `.claude/skills/**`. **Depends on:** nothing.

### T11 — Playwright e2e suite · `qa`
Spec AC 21. Landing; tenant by path; tenant by subdomain (`bistro.localhost`);
unknown tenant 404; signed-out `/pos` and `/manage` redirect to login; demo login
as manager and as waiter; `barul-vechi` staff on `bistro/pos` gets 403 (by path
and by subdomain); waiter blocked from `/manage`; demo banner visible. Desktop and 10" tablet projects.
**In scope:** `e2e/**`. **Out of scope:** app code (defects go back to the owner of the task).
**Depends on:** T6, T7. QA can write the `/pos` cases earlier, but they only
need to pass once T7-PO is merged.

### T13 — README + ADRs · `docs-writer`
Spec AC 25, 26. README skeleton per `docs-writer.md`, with demo accounts and
"coming in phase N" placeholders. ADRs `0001-nextjs-only-with-supabase.md`,
`0002-tenant-resolution.md`, `0003-rls-multi-tenancy.md`, plus `0004-cache-components.md` (L1).
**In scope:** `README.md`, `docs/adr/**`. **Depends on:** everything else merged into the integration branch.

### T14 — Branch protection · tech lead
After the PR's `ci` check has run: protect `main` with `gh api` (as `raul-jurca`).
Require the `ci` status check and a pull request; block force pushes.

## Human-owned code in this phase

- `apps/web/app/r/[tenant]/pos/layout.tsx`, `page.tsx`, `loading.tsx`: **T7-PO**,
  product owner. Delegated agents only write the tests (T7-T) and review.
- Everything `/pos` imports (`requireMember`, `StaffHeader`, `signOut`) is built
  by agents in T7/T8, so the owner's code stays small and focused on App Router concepts.

## Verification for every hand-back (tech lead)

`git diff feat/001-foundation...<branch>` → `pnpm typecheck && pnpm lint && pnpm test`
(+ `pnpm db:test` for T2/T3/T5) → code review → `security-reviewer` for T2, T3, T4,
T5, T8, T10. The `code-reviewer` agent is not available in this session, so
`feature-dev:code-reviewer` stands in, with the `code-reviewer.md` checklist passed in the prompt.

## Risks

- **Next.js 16 APIs** (`proxy.ts`, `forbidden()`, async `params`) differ from older
  training data. Every implementer must check the current docs before writing code.
- **`*.localhost` subdomains** work in Chromium without `/etc/hosts`. WebKit/Firefox
  may not, so e2e runs on Chromium only.
- **Supabase auth cookies on subdomains vs path:** a session made on
  `bistro.localhost` is not shared with `localhost`. This is acceptable for phase 1;
  ADR 0002 records it.
- **Seeding `auth.users` from SQL** depends on the Supabase CLI version (3.7.0 locally).
  CI must use the same major version.
- **pnpm 12 / corepack** download timed out once locally. CI pins the pnpm version via `packageManager`.
- **Public demo password** `Password@123!`. Acceptable (fictional data). Phase 7 adds rate limiting.

## Open questions

- None blocking.

---

## Appendix A — `/pos` placeholder: step-by-step guide for the product owner

> **How `/pos` is protected (L10):** the proxy already answers signed-out
> visitors with a 307 to login and strangers with a 403 *before* your code runs.
> Your layout still calls `requireMember`: it is the server-side authority and
> gives you the tenant, user and role to render.

Goal: a protected `/r/<tenant>/pos` page that any member of the tenant can open,
showing the shared staff header and a placeholder. About 40 lines of code across
3 files. Each step is small enough to do, check and commit on its own.

**Concepts you will practise:** nested layouts, async Server Components,
`params` as a Promise (Next.js 16), server-side access checks, `loading.tsx`.

### Before you start
1. `git fetch && git worktree add ../wt-pos -b feat/10-pos-placeholder origin/feat/001-foundation`
2. `cd ../wt-pos && pnpm install && supabase start && pnpm db:reset`
3. Create `apps/web/.env.local` (git-ignored) with the values from
   `supabase status -o env`: `NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321`,
   `NEXT_PUBLIC_SUPABASE_ANON_KEY=<ANON_KEY>`, `DEMO_MODE=true`,
   `ROOT_DOMAIN=localhost:3000`. If port 3000 is busy on your machine, use another
   port and set `ROOT_DOMAIN` to match, e.g. `pnpm --filter web exec next dev --port 3111`
   with `ROOT_DOMAIN=localhost:3111`.
4. `pnpm dev`
5. Read these (2 min each): `apps/web/lib/auth/require-member.ts` (what it
   returns, and when it calls `notFound()`, `redirect()` or `forbidden()`), `apps/web/components/staff/StaffHeader.tsx`
   (its props), `apps/web/app/r/[tenant]/manage/layout.tsx` (the same pattern
   for `/manage`; use it as a reference, but don't copy it).
6. Open `apps/web/app/r/[tenant]/pos/layout.test.tsx` (from T7-T) and read what
   it expects.

### Step 1: the layout guards the whole `/pos` section
File: `apps/web/app/r/[tenant]/pos/layout.tsx`
1. At the top, `export const instant = false;` with a one-line comment: it tells
   Next not to validate this segment for instant navigation, because it reads
   the session (L9). Real 404/307/403 statuses come from the proxy (L10).
2. Export a default `async function PosLayout({ children, params }: LayoutProps<"/r/[tenant]/pos">)`.
   `LayoutProps` is a global type that Next generates; `params` is a Promise.
3. First line of the function: `await connection();` (from `next/server`).
   Supabase's session check reads the clock, which Next's prerender check
   rejects unless the layout first waits for a real request. `/manage` does
   the same; compare with `app/r/[tenant]/manage/layout.tsx`.
4. `const { tenant: slug } = await params;`
5. `const { tenant, user, role } = await requireMember(slug, areaRoles("pos"), { next: "/pos" });`
   with `requireMember` from `@/lib/auth/require-member` and `areaRoles` from
   `@/lib/domain/staff-areas`. `areaRoles("pos")` is `undefined`: every member may
   use the POS, and the proxy uses the same rule. `next` is the tenant-relative
   path to come back to after login; a layout cannot read its own URL, so you
   pass it.
6. Return `<StaffHeader tenantName={tenant.name} tenantSlug={tenant.slug} userEmail={user.email} role={role} />`
   (from `@/components/staff/StaffHeader`; `userEmail` may be `null`) followed by
   `<main className="flex-1 p-4">{children}</main>`, wrapped in a fragment.
7. Check: in `pos/layout.test.tsx` change `describe.skip("PosLayout"` to
   `describe("PosLayout"` and delete the `// TODO(owner)` line, then run
   `pnpm --filter web exec vitest run "app/r/[tenant]/pos"` → 12 tests green.
   (Optional: replace the dynamic import at the top with
   `import PosLayout, { instant } from "./layout"`.)
8. Commit: `feat: guard /pos with tenant membership`.

*Why both proxy and layout:* the proxy sets the HTTP status before anything is
sent; the layout is where your code gets the user and role. Rules for later
`/pos` pages: never put private data in a page that can be prerendered (read it
at request time with the user's client), and call `requireMember` inside every
Server Action. *Agent pair hint:* ask it to explain why the check
must run on the server, not in a client component. Don't ask it to write the file.

### Step 2: the placeholder page
File: `apps/web/app/r/[tenant]/pos/page.tsx`
1. Export a default Server Component (no `"use client"`).
2. Render an `<h1>` "POS" and a paragraph "Table map, orders and bills arrive in phase 3."
3. Add `export const metadata = { title: 'POS' }` and check the browser tab title.
4. Check: as a signed-in waiter (demo button) you see the header and the page
   at both `localhost:3000/r/bistro/pos` and `bistro.localhost:3000/pos`.
5. Turn the three `it.todo` entries for page.tsx in `layout.test.tsx` into real
   tests (or a new `page.test.tsx`), then commit: `feat: add /pos placeholder page`.

### Step 3: loading state
File: `apps/web/app/r/[tenant]/pos/loading.tsx`
1. Return a simple skeleton (`<p aria-busy="true">Loading…</p>` is enough).
2. Commit: `feat: add /pos loading state`.

### Step 4: check the negative cases by hand
- Signed out → `/r/bistro/pos` redirects to `/r/bistro/login?next=%2Fpos`
  (on `bistro.localhost:3000/pos` it redirects to `/login?next=%2Fpos`).
- Signed in as `staff@barul-vechi.demo` → `/r/bistro/pos` shows 403.
- Signed in as `waiter@bistro.demo` → `/pos` works, `/manage` shows 403.
- On a 10" tablet viewport (DevTools, 1280×800), the sign-out button is easy to tap.

### Step 5: hand back
`pnpm typecheck && pnpm lint && pnpm test`, push, and tell me the branch name.
I review and merge it into `feat/001-foundation`, and QA's `/pos` e2e cases must pass.

---

## Status / handover (2026-12-18)

**Merged into `feat/001-foundation`:** #1, #2, #3, #4, #5, #6, #7 (+ review
follow-ups), #8, #9, #11, #12, #13, #14, #18. Verified on the integration
branch: typecheck, lint, 267 unit tests, 84 pgTAP tests, e2e 66 passed / 6
skipped (the `/pos` fixmes) in dev and in a production build.

**Open:**
- **#15 README + ADRs 0001–0004** (`docs-writer`): in progress in worktree
  `../wt-15`, branch `feat/15-readme-adrs`. Tech lead commits (docs-writer has
  no shell), checks every documented command exists in `package.json`, then merges.
- **#10 `/pos` placeholder** (product owner): ready, guide in Appendix A. On
  merge: un-skip the `/pos` e2e `test.fixme` cases in `e2e/pos.spec.ts` (qa).
- **Design (D5, dropped):** the product owner has no licence for the Figma
  Community designs considered (DineDesk, iPad table management), so they are
  not used. Notes and screenshots were removed (commit after a464a98). Keep the
  current plain Tailwind styling; a design system can be chosen in a later spec.
- **Hook bug:** `bash-guard.mjs` blocks `git rm -r <relative path>` inside the
  repo as "recursive rm outside the repo root" (relative paths not resolved
  against the cwd). Small `backend` fix + test.
- **#16 branch protection: applied 2026-12-18.** On `main`: PR required (0
  approvals), required check `ci` (strict: branch must be up to date), enforced
  for admins, no force pushes, no deletion. Verified with `gh api`. Close #16
  with the phase PR.
- **PR to `main`:** after #10. The phase PR needs a green `ci` before the owner
  can merge (squash recommended).

**Working notes:** port 3000 is used by an unrelated container (use 3111+);
push with an explicit branch name (`git push origin <branch>`); `gh` write
actions as `raul-jurca`, then switch back to `rauljurca`.
