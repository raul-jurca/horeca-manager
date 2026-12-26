-- Spec 007 (phase 11), part 007a, migration 2 of 3: the functions.
--
--   A. RS012 (booking_not_ended) in private.res_raise; private.res_enqueue refuses an erased booking.
--   B. private.initials.
--   C. closed_at in the five definers that end a booking: reservation_cancel_guest, reservation_decline,
--      reservation_no_show, reservation_cancel and reservation_arrived (latest body: 20270112000100).
--   D. The erasure: private.erase_reservations, private.redact_notifications, private.erase_guest_data (hourly job),
--      public.reservation_erase_guest (owner and manager, "Erase now").
--   E. reservation_lookup and queue_live answer the state 'ended' for an erased row, with no personal field.
--   F. public.rate_limit_take (service role only) and private.prune_expired_data (nightly job).
--
-- The job functions are called by psql as the database owner (spec 007 AC 15/16). None has a grant to a client role.
-- The scan of every job reads now() once, at the start: the transaction time.

-- ============================================================ A. RS012, res_enqueue
-- res_raise (from 20270113000100_tenant_deactivation.sql) plus booking_not_ended.
create or replace function private.res_raise(p_code text, p_detail text default null) returns void
language plpgsql set search_path = '' as $$
begin
  raise exception '%', p_code
    using errcode = case p_code
        when 'forbidden' then '42501'
        when 'invalid_input' then '22023'
        when 'not_found' then 'RS001'
        when 'booking_closed' then 'RS002'
        when 'slot_unavailable' then 'RS003'
        when 'slot_taken' then 'RS004'
        when 'table_unavailable' then 'RS005'
        when 'table_occupied' then 'RS006'
        when 'invalid_transition' then 'RS007'
        when 'limit_reached' then 'RS008'
        when 'too_early' then 'RS009'
        when 'already_started' then 'RS010'
        when 'tenant_deactivated' then 'RS011'
        when 'booking_not_ended' then 'RS012'
        else 'RS099' end,
      hint = case p_code
        when 'slot_taken' then 'That time was just taken'
        when 'booking_closed' then 'Online booking is closed, please call'
        when 'forbidden' then 'Not allowed for your role'
        when 'not_found' then 'Not found'
        when 'tenant_deactivated' then 'This restaurant is temporarily closed'
        when 'booking_not_ended' then 'Cancel the booking first'
        else replace(p_code, '_', ' ') end,
      detail = coalesce(p_detail, '');
end $$;

-- res_enqueue (from 20270103000100_reservations_functions.sql): an erased booking has no address to write to. The
-- caller's whole change rolls back with invalid_transition (detail: erased), so a late confirm or cancel of a booking
-- that was erased cannot queue a message.
create or replace function private.res_enqueue(p_res public.reservations, p_template text, p_params jsonb default '{}')
returns uuid language plpgsql set search_path = '' as $$
declare v_id uuid;
begin
  if p_res.erased_at is not null then perform private.res_raise('invalid_transition', 'erased'); end if;
  insert into public.notifications (tenant_id, reservation_id, channel, recipient, template, params)
  values (p_res.tenant_id, p_res.id, p_res.notify_channel,
          case p_res.notify_channel when 'email' then p_res.email else p_res.phone end,
          p_template, coalesce(p_params, '{}'::jsonb))
  returning id into v_id;
  return v_id;
end $$;

-- ============================================================ B. initials
-- The first character of each of the first two words, upper-cased, each followed by a full stop, separated by a space.
-- A character is a character of text (substr), never a byte. "Ana Maria Pop" -> "A. M.", "Élodie" -> "É.".
create function private.initials(p_name text) returns text
language sql immutable set search_path = '' as $$
  select coalesce(
    (select string_agg(upper(substr(w.word, 1, 1)) || '.', ' ' order by w.n)
     from regexp_split_to_table(regexp_replace(coalesce(p_name, ''), '^\s+|\s+$', '', 'g'), '\s+') with ordinality as w(word, n)
     where w.n <= 2 and w.word <> ''),
    '?');
