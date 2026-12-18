# 0001. Next.js and Supabase only, no separate backend

- Status: Accepted
- Date: 2026-12-18

## Context

The project is a portfolio piece and a learning project for Next.js. One person
builds it. It must run for free: one Vercel Hobby project and one Supabase Free
project. `CLAUDE.md` says business logic lives in Server Actions and Route
Handlers, with no separate backend.

## Decision

- All business logic runs in Server Actions and Route Handlers in `apps/web`.
- Supabase provides Postgres, Auth and, in later phases, Realtime.
- Data safety comes from Row-Level Security in Postgres (ADR 0003), not from an API layer.
- Shared types and Zod schemas live in `packages/shared`, so the browser, the
  server and the database types come from one place.
- One deploy: Vercel Hobby for the app, Supabase Free for the database and auth.

## Alternatives considered

- **Express or Fastify next to Next.js.** Two deploys, two auth paths, CORS and
  duplicated types. It also adds a second server to learn and to pay for.
- **Nest or another framework backend.** Same costs as Express, plus a second
  programming model.
- **Supabase Edge Functions for all logic.** Deno runtime, a second language and a
  second deploy path. Server Actions cover the same needs in one codebase.

## Consequences

- One repository, one deploy and one set of types.
- Business rules sit next to the UI. Pure domain functions in `apps/web/lib/domain/`
  keep them testable without the framework.
- Every Server Action is a public HTTP endpoint. Each one must parse its input with
  Zod and call `requireMember` (ADR 0003).
- Realtime and the nightly reset come from Supabase and GitHub Actions. They are not
  part of the Next.js server.

### Production split (not built)

If the project ran at real restaurants, the likely split is:

- A separate worker service for work that must not wait for a web request: fiscal
  submission, print jobs, SMS and payment webhooks. It would hold its own
  credentials and read and write the same tables through the database.
- The domain functions in `apps/web/lib/domain/` would move to a shared package
  that both the web app and the worker import.
- The web app would keep the POS, the public pages and the admin area.
