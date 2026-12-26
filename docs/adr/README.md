# Architecture decision records

Each record explains one architectural choice: the context, the decision, the
alternatives and the consequences. Records are numbered in the order they were made
and are not rewritten. A new decision that replaces an old one gets a new number.

| No. | Title | Status |
| --- | --- | --- |
| [0001](0001-nextjs-only-with-supabase.md) | Next.js and Supabase only, no separate backend | Accepted |
| [0002](0002-tenant-resolution.md) | Tenant resolution by subdomain or path | Accepted |
| [0003](0003-rls-multi-tenancy.md) | Row-Level Security for multi-tenancy, with checks in the app | Accepted |
| [0004](0004-cache-components.md) | Keep cacheComponents on | Accepted |
| [0005](0005-public-page-caching-and-seo.md) | Public page caching, request-time status and SEO | Accepted |
| [0006](0006-pos-data-model-and-writes.md) | POS data model and writes | Accepted |
| [0007](0007-pos-table-shapes-and-map-elements.md) | POS table shapes and map elements | Accepted |
| [0008](0008-demo-tenant.md) | The demo tenant | Accepted |
| [0009](0009-plans-and-feature-guards.md) | Plans and feature guards in the database, server and proxy | Accepted |
| [0010](0010-platform-role-vs-tenant-roles.md) | The platform role is separate from tenant roles | Accepted |
| [0011](0011-service-role-for-admin-functions.md) | Admin functions are service role only, behind `requireAdminResult` | Accepted |
| [0012](0012-notification-outbox-and-deliver.md) | The notification outbox and `deliver` (service role) | Accepted |
| [0013](0013-manage-token-and-revocation.md) | The /manage re-auth token and its revocation | Accepted |
| [0014](0014-turned-off-members.md) | Turned-off members are enforced in `is_member` and `has_role` | Accepted |
| [0015](0015-settings-and-menu-writes-through-definers.md) | Settings and menu writes only through definer functions; used items are archived | Accepted |
| [0016](0016-manage-session-in-the-database.md) | The /manage re-auth is enforced in the database | Accepted |
| [0017](0017-archive-and-stats-known-limit.md) | Archive instead of delete for rows with history; stats use the current opening hours | Accepted |
| [0018](0018-activity-log-by-statement-triggers.md) | Activity log by statement triggers, append-only and read only through definers | Accepted |
| [0019](0019-deactivated-tenants.md) | A deactivated tenant is enforced in `is_member` and `has_role` | Accepted |
| [0020](0020-billing-and-plan-write-paths.md) | Billing and plans each have one write path, and the billing state is derived | Accepted |
| [0021](0021-rate-limiting.md) | Rate limiting through a service-role counter, keyed by HMAC | Accepted |
| [0022](0022-scheduled-jobs-erasure-and-email.md) | Scheduled jobs, guest-data erasure and production email | Accepted |
| [0023](0023-offline-order-queue-and-service-worker.md) | The offline order queue lives in IndexedDB, and the service worker caches only static files | Accepted |
| [0024](0024-guest-request-expiry-and-realtime-channel-store.md) | Guest request expiry is computed on read, and one Realtime subscriber per tab feeds the /pos screens | Accepted |