$$;
revoke all on function private.initials(text) from public, anon, authenticated, service_role;

-- ============================================================ C. closed_at in the five definers
create or replace function public.reservation_cancel_guest(p_slug text, p_token text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
  v_hash bytea;
  v_res public.reservations;
begin
  if p_slug is null or p_token is null or p_token !~ '^[0-9a-f]{32}$' then perform private.res_raise('not_found'); end if;
  v_hash := extensions.digest(p_token, 'sha256');
  select t.id into v_id from public.tenants t where t.slug = p_slug;
  if not found then perform private.res_raise('not_found'); end if;

  perform private.res_lock(v_id);
  select * into v_res from public.reservations r
  where r.tenant_id = v_id and r.manage_token_hash = v_hash for update;
  if not found then perform private.res_raise('not_found'); end if;

  if v_res.status = 'cancelled' then return 'cancelled'; end if;
  if v_res.status not in ('requested', 'booked') then perform private.res_raise('invalid_transition', v_res.status); end if;
  if v_res.starts_at <= now() then perform private.res_raise('already_started'); end if;

  update public.reservations r set status = 'cancelled', closed_at = now() where r.id = v_res.id returning * into v_res;
  perform private.res_event(v_res, 'guest', 'cancelled', '{}');
  perform private.res_notify(v_res, 'cancelled');
  return 'cancelled';
end $$;

create or replace function public.reservation_decline(p_tenant_id uuid, p_id uuid, p_reason text)
returns public.reservation_write_result
language plpgsql security definer set search_path = '' as $$
declare
  v_res public.reservations;
  v_reason text := btrim(coalesce(p_reason, ''));
  v_nid uuid;
begin
  perform private.res_staff(p_tenant_id);
  if length(v_reason) not between 1 and 200 then perform private.res_raise('invalid_input', 'reason'); end if;
  perform private.res_lock(p_tenant_id);
  v_res := private.res_load(p_tenant_id, p_id);
  if v_res.status <> 'requested' then perform private.res_raise('invalid_transition', v_res.status); end if;

  update public.reservations r set status = 'declined', closed_at = now() where r.id = v_res.id returning * into v_res;
  perform private.res_event(v_res, (select auth.uid())::text, 'declined', jsonb_build_object('reason', v_reason));
  v_nid := private.res_enqueue(v_res, 'reservation_declined', jsonb_build_object('reason', v_reason));
  perform private.res_notify(v_res, 'declined');
  return private.res_result(v_res, array[v_nid]);
end $$;

create or replace function public.reservation_no_show(p_tenant_id uuid, p_id uuid)
returns public.reservation_write_result
language plpgsql security definer set search_path = '' as $$
declare v_res public.reservations;
begin
  perform private.res_staff(p_tenant_id);
  perform private.res_lock(p_tenant_id);
  v_res := private.res_load(p_tenant_id, p_id);
  if v_res.status = 'no_show' then return private.res_result(v_res); end if;
  if v_res.status <> 'booked' then perform private.res_raise('invalid_transition', v_res.status); end if;
  if now() < v_res.starts_at + interval '15 minutes' then perform private.res_raise('too_early'); end if;

  update public.reservations r set status = 'no_show', closed_at = now() where r.id = v_res.id returning * into v_res;
  perform private.res_event(v_res, (select auth.uid())::text, 'no_show', '{}');
  perform private.res_notify(v_res, 'no_show');
  return private.res_result(v_res);
end $$;

create or replace function public.reservation_cancel(p_tenant_id uuid, p_id uuid, p_reason text)
returns public.reservation_write_result
language plpgsql security definer set search_path = '' as $$
declare
  v_res public.reservations;
  v_reason text := btrim(coalesce(p_reason, ''));
  v_nid uuid;
begin
  perform private.res_staff(p_tenant_id);
  if length(v_reason) not between 1 and 200 then perform private.res_raise('invalid_input', 'reason'); end if;
  perform private.res_lock(p_tenant_id);
  v_res := private.res_load(p_tenant_id, p_id);
  if v_res.status = 'cancelled' then return private.res_result(v_res); end if;
  if v_res.status not in ('requested', 'booked') then perform private.res_raise('invalid_transition', v_res.status); end if;

  update public.reservations r set status = 'cancelled', closed_at = now() where r.id = v_res.id returning * into v_res;
  perform private.res_event(v_res, (select auth.uid())::text, 'cancelled', jsonb_build_object('reason', v_reason));
  v_nid := private.res_enqueue(v_res, 'reservation_cancelled', jsonb_build_object('reason', v_reason));
  perform private.res_notify(v_res, 'cancelled');
  return private.res_result(v_res, array[v_nid]);
end $$;

create or replace function public.reservation_arrived(p_tenant_id uuid, p_id uuid)
returns public.reservation_write_result
language plpgsql security definer set search_path = '' as $$
declare
  v_res public.reservations;
  v_label text;
  v_archived timestamptz;
  v_order public.orders;
begin
  perform private.res_staff(p_tenant_id);
  perform private.res_lock(p_tenant_id);
  v_res := private.res_load(p_tenant_id, p_id);
  if v_res.status = 'seated' then return private.res_result(v_res); end if;
  if v_res.status <> 'booked' then perform private.res_raise('invalid_transition', v_res.status); end if;

  select d.label, d.archived_at into v_label, v_archived from public.dining_tables d where d.id = v_res.table_id and d.tenant_id = p_tenant_id;
  -- an archived table seats nobody (spec 004 amendment 1); manage_delete_table refuses one that a booking still holds
  if v_archived is not null then perform private.res_raise('table_unavailable', 'archived'); end if;
  if exists (select 1 from public.orders o where o.tenant_id = p_tenant_id and o.table_id = v_res.table_id and o.status = 'open') then
    perform private.res_raise('table_occupied', v_label);
  end if;

  update public.reservations r set status = 'seated', closed_at = now() where r.id = v_res.id returning * into v_res;
  if private.has_role(p_tenant_id, array['owner','manager','waiter']::public.tenant_role[]) then
    v_order := public.pos_open_order(p_tenant_id, v_res.table_id, v_res.party);
    -- an order that is not new (opened by someone between the check and here) is the previous guests': refuse,
    -- which rolls the seating back
    if v_order.opened_at <> now() then perform private.res_raise('table_occupied', v_label); end if;
  end if;
  -- Spec 006 amendment 1 (U25): details.order_id links the event to its order (the activity log's order timeline joins on it)
  perform private.res_event(v_res, (select auth.uid())::text, 'arrived',
    case when v_order.id is null then jsonb_build_object('order_opened', false)
         else jsonb_build_object('order_opened', true, 'order_id', v_order.id) end);
  perform private.res_notify(v_res, 'arrived');
  return private.res_result(v_res);
end $$;

-- ============================================================ D. the erasure
-- Overwrite the personal fields of the given bookings in place (AC 1): phone, email and note become null, the name
-- becomes the initials. The free-text reason of their events goes too (the staff's reason often names the guest).
-- The caller holds the rows locked. Returns the number of bookings erased now.
create function private.erase_reservations(p_ids uuid[], p_now timestamptz) returns int
language plpgsql set search_path = '' as $$
declare v_n int;
begin
  update public.reservations r
  set name = private.initials(r.name), phone = null, email = null, note = null, erased_at = p_now
  where r.id = any (p_ids) and r.erased_at is null;
  get diagnostics v_n = row_count;
  update public.reservation_events e
  set details = (e.details - 'reason') || jsonb_build_object('reason_erased', true)
  where e.reservation_id = any (p_ids) and e.details ? 'reason';
  return v_n;
end $$;
revoke all on function private.erase_reservations(uuid[], timestamptz) from public, anon, authenticated, service_role;

-- Redact outbox rows (AC 4): recipient and params cleared, redacted_at set. The rows are taken for update skip locked:
-- a row that `deliver` or a definer holds is left for the next run. A row in 'sending' is always left. A queued row is
-- first set to 'failed' (last_error 'erased') so `deliver` never sends to an empty address.
--   p_reservation_id null (the job): every row of an erased booking or queue entry, and every row in a final state
--     (sent, failed, held) created at or before p_cutoff, even when its booking has not ended.
--   p_reservation_id set (erase now): that booking's rows only.
create function private.redact_notifications(p_now timestamptz, p_cutoff timestamptz, p_reservation_id uuid default null)
returns int language plpgsql set search_path = '' as $$
declare v_n int;
begin
  with n as (
    select x.id from public.notifications x
    where x.redacted_at is null and x.status <> 'sending'
      and case
        when p_reservation_id is not null then x.reservation_id = p_reservation_id
        else exists (select 1 from public.reservations r
                     where r.tenant_id = x.tenant_id and r.id = x.reservation_id and r.erased_at is not null)
          or exists (select 1 from public.queue_entries q
                     where q.tenant_id = x.tenant_id and q.id = x.queue_entry_id and q.erased_at is not null)
          or (x.status in ('sent', 'failed', 'held') and x.created_at <= p_cutoff)
      end
    for update skip locked)
  update public.notifications t
  set status = case when t.status = 'queued' then 'failed' else t.status end,
      last_error = case when t.status = 'queued' then 'erased' else t.last_error end,
      recipient = null, params = '{}'::jsonb, redacted_at = p_now
  from n where t.id = n.id;
  get diagnostics v_n = row_count;
  return v_n;
end $$;
revoke all on function private.redact_notifications(timestamptz, timestamptz, uuid) from public, anon, authenticated, service_role;

-- The hourly job (AC 2, 15): erases every booking and queue entry whose end is at least 23 hours old, so each row is
-- gone between 23 and 24 hours after its end. Returns the counts, and writes one maintenance_runs row (counts only).
--   booking end:     closed_at when set (whatever its date), else ends_at
--   queue entry end: closed_at when set, else expires_at (a waiting or called entry past its service end)
-- Never from updated_at. Rows held by another transaction are skipped (skip locked) and caught by the next run.
create function private.erase_guest_data() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_started timestamptz := clock_timestamp();
  v_now timestamptz := now();
  v_cutoff timestamptz := now() - interval '23 hours';
  v_res uuid[];
  v_qu uuid[];
  v_nres int := 0;
  v_nqu int := 0;
  v_nnot int;
  v_counts jsonb;
begin
  select coalesce(array_agg(s.id), '{}') into v_res from (
    select r.id from public.reservations r
    where r.erased_at is null
      and ((r.closed_at is not null and r.closed_at <= v_cutoff) or (r.closed_at is null and r.ends_at <= v_cutoff))
    for update skip locked) s;
  v_nres := private.erase_reservations(v_res, v_now);

  select coalesce(array_agg(s.id), '{}') into v_qu from (
    select q.id from public.queue_entries q
    where q.erased_at is null
      and ((q.closed_at is not null and q.closed_at <= v_cutoff) or (q.closed_at is null and q.expires_at <= v_cutoff))
    for update skip locked) s;
  update public.queue_entries q
  set name = private.initials(q.name), phone = null, erased_at = v_now
  where q.id = any (v_qu);
  get diagnostics v_nqu = row_count;
  update public.queue_entry_secrets s set push_subscription = null
  where s.entry_id = any (v_qu) and s.push_subscription is not null;

  v_nnot := private.redact_notifications(v_now, v_cutoff);

  v_counts := jsonb_build_object('reservations', v_nres, 'queue_entries', v_nqu, 'notifications', v_nnot);
  insert into private.maintenance_runs (job, started_at, finished_at, counts)
  values ('erase_guest_data', v_started, clock_timestamp(), v_counts);
  return v_counts;
end $$;
revoke all on function private.erase_guest_data() from public, anon, authenticated, service_role;

-- "Erase now" (AC 6): owner and manager, one booking that has ended or is cancelled, declined or no-show. The same
-- erasure as the job, with the booking row locked first so it cannot race the job. Idempotent. Waiters and hosts, and
-- members of another tenant, get 42501. A booking that has not ended gets RS012.
create function public.reservation_erase_guest(p_tenant_id uuid, p_reservation_id uuid)
returns public.reservation_write_result
language plpgsql security definer set search_path = '' as $$
declare
  v_res public.reservations;
  v_now timestamptz := now();
begin
  perform private.pos_require_role(p_tenant_id, array['owner','manager']::public.tenant_role[], 'reservations');
  perform private.res_lock(p_tenant_id);
  v_res := private.res_load(p_tenant_id, p_reservation_id);
  if v_res.erased_at is not null then
    perform private.redact_notifications(v_now, v_now, p_reservation_id);
    return private.res_result(v_res);
  end if;
  if not (v_res.status in ('cancelled', 'declined', 'no_show') or v_res.ends_at <= v_now) then
    perform private.res_raise('booking_not_ended');
  end if;

  perform private.erase_reservations(array[v_res.id], v_now);
  perform private.redact_notifications(v_now, v_now, v_res.id);
  select * into v_res from public.reservations r where r.id = v_res.id;
  perform private.res_event(v_res, (select auth.uid())::text, 'erased', '{}');
  perform private.res_notify(v_res, 'erased');
  return private.res_result(v_res);
end $$;
revoke all on function public.reservation_erase_guest(uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function public.reservation_erase_guest(uuid, uuid) to authenticated;

-- ============================================================ E. guest lookups: the state 'ended'
-- Same return types as before. An erased row answers status 'ended', and no name (first_name null).
create or replace function public.reservation_lookup(p_slug text, p_token text)
returns table (starts_at timestamptz, ends_at timestamptz, party int, first_name text, status text,
               restaurant_name text, restaurant_phone text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if p_slug is null or p_token is null or p_token !~ '^[0-9a-f]{32}$' then perform private.res_raise('not_found'); end if;
  return query
  select r.starts_at, r.ends_at, r.party,
         case when r.erased_at is null then split_part(r.name, ' ', 1) end,
         case when r.erased_at is null then r.status else 'ended' end,
         t.name, t.phone
  from public.reservations r
  join public.tenants t on t.id = r.tenant_id
  where t.slug = p_slug and r.manage_token_hash = extensions.digest(p_token, 'sha256');
  if not found then perform private.res_raise('not_found'); end if;
end $$;

create or replace function public.queue_live(p_slug text, p_token text)
 RETURNS TABLE(status text, queue_position integer, groups_ahead integer, party integer, name text, joined_at timestamp with time zone, table_label text, restaurant_name text, restaurant_phone text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $$
#variable_conflict use_column
declare
  v_e public.queue_entries;
  v_rank int;
begin
  if p_slug is null or p_token is null or p_token !~ '^[0-9a-f]{32}$' then perform private.qu_raise('not_found'); end if;
  select e.* into v_e
  from public.queue_entries e
  join public.tenants t on t.id = e.tenant_id
  join public.queue_entry_secrets s on s.tenant_id = e.tenant_id and s.entry_id = e.id
  where t.slug = p_slug and s.access_token_hash = extensions.digest(p_token, 'sha256');
  if not found then perform private.qu_raise('not_found'); end if;
  if v_e.erased_at is not null then
    return query
    select 'ended'::text, null::int, null::int, v_e.party, null::text, v_e.joined_at, null::text,
      (select t.name from public.tenants t where t.id = v_e.tenant_id),
      (select t.phone from public.tenants t where t.id = v_e.tenant_id);
    return;
  end if;
  v_rank := private.qu_rank(v_e);
  return query
  select private.qu_status(v_e), v_rank, v_rank - 1, v_e.party, v_e.name, v_e.joined_at,
    case when private.qu_status(v_e) in ('called', 'seated') then
      (select d.label from public.dining_tables d where d.tenant_id = v_e.tenant_id and d.id = v_e.table_id) end,
    (select t.name from public.tenants t where t.id = v_e.tenant_id),
    (select t.phone from public.tenants t where t.id = v_e.tenant_id);
end $$;

-- ============================================================ F. rate limits and the nightly prune
-- One attempt against a fixed window. Returns whether it is allowed (hits so far <= the limit; refused attempts count
-- too) and, when it is not, the seconds until the window ends. Service role only: if anon could call it, a client could
-- fill a victim's bucket.
create function public.rate_limit_take(p_bucket text, p_key_hash bytea, p_limit int, p_window_seconds int)
returns table (allowed boolean, retry_after_seconds int)
language plpgsql security definer set search_path = '' as $$
declare
  v_start timestamptz;
  v_hits int;
  v_end timestamptz;
begin
  if p_bucket is null or length(p_bucket) not between 1 and 64 then perform private.res_raise('invalid_input', 'bucket'); end if;
  if p_key_hash is null or octet_length(p_key_hash) <> 32 then perform private.res_raise('invalid_input', 'key_hash'); end if;
  if p_limit is null or p_limit not between 1 and 100000 then perform private.res_raise('invalid_input', 'limit'); end if;
  if p_window_seconds is null or p_window_seconds not between 1 and 86400 then perform private.res_raise('invalid_input', 'window'); end if;

  v_start := to_timestamp(floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds);
  insert into private.rate_limits as rl (bucket, key_hash, window_start, window_end, hits)
  values (p_bucket, p_key_hash, v_start, v_start + make_interval(secs => p_window_seconds), 1)
  on conflict (bucket, key_hash, window_start) do update set hits = rl.hits + 1
  returning rl.hits, rl.window_end into v_hits, v_end;

  allowed := v_hits <= p_limit;
  retry_after_seconds := case when allowed then 0 else greatest(1, ceil(extract(epoch from v_end - now()))::int) end;
  return next;
end $$;
revoke all on function public.rate_limit_take(text, bytea, int, int) from public, anon, authenticated, service_role;
grant execute on function public.rate_limit_take(text, bytea, int, int) to service_role;

-- The nightly prune (AC 15). Returns the counts and writes one maintenance_runs row.
--   rate limits 24 hours past their window; /manage sessions revoked or idle more than 24 hours; demo plan-change
--   throttle rows older than a day; password checks older than 30 days.
create function private.prune_expired_data() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_started timestamptz := clock_timestamp();
  v_now timestamptz := now();
  v_rl int;
  v_ms int;
  v_dp int;
  v_pc int;
  v_counts jsonb;
begin
  delete from private.rate_limits where window_end < v_now - interval '24 hours';
  get diagnostics v_rl = row_count;
  delete from private.manage_sessions
  where last_seen_at < v_now - interval '24 hours' or revoked_at < v_now - interval '24 hours';
  get diagnostics v_ms = row_count;
  delete from private.demo_plan_changes where changed_at < v_now - interval '1 day';
  get diagnostics v_dp = row_count;
  delete from private.password_checks where at < v_now - interval '30 days';
  get diagnostics v_pc = row_count;

  v_counts := jsonb_build_object('rate_limits', v_rl, 'manage_sessions', v_ms, 'demo_plan_changes', v_dp,
                                 'password_checks', v_pc);
  insert into private.maintenance_runs (job, started_at, finished_at, counts)
  values ('prune_expired_data', v_started, clock_timestamp(), v_counts);
  return v_counts;
end $$;
revoke all on function private.prune_expired_data() from public, anon, authenticated, service_role;
