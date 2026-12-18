# Restaurant Platform

A multi-tenant management platform for restaurants and bars. Each restaurant is a
tenant with its own public page and QR menu, a POS for waiters, a kitchen display,
online reservations and a queue that mixes online and walk-in guests. It is a
portfolio project and a learning project for Next.js and for agent-driven
development. All data is fictional.

Status: phase 1 of 7 (foundation). See [docs/ROADMAP.md](docs/ROADMAP.md).

## Live demo

Coming in phase 7. There is no public URL yet.

Demo accounts. The password for every account is `Password@123!`.

| Email                      | Restaurant (tenant slug)    | Role    | One-click button  |
| -------------------------- | --------------------------- | ------- | ----------------- |
| `manager@bistro.demo`      | Bistro Central (`bistro`)   | manager | Log in as manager |
| `waiter@bistro.demo`       | Bistro Central (`bistro`)   | waiter  | Log in as waiter  |
| `manager@barul-vechi.demo` | Barul Vechi (`barul-vechi`) | manager | Log in as manager |
| `waiter@barul-vechi.demo`  | Barul Vechi (`barul-vechi`) | waiter  | Log in as waiter  |
| `staff@barul-vechi.demo`   | Barul Vechi (`barul-vechi`) | host    | none              |

With `DEMO_MODE=true`, the login page at `/r/<tenant>/login` (for example
`/r/bistro/login`) shows the one-click buttons. The `staff@barul-vechi.demo` account
has no button. It is a member of Barul Vechi only, so it is used to check that
other restaurants stay closed to it.

The demo banner already says the data resets every night. That reset job is part of
phase 7. Until then, reset the local data with `pnpm db:reset`.

## Screenshots

Coming in phase 7.

## Features

Phase 1 (foundation):

- pnpm and Turborepo monorepo with a Next.js 16 app and a shared package
- Multi-tenant database in Postgres, with Row-Level Security on every table
- Tenant resolution by subdomain (`bistro.example.com`) or by path (`/r/bistro`)
- Email and password login with four roles: owner, manager, waiter, host
- Role checks at the proxy and on the server, with 404, redirect and 403 pages
- Demo mode flag: one-click logins and a demo banner
- Continuous integration: format, lint, types, unit tests, hook tests, build,
  database tests and end-to-end tests
- Agent tooling: role-based agent definitions, guardrail hooks and a feature skill
- `/pos` placeholder page (in progress)

Later phases (see [docs/ROADMAP.md](docs/ROADMAP.md)):

- Phase 2: public restaurant page and QR menu, with allergens and SEO
- Phase 3: POS (table map, orders, bills) and kitchen and bar display
- Phase 4: online reservations with time slots, table assignment and no-shows
- Phase 5: queue with live position and ETA, public queue screen, Web Push
- Phase 6: `/manage` with password re-login, menu, tables and staff admin, basic stats
- Phase 7: offline order queue (PWA), nightly demo reset, rate limiting, deploy

## Architecture

```mermaid
flowchart LR
  browser["Browser<br/>bistro.example.com/pos<br/>or example.com/r/bistro/pos"]
  subgraph next ["Next.js 16 (App Router)"]
    proxy["proxy.ts<br/>1. refresh session<br/>2. resolve tenant, rewrite to /r/[tenant]<br/>3. gate: 404, 307 or 403"]
    rsc["Server Components<br/>public pages, cached loaders"]
    actions["Server Actions and Route Handlers<br/>Zod input, requireMember"]
  end
  subgraph supa ["Supabase"]
    auth["Auth<br/>email and password"]
    db[("Postgres<br/>tenant_id on every table, RLS")]
  end
  browser --> proxy
  proxy --> rsc
  proxy -. "tenant and membership lookup" .-> db
  proxy --> auth
  rsc --> db
  actions --> db
  actions --> auth
```

