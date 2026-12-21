/**
 * Sample route params for Cache Components (docs: dynamic-routes.md, "With
 * Cache Components"). Without `generateStaticParams`, `params` is runtime data
 * and the tenant layout's `await params` makes the whole route request-time,
 * so only `loading.tsx` is in the static shell. With it, `params` is known at
 * build time and the real content is rendered (and cached) as page HTML.
 *
 * The sample is a placeholder, not a database read: `next build` must work
 * with no database. `"__placeholder__"` fails `tenantSlugSchema`, so the layout
 * calls `notFound()` for it (the documented "placeholder param" pattern,
 * messages/empty-generate-static-params.md). Real slugs render on their first
 * request and are then served from the cache.
 */
export const PLACEHOLDER_TENANT = "__placeholder__";
// Valid UUID shape would hit the DB; this is not one, and the layout 404s first.
export const PLACEHOLDER_ITEM = "__placeholder__";
