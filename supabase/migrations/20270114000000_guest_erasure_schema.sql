-- Spec 007 (phase 11), part 007a, migration 1 of 3: the schema.
--
--   A. reservations: closed_at (the end of a booking that a definer moved to a final state, backfilled from its events)
--      and erased_at; phone may be null once erased; the email-channel rule accepts an erased row; partial indexes for the
--      hourly scan.
--   B. queue_entries: erased_at and its partial indexes.
--   C. notifications: redacted_at; recipient may be null once redacted.
--   D. reservation_events gains the action 'erased'.
--   E. Guard triggers: an erased or redacted row stays erased (AC 7).
--   F. private.rate_limits (the fixed-window counters) and private.maintenance_runs (one row per job run). No client grants.
--   G. orders.client_key (nullable, unique per tenant where set), for the offline replay of pos_open_order.
--
-- The functions are in the next two migrations.

-- ============================================================ A. reservations
alter table public.reservations
  add column closed_at timestamptz,
  add column erased_at timestamptz;

-- The backfill must not move updated_at (the trigger would): the erasure never reads it, but staff and exports do.
alter table public.reservations disable trigger set_updated_at;
-- From the last final event; a row without one (a seeded row) keeps its own updated_at as the best known end.
update public.reservations r
set closed_at = coalesce(
  (select max(e.at) from public.reservation_events e
   where e.tenant_id = r.tenant_id and e.reservation_id = r.id
     and e.action in ('cancelled', 'declined', 'no_show', 'arrived')),
  r.updated_at)
where r.status in ('seated', 'cancelled', 'declined', 'no_show');
alter table public.reservations enable trigger set_updated_at;

alter table public.reservations
  add constraint reservations_closed_at_final check (closed_at is null or status in ('seated', 'cancelled', 'declined', 'no_show'));

-- AC 7: the checks that require personal data accept an erased row, and only an erased row.
alter table public.reservations alter column phone drop not null;
alter table public.reservations
  add constraint reservations_phone_present check (phone is not null or erased_at is not null),
  drop constraint reservations_email_channel_has_email,
  add constraint reservations_email_channel_has_email check (notify_channel <> 'email' or email is not null or erased_at is not null),
  -- an erased row holds no contact detail or note (the name is kept as initials)
  add constraint reservations_erased_is_clear check (erased_at is null or (phone is null and email is null and note is null));

-- the hourly scan (AC 2)
create index reservations_closed_to_erase_idx on public.reservations (closed_at) where erased_at is null;
create index reservations_ends_to_erase_idx on public.reservations (ends_at) where erased_at is null;

-- the staff list needs both to tell an erased booking and to offer "Erase guest details" (column grants of the schema migration)
grant select (closed_at, erased_at) on public.reservations to authenticated;
grant select (closed_at, erased_at) on public.reservations to service_role;

-- ============================================================ B. queue_entries
alter table public.queue_entries add column erased_at timestamptz;
alter table public.queue_entries
  add constraint queue_entries_erased_is_clear check (erased_at is null or phone is null);
create index queue_entries_closed_to_erase_idx on public.queue_entries (closed_at) where erased_at is null;
create index queue_entries_expires_to_erase_idx on public.queue_entries (expires_at) where erased_at is null;
-- authenticated has table-level select on queue_entries: erased_at is covered.

-- ============================================================ C. notifications
alter table public.notifications add column redacted_at timestamptz;
alter table public.notifications alter column recipient drop not null;
alter table public.notifications
  drop constraint notifications_recipient_check,
  drop constraint notifications_queue_shape,
  add constraint notifications_recipient_present check (
    redacted_at is not null or (recipient is not null and length(recipient) between 3 and 254)),
  -- redacted means cleared: no address, no params
  add constraint notifications_redacted_is_clear check (redacted_at is null or (recipient is null and params = '{}'::jsonb)),
  add constraint notifications_queue_shape check (
    (queue_entry_id is null and channel <> 'push' and template <> 'queue_called')
    or (queue_entry_id is not null and channel = 'push' and (recipient = 'push' or redacted_at is not null)
        and template = 'queue_called'));
-- the hourly scan of the outbox: rows not yet redacted, by creation time
create index notifications_to_redact_idx on public.notifications (created_at) where redacted_at is null;

