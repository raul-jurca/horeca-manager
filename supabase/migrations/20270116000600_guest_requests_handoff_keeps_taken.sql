-- Spec 008 (guest requests, part 008c), product owner clarification 2026-12-26 (AC 19): a hand-off of a TAKEN request
-- keeps it taken, reassigned to the colleague, with the same 60-minute clock. The guest keeps seeing "A waiter is coming".
--
--   * taken request: status stays 'taken'; taken_by and assigned_to both become the colleague; taken_at and reopened_at
--     are unchanged, so the request still ends at taken_at + 60 minutes (a hand-off cannot extend its life).
--   * open request: as before. It stays open, assigned_to names the colleague, its clock is unchanged.
--   * unchanged guards: version check, GR007 invalid_assignee, the effective-state check, the plan and active checks.
--   * private.gr_member_left is unchanged: a leaver's taken (or assigned) requests still go back to open.
--
-- Create or replace keeps the grants; they are restated so a re-run is safe.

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
  set taken_by = case when r.status = 'taken' then p_assignee else r.taken_by end,
      assigned_to = p_assignee,
      version = r.version + 1
  where r.id = v.id returning * into v;
  return private.gr_view(v);
end $$;

revoke all on function public.requests_assign(uuid, uuid, uuid, int) from public, anon, authenticated, service_role;
grant execute on function public.requests_assign(uuid, uuid, uuid, int) to authenticated;
