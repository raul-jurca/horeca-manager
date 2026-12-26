-- Spec 008 (guest requests, part 008a), migration 6: two expiry fixes of the review (new migration; the others are applied).
--
--   1. private.gr_member_left reopened rows by status alone, so a request already past its expiry but not yet persisted
--      got a fresh clock. It now touches only rows whose effective state (private.guest_request_state with the open
--      clock coalesce(reopened_at, created_at)) is still open or taken; a stale row is left for the next persist.
--   2. requests_assign and gr_member_left restart the open clock only when the request was `taken` (it returns to open).
--      Re-assigning an open request keeps its clock, so a hand-off back and forth cannot keep it alive past AC 20's 30 min.

create or replace function private.gr_member_left() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_leaves boolean;
begin
  if tg_op = 'DELETE' then
    v_leaves := true;
  else
    v_leaves := not new.active or new.role not in ('owner', 'manager', 'waiter');
  end if;
  if v_leaves then
    update public.guest_requests r
    set status = 'open', taken_by = null, taken_at = null, assigned_to = null, reopened_at = case when r.status = 'taken' then now() else r.reopened_at end, version = r.version + 1
    where r.tenant_id = old.tenant_id and r.status in ('open', 'taken')
      and private.guest_request_state(r.status, coalesce(r.reopened_at, r.created_at), r.taken_at, now()) in ('open', 'taken')
      and (r.taken_by = old.user_id or r.assigned_to = old.user_id);
  end if;
  return null;
end $$;

create or replace function public.requests_assign(p_tenant_id uuid, p_request_id uuid, p_assignee uuid, p_expected_version int)
returns public.guest_request_view
language plpgsql security definer set search_path = '' as $$
declare v public.guest_requests;
begin
  perform private.pos_require_role(p_tenant_id, array['owner', 'manager', 'waiter']::public.tenant_role[], 'guest_requests');
  if p_assignee is null then perform private.gr_raise('invalid_input', 'assignee'); end if;
  select * into v from public.guest_requests r where r.id = p_request_id and r.tenant_id = p_tenant_id for update;
  if not found then perform private.pos_raise('not_found'); end if;
  if p_expected_version is distinct from v.version then perform private.pos_raise('stale_version'); end if;
  if private.guest_request_state(v.status, coalesce(v.reopened_at, v.created_at), v.taken_at, now()) not in ('open', 'taken') then
    perform private.pos_raise('invalid_transition', private.guest_request_state(v.status, coalesce(v.reopened_at, v.created_at), v.taken_at, now()));
  end if;
  if not exists (select 1 from private.gr_colleagues(p_tenant_id) c where c.user_id = p_assignee) then
    perform private.gr_raise('invalid_assignee');
  end if;
  update public.guest_requests r
  set status = 'open', taken_by = null, taken_at = null, assigned_to = p_assignee, reopened_at = case when r.status = 'taken' then now() else r.reopened_at end, version = r.version + 1
  where r.id = v.id returning * into v;
  return private.gr_view(v);
end $$;
