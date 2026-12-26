-- Spec 007 (007a), owner follow-up: erasure also replaces queue_events.details.reason (the queue_remove free text)
-- with {"reason_erased": true}, as it does for reservation_events. Queue messages need nothing more: their params are
-- cleared with the rest of the row by private.redact_notifications. Grants are kept by create or replace.
create or replace function private.erase_guest_data() returns jsonb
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
  -- the staff's free-text removal reason (queue_remove) often names the guest: same as the booking events
  update public.queue_events e
  set details = (e.details - 'reason') || jsonb_build_object('reason_erased', true)
  where e.entry_id = any (v_qu) and e.details ? 'reason';

  v_nnot := private.redact_notifications(v_now, v_cutoff);

  v_counts := jsonb_build_object('reservations', v_nres, 'queue_entries', v_nqu, 'notifications', v_nnot);
  insert into private.maintenance_runs (job, started_at, finished_at, counts)
  values ('erase_guest_data', v_started, clock_timestamp(), v_counts);
  return v_counts;
end $$;