- A subdomain (`bistro.example.com`) and a path (`localhost:3000/r/bistro`) both reach
  `/r/[tenant]`. The proxy decides the HTTP status before any page streams
  ([ADR 0002](docs/adr/0002-tenant-resolution.md), [ADR 0004](docs/adr/0004-cache-components.md)).
- The database enforces tenant isolation with RLS, even when app code does not
  ([ADR 0003](docs/adr/0003-rls-multi-tenancy.md)).

## Tech stack

- **Next.js 16**: App Router, TypeScript strict, React Server Components, Server
  Actions, Route Handlers, `cacheComponents`
- **Supabase**: Postgres with Row-Level Security, Auth, and Realtime (later phase)
- **Zod**: every input that crosses a boundary (forms, actions, route handlers)
- **Tailwind CSS v4** for styling
- **Vitest** for unit tests, **Playwright** for end-to-end tests, **pgTAP** through
  `supabase test db` for the RLS tests
- **pnpm workspaces** and **Turborepo**
- **Vercel** (Hobby) and **Supabase** (Free) for deploy (phase 7)

## How this was built with AI agents

The project is built by a team of Claude agents under one human product owner. The
hierarchy is set in [CLAUDE.md](CLAUDE.md):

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

The flow for each phase is spec, then plan, then issues, then delegation, then
verification, then a pull request:

1. The product owner writes a spec in `docs/specs/`.
2. The tech lead writes a plan in `docs/plans/` and waits for approval.
3. The tech lead opens one GitHub issue per task and delegates each task to an agent
   in its own git worktree.
4. The tech lead checks every hand-back: the diff, the scope, the tests and a review.
5. Agents open pull requests. Only the product owner merges.

The `/new-feature` skill (`.claude/skills/new-feature/SKILL.md`) runs this flow for
one spec. Agents never push to `main` and never merge.

Guardrail hooks in `.claude/settings.json` run without asking:

- After each edit to a `.ts` or `.tsx` file, ESLint and Prettier run on that file.
- Before each shell command, a guard blocks pushes to `main`, force pushes,
  `supabase db push`, recursive `rm` outside the repo, and `gh pr merge`.

The POS is written by hand. The product owner writes everything under
`apps/web/app/r/[tenant]/pos/` as a learning exercise, with an agent as a pair. Agents
write only what the POS imports (such as `requireMember` and the staff header) and the
tests. Each POS section has a step-by-step guide in the plan. Agents review the POS code
and leave `// TODO(owner):` notes only.

## Local setup

Prerequisites:

- Node.js 22 or newer (see `.nvmrc`)
- pnpm. Run `corepack enable` once; the pnpm version is pinned in `package.json`
- Docker, running
- Supabase CLI (the `supabase` command)

Steps:

```bash
pnpm install
supabase start                  # local Postgres, Auth and Studio in Docker; the first run downloads images
pnpm db:reset                   # applies migrations and loads the demo seed
supabase status -o env          # copy the ANON_KEY value from the output
```

Create `apps/web/.env.local` (git-ignored):

```bash
NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321
NEXT_PUBLIC_SUPABASE_ANON_KEY=<ANON_KEY from supabase status>
DEMO_MODE=true
ROOT_DOMAIN=localhost:3000
```

Then start the app:

```bash
pnpm dev
```

Open:

- `http://localhost:3000`: the platform page
- `http://localhost:3000/r/bistro`: the Bistro Central public page
- `http://bistro.localhost:3000`: the same restaurant through its subdomain.
  Chromium resolves `*.localhost` to 127.0.0.1, so no `/etc/hosts` change is needed.
- `http://localhost:3000/r/bistro/login`: the staff login with the demo buttons

If port 3000 is busy, run `pnpm --filter web exec next dev --port 3111` and set
`ROOT_DOMAIN=localhost:3111` in `apps/web/.env.local`.

### Scripts

All scripts are in the root `package.json`.

