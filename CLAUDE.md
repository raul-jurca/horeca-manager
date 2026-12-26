# Restaurant Platform — portfolio demo

Multi-tenant management platform for restaurants and bars: POS, kitchen display,
online reservations and a combined online + walk-in queue. Each restaurant is a
tenant with its own public page, QR menu, POS (`/pos`) and admin area (`/manage`).

This is a **public portfolio project** and a learning project for Next.js and
agent-driven development. Code quality, tests and documentation matter as much as
features.

## Stack

- **Next.js 16** (App Router, TypeScript strict), React Server Components by default
- **Server Actions** and **Route Handlers** for all business logic (no separate backend)
- **Supabase**: Postgres with Row-Level Security, Auth, Realtime
- **Zod** for every input crossing a boundary (forms, actions, route handlers)
- **Tailwind CSS** for styling
- **Vitest** (unit), **Playwright** (end-to-end), **pgTAP** via `supabase test db` (RLS)
- **pnpm workspaces + Turborepo**, deployed on **Vercel** (Hobby) + **Supabase** (Free)

## Repository layout

```
apps/web/
  proxy.ts                 # tenant resolution (subdomain -> /r/[tenant])
  app/(platform)/          # platform landing page
  app/r/[tenant]/          # public page, QR menu, reservations, queue (no login)
  app/r/[tenant]/pos/      # POS, table map, kitchen display (login)
  app/r/[tenant]/manage/   # admin area (login + password re-auth)
  lib/                     # server-only helpers, Supabase clients, domain logic
  components/
packages/shared/           # Zod schemas, generated DB types, shared constants
supabase/migrations/       # SQL migrations (the only way to change the schema)
supabase/tests/            # pgTAP tests for RLS policies
supabase/seed.sql          # demo data
e2e/                       # Playwright tests
docs/specs/                # feature specs written by the product owner (input)
docs/plans/                # implementation plans written by the tech lead
docs/adr/                  # architecture decision records
.claude/agents/            # agent definitions (see "Agent hierarchy")
```

## Commands

```
pnpm install
pnpm dev                 # all apps in dev mode
pnpm build
pnpm lint
pnpm typecheck
pnpm test                # Vitest
pnpm test:e2e            # Playwright
pnpm db:reset            # supabase db reset (migrations + seed)
pnpm db:test             # supabase test db (pgTAP / RLS)
pnpm db:types            # regenerate packages/shared/src/db.types.ts
```

Run `pnpm typecheck && pnpm lint && pnpm test` before reporting any task as done.

## Domain scope

In scope: tenants and staff roles, public page and QR menu, POS (tables, orders,
bills, split and close), kitchen/bar display (KDS), online reservations with
time-slot availability, a queue that mixes online and walk-in guests, a public
queue screen, Web Push notifications, basic stats, PWA with offline order queue.

**Out of scope — do not build:** fiscal receipts or fiscal devices, Verifactu,
receipt/kitchen printers, SMS/WhatsApp (Twilio), real payments (Stripe). They
are described in the README as the production architecture only.

## Multi-tenancy rules (non-negotiable)

- A tenant is resolved from the subdomain (`bistro.example.com`) **or** the path
  (`/r/bistro`). `proxy.ts` rewrites subdomains to `/r/[tenant]`, so pages only
  ever read `params.tenant`. Reserved subdomains: `www`, `dashboard`, `api`,
  `admin`, `app`.
- Every tenant-owned table has `tenant_id uuid not null references tenants(id)`,
  RLS enabled, and policies that restrict rows to members of that tenant.
  Public-read tables (menu, opening hours) get an explicit read-only public policy.
- Never trust a `tenant_id` sent by the client. Derive it from the route and
  check membership on the server.
