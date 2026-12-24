# Spec 001: Foundation

Author: product owner · Status: approved · Phase 1 of 7 (see `docs/ROADMAP.md`)

## Problem

Nothing exists yet. Before any restaurant feature can be built, the project
needs a working monorepo, a multi-tenant database that is safe by default,
tenant resolution by subdomain or path, login with roles, demo data, CI, and
the tooling that lets the agent team work safely. Everything later builds on this.

## Prerequisites (tech lead checks these first and stops if one is missing)

- Node.js 22+, pnpm, Docker running, Supabase CLI, GitHub CLI logged in (`gh auth status`)
- Git repository initialised in this folder, with a GitHub remote named `origin`
  (repo `horeca-manager`, public). If there is no remote, ask the product owner.

## User stories

- As a **developer**, I clone the repo, run three commands and have the app,
  database and demo data running locally.
- As a **guest**, I open `bistro.localhost:3000` or `localhost:3000/r/bistro`
  and see the restaurant's public page with its menu, without logging in.
- As a **waiter or manager**, I log in on my restaurant's subdomain and reach
  `/pos` or `/manage` according to my role.
- As a **recruiter**, I can log in to the demo with one click, without an account.
- As the **product owner**, I see every PR checked automatically by CI.

## Acceptance criteria

### Monorepo and tooling
1. pnpm workspaces + Turborepo with `apps/web` (Next.js 16, App Router,
   TypeScript strict, Tailwind CSS) and `packages/shared` (Zod schemas, DB types).
2. Root scripts from `CLAUDE.md` exist and work through Turborepo: `dev`, `build`,
   `lint`, `typecheck`, `test`, `test:e2e`, `db:reset`, `db:test`, `db:types`.
3. On a fresh clone, `pnpm install && pnpm db:reset && pnpm dev` serves the app
   on `localhost:3000` with demo data.
4. `.env.example` lists every variable with a comment; `.env*` (except the
   example) is git-ignored.

### Database (Supabase, local via `supabase start`)
5. Migrations create: `tenants` (id, slug unique, name, timezone, created_at),
   `tenant_members` (tenant_id, user_id, role: `owner` | `manager` | `waiter` |
   `host`), `areas`, `dining_tables` (area, label, seats, position x/y for the
   future table map), `menu_categories`, `menu_items` (name, description,
   price in minor units, currency, available, sort order).
6. RLS is enabled on every table, following the rules in `CLAUDE.md`. Menu,
   categories and the tenant's public fields are readable by anonymous users;
   everything else only by members of that tenant; writes only by `owner` and
   `manager` for now.
7. Slugs `www`, `dashboard`, `api`, `admin`, `app` cannot be used (check constraint).
8. pgTAP tests prove: anonymous can read tenant A's menu but not its members
   or tables; a member of tenant B can't read or write tenant A's private rows;
   a waiter can't change the menu. `pnpm db:test` passes.
9. Seed: two tenants (`bistro`, `barul-vechi`), each with 2 areas, 8–12 tables,
   a realistic Romanian menu (4–5 categories, prices in RON), and demo users:
   one manager and one waiter per tenant, plus one user who belongs only to
   `barul-vechi` for isolation tests.
10. `pnpm db:types` regenerates `packages/shared/src/db.types.ts`; Zod schemas
    for the seeded entities exist in `packages/shared`.

### Tenant resolution
11. `apps/web/proxy.ts` rewrites `<slug>.<host>` to `/r/<slug>`; `/r/<slug>`
    also works directly. `localhost:3000` (no subdomain) shows the platform
    landing page.
12. Unknown slug → 404 page. Reserved subdomains are never treated as tenants.
13. `/r/[tenant]` shows the restaurant name and its menu grouped by category,
    rendered as Server Components with proper metadata.

### Auth and roles
14. Supabase Auth with email + password. Login page at `/r/[tenant]/login`.
15. `/r/[tenant]/pos` and `/r/[tenant]/manage` redirect to login when signed out.
16. A signed-in user who is not a member of that tenant sees a 403 page.
    `/manage` requires role `owner` or `manager`; a waiter gets 403.
17. `/pos` and `/manage` exist as placeholder pages with a shared layout
    (header with restaurant name, user, role, sign out). No POS features yet.

### Demo mode
18. (Superseded by spec 013: the demo is the `is_demo` tenant, not `DEMO_MODE`.) With `DEMO_MODE=true`, the login page shows "Log in as manager" and
    "Log in as waiter" buttons for that tenant, and every page shows a slim
    banner: "Demo — data resets every night".
19. The nightly reset itself is phase 7; only the flag and the UI belong here.

### Tests and CI
20. Vitest is set up with at least the tenant-slug parsing logic covered
    (subdomain, path, reserved names, ports, `localhost`).
21. Playwright e2e covers: landing page; tenant by path; tenant by subdomain
    (`bistro.localhost`); unknown tenant 404; login redirect; demo login;
    cross-tenant 403; waiter blocked from `/manage`.
22. GitHub Actions on every PR: install, lint, typecheck, unit tests, build,
    `supabase start` + `db:reset` + `db:test`, then e2e. Required to be green.

### Agent tooling
23. `.claude/settings.json` with hooks:
    - after Edit/Write on `*.ts`/`*.tsx`: run ESLint and Prettier on that file;
    - before Bash: block `git push` to `main`, `git push --force`,
      `supabase db push`, and `rm -rf` outside the repo.
    Check the current Claude Code hooks documentation before writing them.
24. `.claude/skills/new-feature/SKILL.md` that encodes the workflow from
    `tech-lead.md` (spec → plan → issues → delegate → verify → PR), so the
    product owner can start a feature with `/new-feature docs/specs/NNN-*.md`.

### Documentation
25. README skeleton per `docs-writer.md` (sections may say "coming in phase N").
26. ADRs: `0001-nextjs-only-with-supabase.md` (why no Express in the portfolio
    version), `0002-tenant-resolution.md` (subdomain + path, `proxy.ts`),
    `0003-rls-multi-tenancy.md`.

## Out of scope

Reservations, queue, orders, POS screens, kitchen display, `/manage` password
re-auth, Realtime, PWA, Web Push, deployment, nightly reset job. Anything
fiscal, printing, Twilio or Stripe (never in this project).

## Suggested task split (the tech lead may change it in the plan)

1. `backend`: monorepo scaffold, Next.js app, Tailwind, Vitest, scripts, `.env.example`
2. `db-architect`: migrations, RLS, pgTAP, seed, types, Zod (after 1)
3. `backend`: `proxy.ts`, tenant loading, auth, role guards, demo login (after 2)
4. `frontend`: landing, public tenant page with menu, login, 403/404, placeholder
   layouts for `/pos` and `/manage`, demo banner (after 2, parallel with 3)
5. `qa`: Playwright suite (after 3 and 4)
6. tech lead: CI workflow, `.claude/settings.json` hooks, `new-feature` skill
7. `docs-writer`: README and ADRs (last)

## Decisions already made

- Repo name `horeca-manager`, public on GitHub.
- No LICENSE file yet (all rights reserved) until the product owner decides.
- Currency RON, default timezone Europe/Bucharest.

## Open questions

- None blocking. Record any new ones in the plan.
