# 0019. A deactivated tenant is enforced in `is_member` and `has_role`

- Status: Accepted
- Date: 2026-12-26

## Context

The platform admin can stop a restaurant without deleting it (spec 009, amendment 3). A
deactivated restaurant keeps every row: orders, menu, staff, bookings, queue entries and
invites. Its staff must lose access at once, its public pages must say it is closed, and the
guests who already hold a private booking or queue link must still be able to see it and cancel.

ADR 0014 already solved the same problem for one member: every policy, definer function and the
Realtime policy decide access through `private.is_member` and `private.has_role`, so a flag
checked there is enforced everywhere. This record extends that rule from the member to the tenant.

## Decision

- **A column.** `tenants.deactivated_at timestamptz`, null while active. It is the only new
  `tenants` column that any client role may read, because the proxy and the public pages need it.
  No client role may update it. The state is changed only by `admin_set_tenant_active`, which is
  service role only and audited (`deactivate_tenant`, `reactivate_tenant`). The demo tenant is
  refused (AD011), because the nightly reset owns it.
- **One place, again.** `private.tenant_is_active(tenant_id)` is checked in `private.is_member`
  and `private.has_role`, and so in every RLS policy, every definer built on them, and the
  `realtime.messages` policy. It is also checked in `public.member_context`, so the gate gets no
  row, and in each function that reads the active-member column directly.
- **A catalog test keeps it that way.** pgTAP file 027 scans `pg_proc.prosrc` for any function
  that reads the active-member column and neither calls `tenant_is_active` nor is on a documented
  allowlist. Each allowlist entry has a reason. A new function that forgets the check fails the
  test.
- **Open sessions and screens.**
  - Deactivating revokes every live `/manage` session of the tenant in the same transaction.
    Reactivating does not bring them back: owners and managers enter their password again.
  - `manage_open_session` takes a share lock on the tenant row, so it cannot race a deactivation.
    The other tenant row locks are `FOR NO KEY UPDATE`, so two writers do not deadlock.
  - Both directions send the `tenant:<id>:plan` broadcast (the plan-change path), so open `/pos`
    and `/manage` screens refresh and the gate answers with the deactivated page.
- **The gate.** For a staff area of a deactivated tenant the proxy answers 403 with `tenant-off`,
  before it looks at membership, so even a member sees "deactivated" and not "access denied". For
  a public path it rewrites to `tenant-closed`: 503, `Retry-After`, `noindex`, `no-store`, so a
  search engine treats it as an outage. `tenant-off` and `tenant-closed` are internal targets of the
  proxy: for an active restaurant both answer 404, so a shared link cannot call an open restaurant
  closed. The proxy marks its own rewrites to them with an internal request header
  (`x-hm-proxy-rewrite`, removed from every incoming request by `refreshSession`, so a client cannot
  forge it). A marked request can meet a restaurant that is active again, when it was reactivated
  inside the 30-second tenant cache: the route then answers an honest 503 with `Retry-After: 5`, not
  404 (issue #238). The answer is a plain-text 503, since the closed and off pages would be false for
  an active restaurant, and also when the state cannot be read (access stays blocked either way). Only an
  unmarked, direct visit gets the 404. A public Server Action POST
  (book, join the queue) is not rewritten, because the 503 HTML would break the client's parse. It passes through the gate and the database
  refuses it (RS011, QU010), and the form shows that. A staff-area POST gets the 403 page like any other staff request.
  The sitemap leaves the tenant out. The sign-in action
  refuses the tenant without using up the password-attempt limit.
- **Guest links are exempt.**
  - `/book/<token>` and `/queue/<token>` keep working through four readers and writers only:
    `reservation_lookup`, `reservation_cancel_guest`, `queue_live` and `queue_leave` (plus the
    `.ics` route). They show a notice and the restaurant's public phone.
  - Every other guest function goes through `private.res_public_tenant` or
    `private.qu_public_tenant`, which refuse a deactivated tenant (RS011, QU010). Nothing new can
    be booked or joined.
  - Invites are refused too (AD010, MG018, IV011).
- **No automatic cancel.** Deactivating cancels no booking and no queue entry and sends no
  message. The owner asked to keep the data. The confirmation dialog shows the counts
  (`admin_tenant_deactivation_impact`) so the admin can tell the restaurant.
- **Jobs.** Activity-log pruning and guest-data erasure still run for a deactivated tenant,
  because retention and GDPR do not pause. Queued outbox messages are still delivered. The usage
  snapshot includes the tenant with `active = false`.

## Alternatives considered

- **Check the flag in each policy and each function.** Rejected for the reason of ADR 0014: one
  forgotten check is a hole. One helper cannot be forgotten, and the catalog test covers the
  functions that bypass it.
- **Delete the tenant.** Already possible only while it is empty. It would destroy the data the
  owner wants to keep.
- **Block only in the proxy.** Rejected. The proxy is a convenience for the page. A Server Action,
  a Realtime channel or a direct API call must be refused by the database too.
- **Cancel bookings and the queue on deactivation.** Rejected by the owner (spec 009 amendment 3,
  Q1). The guests keep their private links instead.

## Consequences

- Everything built on `is_member` or `has_role` follows the flag without a change.
- A function that reads the active-member column directly must call `tenant_is_active` or be added
  to the allowlist with a reason. The pgTAP test fails until one of the two is done.
- A private Realtime channel that is already joined keeps receiving until it rejoins. Every write
  from that screen is refused, so this is accepted.
- The proxy's 30-second tenant cache is the known delay for a public page after a change.
