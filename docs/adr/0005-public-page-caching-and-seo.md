# 0005. Public page caching, request-time status and SEO

- Status: Accepted
- Date: 2026-12-21

## Context

The public pages (`/r/[tenant]`, `/r/[tenant]/menu` and `/r/[tenant]/menu/[itemId]`)
are read by guests on phones, often on weak connections, and by search engines.
Every visitor sees the same tenant data, so it can be cached. Two parts of the
page depend on the time or on the request: the open or closed status with the
"today" highlight in the hours table, and the "See the menu" link, whose form
depends on the request host (`bistro.<root>/menu` or `/r/bistro/menu`).

With `cacheComponents` on ([ADR 0004](0004-cache-components.md)), the static shell
streams with status 200 before any page code runs. A page cannot turn a missing
menu item into a 404 after that. Canonical URLs, the sitemap and robots.txt need one
fixed origin, which request headers cannot supply. The QR code must be made
without a call to a third-party service (spec 002, AC 18).

## Decision

**Public data is cached in the loaders, with a cookie-less client.**

- Public reads use `createPublicClient()` (`lib/supabase/public.ts`). It never
  carries a user session, so the result is the same for every visitor and safe to
  cache.
- The cache sits in the data loaders (`"use cache"`, `cacheTag`, `cacheLife`), not
  in the page components. Tags and profiles:
  - `tenant:<slug>` for the profile and tenant identity (`get-tenant-profile.ts`,
    `get-tenant.ts`), `cacheLife("minutes")`;
  - `tenant:<id>:menu` for the menu (`get-menu.ts`), `cacheLife("minutes")`;
  - `tenant:<id>:hours` for the opening hours (`get-opening-hours.ts`),
    `cacheLife("minutes")`;
  - `tenants` for the slug list (`list-tenants.ts`), `cacheLife("hours")`.
  A lookup by id also adds `tenant:<slug>` once the row is read, so one tag refreshes
  both lookups.
- No code calls `revalidateTag` yet. The code that changes the data must call it:
  - phase 6, profile or name edits: `revalidateTag('tenant:<slug>')`;
  - phase 6, menu edits: `revalidateTag('tenant:<id>:menu')`;
  - phase 6, hours edits: `revalidateTag('tenant:<id>:hours')`;
  - phase 6, a tenant created or removed: `revalidateTag('tenants', 'max')`;
  - phase 7, the nightly reset: every tag above for each tenant it rewrites.

**Two request-time parts, inside `<Suspense>` (plan L4).**

- `LiveOpenStatus` and `LiveHoursTable` (`components/public/LiveOpening.tsx`) call
  `await connection()`, then run the pure `getOpeningStatus` function
  (`lib/domain/opening-status.ts`). The hours data still comes from the cached loader.
- `MenuLink` (`components/public/MenuLink.tsx`) calls `tenantHref`, which reads the
  request host to choose the link form.
- Each part has a fallback of the same size, so the content does not shift when it
  loads.

**Unknown menu items get a real 404 from the proxy.**

- `gateTenantRequest` (`lib/routing/gate-tenant.ts`) answers 404 for `/menu/<id>`
  when the id is malformed, not lowercase, not an item of this tenant, or unknown.
  A malformed id never reaches the database.
- The check (`lib/tenant/proxy-menu-item.ts`) reads the tenant's item id set with the
  anon key and keeps it for 30 seconds, one entry per tenant. Random ids cost no
  extra query. A failed lookup answers 503 with `retry-after: 5`.
- The item page also calls `notFound()` when `getMenuItem` returns null. That is a
  second check, not the source of the status.

**Canonical URLs use one origin and the path form.**

- `canonicalUrl(slug, path)` (`lib/seo/canonical.ts`) builds
  `<NEXT_PUBLIC_SITE_URL>/r/<slug><path>`. `siteUrl()` (`lib/site-url.ts`) reads
  the variable and never the request headers. The helper feeds the canonical link,
  the Open Graph URL, JSON-LD, the sitemap and the QR target. The path form is used
  because subdomains need DNS, and Vercel Hobby has no custom domain
  (spec 002, D4).
- `app/sitemap.ts` calls `await connection()` before it reads the tenant slugs, so
  the sitemap is generated per request. `next build` then does not need the database,
  and tenants that change after a deploy are listed. The slug list stays cached under
  tag `tenants`.
- `robots.ts` and `sitemap.ts` are root-host files. `decideRoute`
  (`lib/domain/tenant-host.ts`) treats `.txt` and `.xml` paths as static files, so on
  a tenant subdomain they are not rewritten and the platform files are served as they
  are. This is accepted (plan L8, with a correction): every canonical URL and sitemap
  entry uses the path form, so a subdomain that serves the same files does not create
  a second set of URLs.

**The QR code is made on the server.**

