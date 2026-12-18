# 0004. Keep cacheComponents on

- Status: Accepted
- Date: 2026-12-18

## Context

Next.js 16.5 turns on `cacheComponents` and `partialPrefetching` by default.
`apps/web/next.config.ts` keeps both on. With `cacheComponents`, a page or layout
is prerendered as a static shell, and anything that reads request data (cookies,
headers, the session, the current time) must be marked as dynamic.

## Decision

- Keep `cacheComponents` and `partialPrefetching` on (plan decision L1).
- Public loaders (tenant identity and the menu) use `"use cache"` with `cacheTag`
  and `cacheLife`. Tags: `tenant:<slug>` for the tenant and `tenant:<id>:menu` for
  the menu. Menu edits must call `revalidateTag`.
- Staff layouts that read the session call `await connection()` first, or read the
  session inside `<Suspense>`.
- Layouts that read request data export `instant = false`. This tells Next not to
  run its instant-navigation check on the segment.
- Real HTTP statuses for 404, 307 and 403 come from `proxy.ts`, not from layouts
  (ADR 0002, ADR 0003).

## What it changed

- The static shell streams with status 200 before any layout or page code runs.
  `notFound()`, `redirect()` and `forbidden()` inside a layout cannot change the
  status once streaming has started. This was issue #18.
- Plan decision L9 first said `instant = false` would fix the status. Plan
  decision L10 corrected that. `instant = false` only removes the dev "Issue" error
  for gating layouts. The proxy gate now decides the status.
- Session reads in layouts need `connection()` first. The Supabase session check
  reads the clock, which the prerender check rejects.

## Alternatives considered

- **Turn `cacheComponents` off.** Dynamic by default, and layouts could set statuses
  again. Rejected. It works against the Next.js 16.5 default, and it removes the
  static shell for public pages. The status problem is already handled by the proxy.
- **Force every staff page to be dynamic.** Works, but the layout still streams 200
  unless the proxy gates it. The cost of the change is not paid back.

## Consequences

- A staff page must never prerender private data (ADR 0003).
- Before using a Next.js API, read the matching guide in
  `node_modules/next/dist/docs/`, as `apps/web/AGENTS.md` says. Some APIs changed
  in Next 16.
- The menu is cached for minutes and is invalidated by tag. Any code that edits the
  menu must call `revalidateTag('tenant:<id>:menu')`.
- The proxy does its own tenant lookups with a plain fetch and a short in-memory
  cache. They are not part of the Next.js cache.