-- ============================================================ D. reservation_events: 'erased'
alter table public.reservation_events drop constraint reservation_events_action_check;
alter table public.reservation_events add constraint reservation_events_action_check check (action in (
  'created', 'confirmed', 'declined', 'table_assigned', 'changed', 'arrived', 'no_show', 'cancelled', 'erased'));

-- ============================================================ E. guard triggers (AC 7)
-- Without these, a later staff edit could write personal data back into an erased row.
create function private.reservations_erased_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if old.erased_at is not null and (
       new.erased_at is distinct from old.erased_at
       or new.name is distinct from old.name or new.phone is distinct from old.phone
       or new.email is distinct from old.email or new.note is distinct from old.note) then
    raise exception 'an erased booking cannot change' using errcode = '23514';
  end if;
  return new;
end $$;
revoke all on function private.reservations_erased_guard() from public, anon, authenticated, service_role;
create trigger reservations_erased_guard before update on public.reservations
  for each row execute function private.reservations_erased_guard();

create function private.queue_entries_erased_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if old.erased_at is not null and (
       new.erased_at is distinct from old.erased_at
       or new.name is distinct from old.name or new.phone is distinct from old.phone) then
    raise exception 'an erased queue entry cannot change' using errcode = '23514';
  end if;
  return new;
end $$;
revoke all on function private.queue_entries_erased_guard() from public, anon, authenticated, service_role;
create trigger queue_entries_erased_guard before update on public.queue_entries
  for each row execute function private.queue_entries_erased_guard();

-- notifications_guard (20270103000000) plus the redaction rules. A redacted row never goes back to a sendable state.
create or replace function private.notifications_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if old.redacted_at is not null and (
       new.redacted_at is distinct from old.redacted_at
       or new.recipient is distinct from old.recipient or new.params is distinct from old.params
       or (new.status is distinct from old.status and new.status in ('queued', 'sending'))) then
    raise exception 'a redacted notification cannot change' using errcode = '23514';
  end if;
  if new.status is distinct from old.status and not (
    (old.status = 'queued' and new.status in ('sending', 'held', 'failed'))
    or (old.status = 'sending' and new.status in ('sent', 'failed', 'held'))
    or (old.status in ('failed', 'held') and new.status in ('queued', 'sending'))
  ) then
    raise exception 'illegal notification status change % -> %', old.status, new.status using errcode = '23514';
  end if;
  return new;
end $$;

-- ============================================================ F. private.rate_limits, private.maintenance_runs
-- Only rate_limit_take (service role, migration 2) writes rate_limits; prune_expired_data deletes. key_hash is the
-- HMAC-SHA-256 of the IP or the lower-cased email made by the app; the raw key is never stored. window_end is
-- window_start plus the window length, so the pruning is exact for any window.
create table private.rate_limits (
  bucket text not null check (length(bucket) between 1 and 64),
  key_hash bytea not null check (octet_length(key_hash) = 32),
  window_start timestamptz not null,
  window_end timestamptz not null,
  hits int not null check (hits >= 1),
  primary key (bucket, key_hash, window_start),
  check (window_end > window_start)
);
create index rate_limits_window_end_idx on private.rate_limits (window_end);
revoke all on private.rate_limits from public, anon, authenticated, service_role;
alter table private.rate_limits enable row level security;  -- no policies: definer functions only

create table private.maintenance_runs (
  id bigint generated always as identity primary key,
  job text not null check (length(job) between 1 and 64),
  started_at timestamptz not null,
  finished_at timestamptz not null,
  -- counts only: numbers, never an id, a name or a tenant
  counts jsonb not null default '{}' check (jsonb_typeof(counts) = 'object'),
  check (finished_at >= started_at)
);
create index maintenance_runs_job_idx on private.maintenance_runs (job, started_at desc);
revoke all on private.maintenance_runs from public, anon, authenticated, service_role;
alter table private.maintenance_runs enable row level security;  -- no policies

-- ============================================================ G. orders.client_key
alter table public.orders add column client_key uuid;
create unique index orders_tenant_client_key_idx on public.orders (tenant_id, client_key) where client_key is not null;