- `lib/qr/menu-qr.ts` uses the `qrcode` package (approved in spec 002, D3). It returns
  an SVG string and a 1024 px PNG. Error correction is M and the quiet zone is 4
  modules. The colours are literal black on white, so a dark theme cannot invert the
  code.
- The Route Handlers `manage/qr/svg` and `manage/qr/png` call `qrDownload`
  (`lib/qr/qr-download.ts`). It runs `requireMember(slug, ["owner", "manager"])`,
  builds the URL from `siteUrl()` and the route slug, and returns the file as an
  attachment with `cache-control: private, no-store` and `nosniff`.

**Accepted limitation: the repeated hour (plan L5).**

- Opening periods are laid out in wall-clock minutes, and only the final boundary is
  converted to an instant (`lib/domain/opening-status.ts`). In the repeated hour
  when clocks go back, a period that closes inside that hour (03:00 to 04:00 in
  Europe/Bucharest) can show a stale status until the hour ends. The tests cover
  hours past midnight, closed days and the switches to and from summer time. They
  do not cover this repeated hour.

**Public pages render without JavaScript.**

- `[tenant]` has no real `generateStaticParams`, so `params` is runtime data. A
  `loading.tsx` above the awaits made the static shell only a skeleton, and the
  content was streamed into hidden blocks that need JavaScript to show.
- The three public pages export `generateStaticParams` with a placeholder slug
  (`(public)/static-params.ts`). The placeholder fails `tenantSlugSchema` and
  returns 404, and the build reads no database. Real slugs render on the first
  request and are cached after that. This follows the Next.js docs
  `messages/blocking-route.md` and `messages/empty-generate-static-params.md`.
- The public routes have no `loading.tsx`. The only streamed parts are the
  open/closed line and the "Today" marker, and their fallback is the static hours
  table.

## Update (2026-12-25): revalidateTag forms

Next.js 16 deprecates the one-argument `revalidateTag(tag)`. It behaves like
`{ expire: 0 }` and may be removed later. Use these forms instead:

- In a Server Action, `updateTag(tag)`. It also refreshes the client cache. The POS
  sold-out action (spec 003, AC 27) uses it.
- In a Route Handler, or anywhere outside a Server Action, `revalidateTag(tag, { expire: 0 })`.
  The data expires at once.
- `revalidateTag('tenants', 'max')` stays valid. A profile argument is not deprecated.

The `revalidateTag` calls listed under "Decision" are written in the old form. Use the
forms above when they are implemented.

## Alternatives considered

- **Cache the whole page, status included, for a few minutes.** The status would be
  wrong for minutes after each change. Rejected.
- **Make the whole page dynamic.** This removes the static shell that mobile
  visitors need ([ADR 0004](0004-cache-components.md)). Rejected.
- **Compute the status in the browser.** This needs JavaScript, and the text would be
  empty or wrong until it runs. Rejected.
- **Call `notFound()` in the item page only.** With the static shell, the status
  stays 200 (ADR 0004). Kept as a second check only.
- **Query the database for every item request in the proxy.** This adds a query to
  each request. Rejected in favour of a per-tenant id set.
- **Build canonical URLs from the request host.** Any client can send any host, and
  subdomains need DNS. Rejected.
- **Use a hosted QR service.** Each view would depend on an outside service, which
  AC 18 rules out. Rejected.
- **Generate the QR code in the browser.** This adds client JavaScript to a staff page
  for work the server does in a few lines. Rejected.

## Consequences

- Public pages can be served from cache for minutes. A tenant change is visible at
  once only if the matching tag is revalidated. Phases 6 and 7 must follow the list
  above.
- The public pages have three small request-time parts, each with a fallback.
- A deleted menu item can pass the proxy gate for up to 30 seconds. The item page
  then calls `notFound()`, which cannot set a 404 once streaming has started, so the
  status in that window is not guaranteed to be 404. A new item can return 404 for up
  to 30 seconds.
- Each server instance keeps its own id-set and tenant lookup caches. They are not
  shared between instances.
- Search engines index the path form (`/r/<slug>`), even for a tenant that guests
  reach by subdomain.
- The canonical URLs and the printed QR codes both depend on `NEXT_PUBLIC_SITE_URL`.
  If the site moves to another origin, a printed code keeps pointing at the old one
  until it is printed again. Changing the origin needs a redeploy.
- The app gains two dependencies: `qrcode` and `@types/qrcode`.
- A cold first request for a real tenant waits for the cached queries; there is
  no route-level skeleton. Later requests come from the cache.
- On a tenant subdomain with JavaScript off, the "See the menu" fallback link
  points to `/r/<slug>/menu`, which the proxy answers with 404 on that host. With
  JavaScript, the host-aware link replaces it. This is accepted because
  production uses the path form (D4).
