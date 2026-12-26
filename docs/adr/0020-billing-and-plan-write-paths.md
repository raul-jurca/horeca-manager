# 0020. Billing and plans each have one write path, and the billing state is derived

- Status: Accepted
- Date: 2026-12-26

## Context

The platform records by hand whether a restaurant pays (spec 009, amendment 3): a billing period,
the next billing date, "Mark as paid", and a complimentary flag. There are no payments, no
invoices and no emails. A later phase adds Stripe, and its webhook must write the same fields
through the same code, not through a second path that could disagree.

The plan already has the same need: the owner asked that plan assignment stay in one place so a
future webhook can call it.

## Decision

- **One writer for billing.** `private.tenant_billing_apply` is the only code that writes
  `billing_period`, `next_billing_on`, `billing_anchor_day` and `complimentary`. It validates the
  values, locks the tenant row and writes one audit row with `from`, `to` and `source`. It has no
  client grant. It takes an audit action, so "Mark as paid" writes its own `mark_tenant_paid` row.
  - The admin calls it through two service-role functions, `admin_set_tenant_billing` and
    `admin_mark_tenant_paid`. Stripe will call it from a server-only webhook with
    `p_source = 'stripe'`.
  - The four columns have no client grant. Only a function reads them for the admin.
  - The service role keeps table-level update on `tenants`, as it already had for `plan_code`, so
    "one path" holds by convention. A pgTAP seam audit checks the function bodies.
- **One writer for plans.** `private.tenant_plan_apply` is the only writer of `tenants.plan_code`
  for a real restaurant, apart from the demo's own plan switch and the demo reset, which touch the
  demo tenant only. It writes the plan, sends the plan broadcast and writes the `set_tenant_plan`
  audit row with its source. Setting the same plan again is a no-op. `admin_set_tenant_plan` keeps
  its signature and calls it.
- **The anchor day is a parameter.** `billing_anchor_day` (1 to 31) is stored and passed by each
  caller. Setting a date passes the day of that date. "Mark as paid" passes the stored anchor
  unchanged. The next date is one period after the **current** `next_billing_on`, with the day
  clamped to the last day of the target month. So 31 Jan gives 28 Feb (29 in a leap year), 31
  Mar, 30 Apr, and never drifts to the 28th. If the anchor were re-derived from the date, 31 Jan
  would give 28 Feb with anchor 28, and every later date would be the 28th.
- **Mark as paid is guarded against a double press.** The caller passes the date it showed. If the
  stored date differs, the function fails with `stale_billing` (AD012). A second click never moves
  the date twice.
- **The billing state is derived, never stored.** `private.billing_state(today, complimentary,
  next_billing_on)` returns `complimentary`, `not_set`, `overdue`, `due_soon` (today up to 7 days
  ahead) or `ok`, with the number of days, from the tenant's own local date. A stored state would
  go stale at midnight. TypeScript has the same two functions (`nextBillingDate`, `billingState`
  in `lib/domain/billing/`) over ISO date strings. One JSON fixture in `packages/shared` holds the
  cases; Vitest checks both the TypeScript and that the SQL test holds the same rows, so the two
  cannot drift apart.
- **Overdue locks nothing.** It is a badge on the admin list and the detail page (owner decision).
- **Usage is read the same way.** `admin_usage` returns live counts, with revenue per currency
  from `private.stats_orders` (ADR 0017), and `private.tenant_usage_daily` keeps a nightly snapshot
  for the history. The snapshot table has no foreign key to `tenants`, so the history survives a
  deleted restaurant, and `private.tenant_has_rows` ignores it so a snapshot does not make a
  restaurant undeletable.

## Alternatives considered

- **Store the billing state in a column.** Rejected. It needs a job to move `ok` to `due_soon` and
  `overdue`, and it is wrong between the job's runs.
- **Re-derive the anchor day from the date.** Rejected. Month-end dates drift (see above).
- **Update the columns directly from the admin function and again from the webhook.** Rejected.
  Two writers would validate and audit differently. One function with a `source` argument keeps
  one set of rules and one audit trail.
- **A payments table now.** Out of scope. There are no payments. "Last marked paid" comes from the
  audit log until Stripe exists.
- **`pg_cron` for the snapshot.** Rejected. PostgREST does not expose the `private` schema, so the
  job cannot be an API call. Phase 11's GitHub Actions workflow runs it with `psql`, as it will run
  `private.reset_demo_tenant`. No new service and no new dependency.

## Consequences

- Stripe adds a webhook that calls two existing functions. No schema change.
- The date arithmetic exists twice (SQL and TypeScript). The shared fixture and the Vitest check
  are what keep them equal. A change to one needs a change to the fixture.
- The snapshot is not scheduled until phase 11. Until then the history table says "No history
  yet" and the live figures do not depend on it.
