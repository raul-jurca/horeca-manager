-- Spec 007 (007a), security review: a message left in 'sending' (deliver killed between its claim and its result)
-- never leaves that state, so its address would stay forever. In the job (not in "Erase now"), a 'sending' row whose
-- created_at is at or before the cutoff (23 hours: no send takes that long) is abandoned: it is set to 'failed'
-- with last_error 'erased' (a move the guard allows), then redacted. A fresher 'sending' row is still left for the next run.
create or replace function private.redact_notifications(p_now timestamptz, p_cutoff timestamptz, p_reservation_id uuid default null)
returns int language plpgsql set search_path = '' as $$
declare v_n int;
begin
  with n as (
    select x.id from public.notifications x
    where x.redacted_at is null
      and (x.status <> 'sending' or (p_reservation_id is null and x.created_at <= p_cutoff))
      and case
        when p_reservation_id is not null then x.reservation_id = p_reservation_id
        else exists (select 1 from public.reservations r
                     where r.tenant_id = x.tenant_id and r.id = x.reservation_id and r.erased_at is not null)
          or exists (select 1 from public.queue_entries q
                     where q.tenant_id = x.tenant_id and q.id = x.queue_entry_id and q.erased_at is not null)
          or (x.status in ('sent', 'failed', 'held', 'sending') and x.created_at <= p_cutoff)
      end
    for update skip locked)
  update public.notifications t
  set status = case when t.status in ('queued', 'sending') then 'failed' else t.status end,
      last_error = case when t.status in ('queued', 'sending') then 'erased' else t.last_error end,
      recipient = null, params = '{}'::jsonb, redacted_at = p_now
  from n where t.id = n.id;
  get diagnostics v_n = row_count;
  return v_n;
end $$;