| Command             | What it does                                                          |
| ------------------- | --------------------------------------------------------------------- |
| `pnpm install`      | Installs all workspace dependencies                                   |
| `pnpm dev`          | Runs every app in dev mode (through Turborepo)                        |
| `pnpm build`        | Builds every package and app                                          |
| `pnpm lint`         | Runs ESLint in every package                                          |
| `pnpm typecheck`    | Runs TypeScript in every package                                      |
| `pnpm test`         | Runs the Vitest unit tests                                            |
| `pnpm test:hooks`   | Runs the tests for the `.claude/hooks` guard scripts                  |
| `pnpm test:e2e`     | Runs the Playwright end-to-end tests                                  |
| `pnpm format`       | Formats the repository with Prettier                                  |
| `pnpm format:check` | Checks formatting without changing files                              |
| `pnpm db:reset`     | Resets the local database: runs migrations, then the seed             |
| `pnpm db:test`      | Runs the pgTAP tests for the RLS policies                             |
| `pnpm db:types`     | Regenerates `packages/shared/src/db.types.ts` from the local database |

### Tests

- `pnpm test`: unit tests for domain logic, routing, auth helpers and Zod schemas.
- `pnpm test:hooks`: tests for the guardrail hook scripts.
- `pnpm db:test`: database tests. They prove that one tenant cannot read or write
  another tenant's rows. Needs `supabase start` and `pnpm db:reset`.
- `pnpm test:e2e`: Playwright tests in Chromium, for the desktop and 10-inch tablet
  viewports. The config starts its own dev server. Needs `supabase start` and
  `pnpm db:reset`. The first run may need `pnpm exec playwright install chromium`.
  If port 3000 is busy, run `E2E_PORT=3111 pnpm test:e2e`.

## Environment variables

Copy `.env.example` to `apps/web/.env.local` for local work. Variables that start with
`NEXT_PUBLIC_` are written into the browser bundle. Every other variable is read on the
server only.

| Variable                        | Public          | Required            | Purpose                                                                                                                                                                   |
| ------------------------------- | --------------- | ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `NEXT_PUBLIC_SUPABASE_URL`      | yes             | yes                 | Supabase API URL. Local: `http://127.0.0.1:54321`                                                                                                                         |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | yes             | yes                 | Supabase anon key. Safe in the browser, because RLS limits what it can read                                                                                               |
| `SUPABASE_SERVICE_ROLE_KEY`     | no, server only | no                  | Bypasses RLS. The app does not read it in any request path today. It is reserved for seed and reset jobs. Never add a `NEXT_PUBLIC_` prefix                               |
| `DEMO_MODE`                     | no              | no, default `false` | `true` turns on one-click demo logins and the demo banner. Rate limiting and the nightly reset come in phase 7                                                            |
| `ROOT_DOMAIN`                   | no              | for subdomains      | Root domain for tenant subdomains, for example `localhost:3000` or `example.com`. When it is unset in production, subdomains are off and the `/r/<slug>` form still works |
| `E2E_PORT`                      | no              | no, tests only      | Port for Playwright and its dev server. Default `3000`                                                                                                                    |

## Production architecture (not built)

These items are out of scope. Nothing for them is built, and no keys or accounts exist.
Each one is **not part of this repository**.

- **Fiscal receipts, fiscal devices and Verifactu.** A separate bridge service would
  send closed bills to a fiscal device or service and store the reply on the bill.
  The POS would write a bill event and never talk to the device directly.
- **Receipt and kitchen printers.** A print bridge on the restaurant network would
  read new tickets (through Realtime or polling) and print them. A printer outage
  would not block the POS.
- **SMS and WhatsApp through Twilio.** Route Handlers or a worker would send
  messages. Delivery status would come back through a signed webhook.
- **Payments through Stripe.** A Server Action would start a Checkout session. A
  signed webhook, verified in a Route Handler, would mark the bill paid. The handler
  would be idempotent.

## License

All rights reserved. There is no license yet.