- The Supabase **service role key** is used only in files that import
  `server-only`, and only for jobs that truly need it (seed, nightly reset).
  One more use is allowed: platform admin writes and invite emails, only behind
  `requireAdminResult()` / `requireAdmin()` through `adminRpc`, with the admin id taken
  from `auth.getUser()` (ADR 0011). Another: `deliver(ids)` in `lib/notifications/deliver.ts`
  sends the outbox rows a reservation or queue action just queued (reading a queue entry's push
  subscription for Web Push), and writes only their status
  fields (ADR 0012). Another: the seven guest write functions (`reservation_create_guest`,
  `reservation_cancel_guest`, `queue_join`, `queue_leave`, `queue_subscribe_push`,
  `guest_request_create`, `guest_request_cancel`) are executable by the service role only, called
  solely from `lib/guest/guest-rpc.ts`, and only after the rate limit allowed the request (ADR 0021,
  issue #255, spec 008). Another: `getDemoGuestTable` in `lib/guest-request/demo-table.ts` reads the
  demo restaurant's guest table code through `demo_guest_table` (service role only), only for a
  tenant flagged `is_demo`, for the demo login page link (spec 008 AC 31). The last: `takeRateLimits` in `lib/rate-limit/take.ts` calls
  `rate_limit_take` (service role only) before a public form or a sign-in runs. It stores only an
  HMAC of the IP, email or user id, and fails closed without `RATE_LIMIT_SECRET` (ADR 0021).
- Every new table ships with a pgTAP test proving tenant A cannot read or write
  tenant B's rows.

## Coding conventions

- Server Components by default; add `"use client"` only for interactivity.
- Every Server Action: parse input with a Zod schema from `packages/shared`,
  check the session and role, then do the work. Return
  `{ ok: true, data } | { ok: false, error }`; do not throw for expected errors.
- Domain logic (slot availability, queue ETA, bill splitting) lives in pure
  functions in `apps/web/lib/domain/` with Vitest tests, not inside components.
- Realtime channels are named `tenant:<tenantId>:<topic>`.
- `/manage` access: password re-auth issues a short-lived manage token
  (httpOnly cookie, 10 min idle timeout), revoked when leaving `/manage`. The
  blurred sidebar is UI only; every `/manage` action re-checks on the server.
- Mobile/tablet first. POS screens must work on a 10" tablet with touch.
- No new dependency without a one-line reason in the PR description.

## Design system

Colours, type, spacing, radius and shadows are defined in
`docs/design/tokens.json`; the rules for using them are in
`docs/design/README.md`. Read both before any UI work. Tokens become CSS
variables prefixed `--hm-` (light on `:root`, dark on `[data-theme="dark"]`) mapped in Tailwind
v4 with `@theme inline`. Never use raw hex values or Tailwind's default palette
in components. Status is never shown by colour alone.

### Screen index

`docs/design/SCREENS.md` lists every screen in the design canvas: the role it is
for (waiter, host, kitchen, manager, guest), its device, route, status and the
spec that covers it. The source of each screen is in `docs/design/screens/`.
Read the index, then the screen's source, before building or changing a page.

- The spec decides **what** is built; the screen shows **how** it looks and who
  it is for. Where a screen disagrees with a spec or with
  `docs/design/README.md`, stop and report it to your caller; do not pick one.
- Never build a screen whose status is `prototype` unless an approved spec asks
  for it.
- The files in `docs/design/screens/` are references, not code: do not import
  them or copy their inline styles. Do not edit them or the index by hand; both
  are a synced copy of the canvas and are replaced at every sync.

## Demo mode

The demo is a tenant flagged `is_demo` (spec 013), not an environment switch. Its
login page offers one-click logins (manager, waiter, kitchen, host) on fictional
data, its pages show a banner saying data resets nightly, and its visitors can
switch its plan. `private.reset_demo_tenant` restores it and reseeds the sample
floor; a GitHub Actions cron runs the reset (phase 10), which also keeps the
Supabase project active. Never add behaviour that depends on an environment flag
for the demo.

## Git workflow

- One GitHub issue per task. Branch: `feat/<issue>-<slug>` (or `fix/`, `chore/`).
- Implementers work in their own worktree:
  `git worktree add ../wt-<issue> -b feat/<issue>-<slug> <base-branch>`,
  where `<base-branch>` is the branch named by the tech lead.
- Conventional Commits (`feat:`, `fix:`, `test:`, `docs:`, `chore:`).
- Agents open pull requests. The **tech lead merges** a PR into `main` once the
  local checks for what it touches have passed and the reviews required by the
  definition of done have passed (product owner decisions, 2026-12-18 and
  2026-12-25); the product owner may also merge. CI runs only by hand
  (`workflow_dispatch`), not on pull requests or merges: follow the merge rule in
  `CONTRIBUTING.md` (local checks before merging, listed in the PR; the full suite
  once at the end of each phase, fixed before the next phase starts). Merge with
  `gh pr merge <n> -R raul-jurca/horeca-manager --squash` (the guard hook allows
  only this shape). When a check fails, the tech lead fixes it, directly or
  through an implementer, until it is green.
  Never push to `main`.
- A pull request changes **at most 50 files**. A larger PR is allowed only when
  splitting it would leave `main` broken; the PR description must say why.

## Definition of done

1. Acceptance criteria from the spec are met.
2. `pnpm typecheck`, `pnpm lint`, `pnpm test` pass; `pnpm db:test` passes if SQL changed.
3. User-facing flows have a Playwright test.
4. `code-reviewer` found no blocking issues; `security-reviewer` too if the task
   touches SQL, auth, `/manage`, or tenant resolution.
5. Docs updated (README, ADR for any architectural choice).

## Human-owned code (learning mode)

The product owner writes these areas by hand to learn Next.js. Agents **must not
write implementation code here**; they may only review, write tests, and leave
`// TODO(owner):` notes:

- (none at the moment; `/pos` was handed back to the agents on 2026-12-18)

The product owner edits this list as the project goes on.

## Agent hierarchy

```
Product owner (human)        specs, approvals, merges
└── tech-lead                plans, issues, delegation, integration, PRs
    ├── db-architect         schema, migrations, RLS, seed, shared types
    ├── backend              Server Actions, domain logic, Realtime
    ├── frontend             pages, components, PWA
    └── qa                   end-to-end tests, tenant isolation checks
        └── (any of the above can call)
            code-reviewer · security-reviewer · test-writer · docs-writer
```

Level-3 agents never delegate further. If an agent is blocked or a spec is
ambiguous, it stops and reports to its caller instead of guessing.
