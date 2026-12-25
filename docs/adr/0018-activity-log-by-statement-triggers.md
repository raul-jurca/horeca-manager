# 0018. Activity log by statement triggers

- Status: Accepted
- Date: 2026-12-25

## Context

Owners and managers need to see who voided a line, who took a payment and with what tip, and
who moved or archived a table (spec 006, amendment 1). The log must not miss a change. That
includes changes made by definer functions added later, by the service role and by the table
editor. A log that a write path can skip is not a trustworthy record.

The writes go through database functions (ADR 0006, ADR 0015, ADR 0016), so the log has one
natural place to sit: the database, next to the rows it records.

## Decision

- **Statement triggers in the database.** One `AFTER ... FOR EACH STATEMENT` trigger per source
  table and event, with `REFERENCING` transition tables. The source tables are orders, order
  lines, payments, payment lines, dining tables, areas and map elements: 17 triggers. A
  statement that changes many rows writes one row per order and station, not one per line.
- **Fail closed.** The trigger functions only insert. If an insert fails, the source write rolls
  back. A missing row would make the log untrustworthy, so a bug in a trigger shows as a failed
  write, and the tests catch it.
- **Nothing to log, nothing written.** A trigger returns at once on an empty transition table. An
  update that changes only `version`, `bumped_at`, `ready_at` or `served_at` writes nothing.
- **Append-only, read only through definers.** `tenant_activity` has every grant revoked from
  `public`, `anon`, `authenticated` and `service_role`, and RLS is on with no policy. The trigger
  functions are security definers with `search_path ''`, not executable by clients. The reads are
  two definers, `manage_activity_feed` and `manage_order_timeline`, which the server calls after
  the `/manage` re-auth check (ADR 0016). The database owner can still write. This is a known
  limit, not a claim of tamper-proof storage.
- **The mute applies only to trusted roles.** Seeding and the demo reset set `app.seeding` or
  `app.demo_reset`, and the triggers then write nothing. Inside a security definer function,
  `current_user` is the function owner, not the caller. So the mute also reads the `role` setting
  (`current_setting('role')`) and ignores the flags unless neither that nor `current_user` is
  `anon` or `authenticated`. A client that sets the flag is still logged.
- **Payment lines patch the payment row.** The `payment_recorded` row is written when the payment
  is inserted. The payment-lines trigger runs in the same transaction and adds the count of paid
  items to that row, so the payment and its items are one entry.
- **The truncate gap.** Statement triggers do not fire on `TRUNCATE`. So `TRUNCATE` is revoked
  from the client roles on the seven source tables.
- **Allowlist for the booking and queue details.** The reservation and queue events are read into
  the same feed. Their `details` are rebuilt with `jsonb_build_object` from an allowlist of keys,
  never by removing keys from the original. No name, phone, email, note or push subscription can
  reach the screen.
- **Keyset paging across three sources.** The feed is the union of the activity log, the
  reservation events and the queue events. It pages on `(occurred_at desc, source, id::text
  desc)`, 50 rows a page. The cursor is opaque to the client and is checked by a Zod schema before
  it reaches the database. Every source is limited to the last 12 months, and the new indexes on
  the event tables serve that bound.
- **Snapshots instead of joins.** Each activity row stores the actor's role and name, and the
  table's label, at the time it was written. A later rename or a removed member does not change
  the history. The reservation and queue rows keep no snapshot, so their names come from the
  current membership, with the same display rules.
- **Retention.** Rows older than 12 months are deleted by `private.prune_tenant_activity()`, which
  the nightly job of spec 007 (phase 11) will call. The feed never shows older rows, so the screen
  is correct before the job is scheduled.

## Measured overhead

Local Supabase stack, Postgres 17, 400 runs each way, with the triggers on and off in one session
(the triggers off means `disable trigger` on all 17). The median and p95 are in milliseconds:

| What | Overhead (median / p95) |
| --- | --- |
| `pos_send_order`, 20 draft lines, 2 stations | +0.79 / +0.90 ms |
| 20 × `pos_add_line`, one statement each | +4.08 / +4.63 ms (about 0.2 ms a call) |

Both are under the ~5 ms median limit that the plan set, so the batching was not revisited.
These numbers come from the local stack. A hosted project will differ.

## Alternatives considered

- **Logical decoding or CDC.** Reading the write-ahead log with a replication slot would capture
  every change without touching the write path. Rejected. It needs a replication consumer that
  runs outside the database and the app, and this project runs no such service. It also records
  row images, not the actions (`line_voided`, `payment_voided`). Turning those into readable
  entries would need a second pipeline.
- **Application-level logging in the server actions.** Each action would write its own log row.
  Rejected. The rule "no write path may skip it" would then depend on every future action
  remembering to log, and on the service role and the table editor doing the same. The first
  missed path would be a silent gap.
- **Per-row triggers.** One trigger per row is simpler to read. Rejected. A send of 20 lines would
  write 20 log rows and fire 20 trigger calls, and a bulk update would be slower. The per-statement
  trigger writes one row per order and station, and it is the same code path.

## Consequences

- Every write to the seven source tables is logged, including writes made later by definers,
  the service role and the table editor. A new source table needs its own triggers and a test.
- A bug in a trigger stops the POS write. Fail closed makes that visible at once. CI's end-to-end
  run on the POS is the check before merge.
- No client can read the log directly. Every read goes through the `/manage` checks, so a
  direct select cannot skip the re-auth.
- The database owner can still write the log. The README states this limit.
- Tests that count log rows must allow for the rows a fixture writes. Demo and `run-` tenants
  start with some rows.
- Retention is a job that does not exist until phase 11. Until then the table keeps every row,
  and only the screen hides the old ones.
