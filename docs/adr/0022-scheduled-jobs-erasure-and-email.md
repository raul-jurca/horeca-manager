# 0022. Scheduled jobs, guest-data erasure and production email

- Status: Accepted
- Date: 2026-12-26

## Context

Spec 007 (phase 11) asks for three things that meet in one place. The owner wants a guest's
name, phone and email erased within 24 hours after the visit, and the legal pages to say so.
Several jobs are built but nobody calls them: the usage snapshot, the activity pruning and the
demo reset. And booking messages need a real email provider (spec 004, Q-D). The database side
is [007a](../specs/007-pwa-demo-launch.md) (`erase_guest_data`, `prune_expired_data`,
`reservation_erase_guest`, `maintenance_runs`). This records how the app and the schedule use
it.

## Decision

- **Erasure overwrites in place, and an hourly job runs it.** A row is erased 23 to 24 hours
  after its end, so every guest-facing text makes one promise, "within 24 hours after your
  visit". The row stays, anonymous (initials, time, party size), for statistics and the activity
  feed. A nightly job would keep data up to 48 hours. "Erase guest details" (owner and manager)
  is the same erasure on request, through `reservation_erase_guest`. The app never erases
  anything itself: it calls that function, or the job runs it.
- **The jobs run as the database owner, from GitHub Actions, with `psql`.**
  - `.github/workflows/maintenance.yml` has two schedules, hourly (minute 7) and nightly
    (01:17 UTC), each with its own concurrency group (`maintenance-hourly`,
    `maintenance-nightly`, `cancel-in-progress: false`). One shared group keeps only one
    pending run, so a third run would silently replace the pending one.
  - Each job is one `psql "$SUPABASE_DB_URL"` call in `scripts/maintenance.sh`. The same script
    runs in the `db` job of `ci.yml` against the local stack and checks that the two jobs that
    log their runs wrote a `maintenance_runs` row, so the workflow's commands are tested, not
    copied. A failing job does not stop the next one; the script exits 1 at the end.
  - No public wrapper function and no HTTP endpoint exist, so nothing new is reachable through
    the API, and no service-role key is used.
  - `SUPABASE_DB_URL` must be the Supavisor session-mode pooler URL (user
    `postgres.<project-ref>`, port 5432). The direct host is IPv6-only and GitHub-hosted
    runners have no IPv6. The transaction pooler (port 6543) is not for a script that may
    run several statements.
  - Without the secret, a run prints "SUPABASE_DB_URL is not set: skipped" and succeeds, so
    the schedule stays green until phase 15 sets it.
  - Logs show job names and counts only. A failed call prints SQL `ERROR:` lines, never a
    connection error, which would name the host.
- **Email goes through `fetch`, behind a provider-neutral adapter.**
  - `readEmailProvider` picks the provider from the environment: `RESEND_API_KEY` and
    `EMAIL_FROM` for Resend, else `MAILPIT_URL` for the local mail catcher, else none. Another
    provider with an HTTP send API is one more function in `email-transport.ts`.
  - With no provider the row is logged and `held`, as before, and the staff screen says "Call
    the guest". The demo is held by `deliver` before any adapter is chosen, so the demo
    guarantee does not rest on configuration.
  - `MAILPIT_URL` is accepted only for an http(s) URL on localhost. A stray variable can never
    send guest data to another server.
  - `last_error` holds a code (`email_unauthorized`, `email_rejected`, `email_rate_limited`,
    `email_unavailable`, `delivery_error`), never the provider's response text, which can echo
    the address. The adapter never reads the response body and never logs the address or the
    message.
  - There is no retry. A failed row stays visible to staff. A retry a day later is worse than a
    call.
  - Only `queued` rows are claimed, so rows held before a provider existed are never sent later:
    a confirmation for a past or changed booking would mislead.
  - Every booking message ends with the privacy line and a link to `/privacy`.
- **The legal pages are static and take their identity from the environment.** `/privacy` and
  `/terms` are on the platform host, built without request data, with their text in
  `lib/copy/legal.ts` for translation. `LEGAL_OPERATOR_NAME`, `LEGAL_CONTACT_EMAIL` and
  `LEGAL_PROCESSORS` fill in who runs the platform and who processes the data; without them the
  pages say "the platform operator" and name providers by role. A restaurant's pages link to
  them by absolute URL (`NEXT_PUBLIC_SITE_URL`), because a tenant's subdomain does not serve
  those paths. There is no cookie banner: only strictly necessary cookies are set.

## Alternatives considered

- **Vercel Cron or a Route Handler for the jobs.** Rejected: it needs a secret-protected HTTP
  endpoint, and the service-role key or a public wrapper to call the private functions. `psql`
  as the owner adds neither.
- **`pg_cron` inside Supabase.** Rejected for now: it keeps the schedule out of the repository
  and out of review, and the free project has no log view for it. It remains an option.
- **One workflow job with all schedules.** Rejected: a nightly failure would block the hourly
  erasure, and one concurrency group loses runs.
- **A nightly erasure.** Rejected by the owner: up to 48 hours of retention.
- **A resend SDK package.** Rejected: one POST with a header is the whole integration.
- **Retrying failed email from the nightly job.** Rejected, as above.

## Consequences

- Erasure is late when GitHub starts a scheduled run late or skips one. The next run catches
  everything due, so the 24-hour promise holds on a normal day and degrades by the delay on a bad
  one. The README says so.
- GitHub disables a public repository's schedules after 60 days without repository activity, so a
  quiet repository needs an occasional commit, or the schedule has to be enabled again by hand. The
  README says so too.
- The same erasure rules apply to the demo between resets and to deactivated restaurants.
- Resend's EU region is a property of the sending domain, set when the domain is added to the
  Resend account. The API host is the same for every region, so the adapter has no region
  setting, and phase 15 must create the domain in the EU region.
- The privacy text names providers from settings. Until phase 15 sets them, it describes them by
  role, and a legal review stays an item in #117 before the first real restaurant.
