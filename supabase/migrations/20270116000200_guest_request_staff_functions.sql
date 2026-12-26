-- Spec 008 (guest requests, part 008a), migration 3 of 4: the staff functions.
--
--   requests_inbox(tenant)                         owner, manager, waiter. Stable. The To resolve screen (AC 18, 22, 23)
--   requests_take(tenant, request)                 claim an open request (AC 19, 28): no version, first writer wins
--   requests_assign(tenant, request, user, ver)    hand an open or taken request to a colleague (AC 19)
--   requests_done(tenant, request, ver)            finish an open or taken request (AC 19)
--   requests_serve_ready(tenant, order)            every `ready` line of an open order becomes `served` (AC 19)
--   manage_table_codes(tenant)                     owner, manager, manage session: the codes (AC 4)
--   manage_replace_table_code(tenant, table)       a new token, the old one stops at once (AC 5)
--
-- Every function checks the role, the plan (`guest_requests`, and `pos` for serve_ready) and the tenant (a deactivated
-- restaurant has no members, private.has_role) through private.pos_require_role or private.manage_require (AC 27, 29).
-- Nothing returns secret_hash: the row type is public.guest_request_view.
--
-- ERRORS: 42501 forbidden, PL001 feature_not_in_plan, MG017 reauth_required (manage_*), 22023 invalid_input,
-- POS10 not_found (request or order of another tenant too), POS01 stale_version (assign, done), POS02 invalid_transition
-- (the request is already done, cancelled or expired), GR004 already_taken (take; detail: the taker's display name),
-- GR007 invalid_assignee, POS09 order_not_open (serve_ready), MG010 not_found (replace code).
--
-- "Taken by someone else" and the hand-off. A hand-off returns a taken request to open and names the colleague in
-- assigned_to (taken_by and taken_at are cleared, the guest sees it as sent, not taken). A take clears assigned_to.

-- ============================================================ the row type and helpers
-- guest_requests without secret_hash and updated_at: what the staff functions return.
create type public.guest_request_view as (
  id uuid, tenant_id uuid, table_id uuid, order_id uuid, kind text, extras text[], payment text, separate boolean,
  status text, taken_by uuid, assigned_to uuid, resolved_by uuid, created_at timestamptz, taken_at timestamptz,
  resolved_at timestamptz, version int);

create function private.gr_view(r public.guest_requests) returns public.guest_request_view
language sql immutable set search_path = '' as $$
  select row(r.id, r.tenant_id, r.table_id, r.order_id, r.kind, r.extras, r.payment, r.separate, r.status, r.taken_by,
             r.assigned_to, r.resolved_by, r.created_at, r.taken_at, r.resolved_at, r.version)::public.guest_request_view;
$$;
revoke all on function private.gr_view(public.guest_requests) from public, anon, authenticated;

-- The members a request can be handed to (AC 19): owner, manager and waiter of the restaurant who are switched on. The
-- one reader of the membership flag in this part; it goes through private.tenant_is_active like every other reader.
create function private.gr_colleagues(p_tenant_id uuid) returns table (user_id uuid, display_name text, role public.tenant_role)
language sql stable security definer set search_path = '' as $$
  select m.user_id, m.display_name, m.role
  from public.tenant_members m
  where m.tenant_id = p_tenant_id and m.active and m.role in ('owner', 'manager', 'waiter')
    and private.tenant_is_active(p_tenant_id);
$$;
revoke all on function private.gr_colleagues(uuid) from public, anon, authenticated;

-- ============================================================ requests_inbox
-- One json document, so the screen is one round trip:
--   now                  the database clock (the client's timers for expiry use expires_at, not its own clock)
--   requests[]           open and taken requests, oldest first: id, table_id, table_label, kind, extras, payment,
--                        separate, status (effective), created_at, taken_at, expires_at, taken_by, taken_by_name,
--                        assigned_to, order_id, order_number, order_total_minor, currency, opened_by (who opened the
--                        table's open order, for "Only my tables"), version
--   ready_orders[]       open orders with a ready line, oldest ready line first: order_id, order_number, table_id,
--                        table_label, ready_since, opened_by, summary {lines [{name, quantity}] (two), more}
--   resolved_today       {requests, orders}: requests done and orders served since midnight in the restaurant's zone
--   recent[]             the last 10 of those, newest first: kind (request | order), id, at, table_label, request_kind,
--                        extras, order_number, resolved_by_name (null: the system, or an order), duration_seconds
--   colleagues[]         who a request can be handed to: user_id, display_name, role
-- Stable: an expired request is computed (private.guest_request_state), never persisted here.
create function public.requests_inbox(p_tenant_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_now timestamptz := now();
  v_tz text;
  v_day timestamptz;
begin
  perform private.pos_require_role(p_tenant_id, array['owner', 'manager', 'waiter']::public.tenant_role[], 'guest_requests');
  select t.timezone into v_tz from public.tenants t where t.id = p_tenant_id;
  v_day := date_trunc('day', v_now at time zone v_tz) at time zone v_tz;

  return (
    with st as (
      select r.*, private.guest_request_state(r.status, r.created_at, r.taken_at, v_now) as state,
             case when r.status in ('done', 'cancelled', 'expired') then r.resolved_at
                  when private.guest_request_state(r.status, r.created_at, r.taken_at, v_now) = 'expired' then r.created_at + interval '30 minutes'
                  when private.guest_request_state(r.status, r.created_at, r.taken_at, v_now) = 'done' then r.taken_at + interval '60 minutes'
             end as ended_at
      from public.guest_requests r
      where r.tenant_id = p_tenant_id
        and (r.status in ('open', 'taken') or r.resolved_at >= v_day)),
    live as (
      select jsonb_build_object(
               'id', s.id, 'table_id', s.table_id, 'table_label', d.label, 'kind', s.kind, 'extras', to_jsonb(s.extras),
               'payment', s.payment, 'separate', s.separate, 'status', s.state, 'created_at', s.created_at,
               'taken_at', s.taken_at,
               'expires_at', case s.state when 'open' then s.created_at + interval '30 minutes'
                                          else s.taken_at + interval '60 minutes' end,
               'taken_by', s.taken_by, 'taken_by_name', tn.display_name, 'assigned_to', s.assigned_to,
               'order_id', s.order_id, 'order_number', bo.number,
               'order_total_minor', case when s.kind = 'bill' and bo.id is not null then private.order_total_minor(bo.id) end,
               'currency', case when s.kind = 'bill' and bo.id is not null then private.activity_currency(s.tenant_id, bo.id) end,
               'opened_by', oo.opened_by, 'version', s.version) as j,
             s.created_at, s.id
      from st s
      join public.dining_tables d on d.tenant_id = s.tenant_id and d.id = s.table_id
      left join public.tenant_members tn on tn.tenant_id = s.tenant_id and tn.user_id = s.taken_by
      left join public.orders bo on bo.tenant_id = s.tenant_id and bo.id = s.order_id
      left join public.orders oo on oo.tenant_id = s.tenant_id and oo.table_id = s.table_id and oo.status = 'open'
      where s.state in ('open', 'taken')),
    ready as (
      select jsonb_build_object(
               'order_id', o.id, 'order_number', o.number, 'table_id', o.table_id, 'table_label', d.label,
               'ready_since', x.ready_since, 'opened_by', o.opened_by,
               'summary', (select jsonb_build_object(
                             'lines', coalesce(jsonb_agg(jsonb_build_object('name', q.name, 'quantity', q.quantity) order by q.rn) filter (where q.rn <= 2), '[]'::jsonb),
                             'more', greatest(count(*) - 2, 0))
                           from (select l.name, l.quantity, row_number() over (order by l.created_at, l.id) as rn
                                 from public.order_lines l
                                 where l.tenant_id = o.tenant_id and l.order_id = o.id and l.status <> 'voided') q)) as j,
             x.ready_since, o.id
      from public.orders o
      join public.dining_tables d on d.tenant_id = o.tenant_id and d.id = o.table_id
      cross join lateral (
        select min(coalesce(l.ready_at, l.updated_at)) as ready_since
        from public.order_lines l
        where l.tenant_id = o.tenant_id and l.order_id = o.id and l.status = 'ready'
        having count(*) > 0) x
      where o.tenant_id = p_tenant_id and o.status = 'open'),
    served as (
      select l.order_id, max(l.served_at) as at, min(coalesce(l.ready_at, l.sent_at, l.created_at)) as since
      from public.order_lines l
      where l.tenant_id = p_tenant_id and l.status = 'served' and l.served_at >= v_day
      group by l.order_id),
    recent as (
      select * from (
        select jsonb_build_object(
                 'kind', 'request', 'id', s.id, 'at', s.ended_at, 'table_label', d.label, 'request_kind', s.kind,
                 'extras', to_jsonb(s.extras), 'order_number', null::int, 'resolved_by_name', rn.display_name,
                 'duration_seconds', greatest(extract(epoch from s.ended_at - s.created_at), 0)::int) as j,
               s.ended_at as at
        from st s
        join public.dining_tables d on d.tenant_id = s.tenant_id and d.id = s.table_id
        left join public.tenant_members rn on rn.tenant_id = s.tenant_id and rn.user_id = s.resolved_by
        where s.state = 'done' and s.ended_at >= v_day
        union all
        select jsonb_build_object(
                 'kind', 'order', 'id', v.order_id, 'at', v.at, 'table_label', d.label, 'request_kind', null::text,
                 'extras', '[]'::jsonb, 'order_number', o.number, 'resolved_by_name', null::text,
                 'duration_seconds', greatest(extract(epoch from v.at - v.since), 0)::int),
               v.at
        from served v
        join public.orders o on o.tenant_id = p_tenant_id and o.id = v.order_id
        join public.dining_tables d on d.tenant_id = o.tenant_id and d.id = o.table_id) u
      order by u.at desc
      limit 10)
    select jsonb_build_object(
      'now', v_now,
      'requests', coalesce((select jsonb_agg(l.j order by l.created_at, l.id) from live l), '[]'::jsonb),
      'ready_orders', coalesce((select jsonb_agg(r.j order by r.ready_since, r.id) from ready r), '[]'::jsonb),
      'resolved_today', jsonb_build_object(
        'requests', (select count(*) from st s where s.state = 'done' and s.ended_at >= v_day),
        'orders', (select count(*) from served)),
      'recent', coalesce((select jsonb_agg(x.j order by x.at desc) from recent x), '[]'::jsonb),
      'colleagues', coalesce((select jsonb_agg(jsonb_build_object('user_id', c.user_id, 'display_name', c.display_name, 'role', c.role)
                                               order by c.display_name, c.user_id)
                              from private.gr_colleagues(p_tenant_id) c), '[]'::jsonb)));
end $$;

-- ============================================================ requests_take
-- AC 28: update ... where status = 'open', no version. The first writer wins; the loser gets GR004 with the taker's name.
create function public.requests_take(p_tenant_id uuid, p_request_id uuid) returns public.guest_request_view
language plpgsql security definer set search_path = '' as $$
declare
  v public.guest_requests;
  v_name text;
begin
  perform private.pos_require_role(p_tenant_id, array['owner', 'manager', 'waiter']::public.tenant_role[], 'guest_requests');
  update public.guest_requests r
  set status = 'taken', taken_by = (select auth.uid()), taken_at = now(), assigned_to = null, secret_hash = null,
      version = r.version + 1
  where r.id = p_request_id and r.tenant_id = p_tenant_id and r.status = 'open'
    and private.guest_request_state(r.status, r.created_at, r.taken_at, now()) = 'open'
  returning * into v;
  if found then return private.gr_view(v); end if;

  select * into v from public.guest_requests r where r.id = p_request_id and r.tenant_id = p_tenant_id;
  if not found then perform private.pos_raise('not_found'); end if;
  if private.guest_request_state(v.status, v.created_at, v.taken_at, now()) = 'taken' then
    select m.display_name into v_name from public.tenant_members m where m.tenant_id = p_tenant_id and m.user_id = v.taken_by;
    perform private.gr_raise('already_taken', v_name);
  end if;
  perform private.pos_raise('invalid_transition', private.guest_request_state(v.status, v.created_at, v.taken_at, now()));
  return null;
end $$;

-- ============================================================ requests_assign
create function public.requests_assign(p_tenant_id uuid, p_request_id uuid, p_assignee uuid, p_expected_version int)
returns public.guest_request_view
language plpgsql security definer set search_path = '' as $$
declare v public.guest_requests;
begin
  perform private.pos_require_role(p_tenant_id, array['owner', 'manager', 'waiter']::public.tenant_role[], 'guest_requests');
  if p_assignee is null then perform private.gr_raise('invalid_input', 'assignee'); end if;
  select * into v from public.guest_requests r where r.id = p_request_id and r.tenant_id = p_tenant_id for update;
  if not found then perform private.pos_raise('not_found'); end if;
  if p_expected_version is distinct from v.version then perform private.pos_raise('stale_version'); end if;
  if private.guest_request_state(v.status, v.created_at, v.taken_at, now()) not in ('open', 'taken') then
    perform private.pos_raise('invalid_transition', private.guest_request_state(v.status, v.created_at, v.taken_at, now()));
  end if;
  if not exists (select 1 from private.gr_colleagues(p_tenant_id) c where c.user_id = p_assignee) then
    perform private.gr_raise('invalid_assignee');
  end if;
  update public.guest_requests r
  set status = 'open', taken_by = null, taken_at = null, assigned_to = p_assignee, version = r.version + 1
  where r.id = v.id returning * into v;
  return private.gr_view(v);
end $$;

-- ============================================================ requests_done
-- Any of the three roles may finish a request, whoever took it; resolved_by records who. Done twice is the same answer.
create function public.requests_done(p_tenant_id uuid, p_request_id uuid, p_expected_version int)
returns public.guest_request_view
language plpgsql security definer set search_path = '' as $$
declare v public.guest_requests;
begin
  perform private.pos_require_role(p_tenant_id, array['owner', 'manager', 'waiter']::public.tenant_role[], 'guest_requests');
  select * into v from public.guest_requests r where r.id = p_request_id and r.tenant_id = p_tenant_id for update;
  if not found then perform private.pos_raise('not_found'); end if;
  if v.status = 'done' then return private.gr_view(v); end if;
  if p_expected_version is distinct from v.version then perform private.pos_raise('stale_version'); end if;
  if private.guest_request_state(v.status, v.created_at, v.taken_at, now()) not in ('open', 'taken') then
    perform private.pos_raise('invalid_transition', private.guest_request_state(v.status, v.created_at, v.taken_at, now()));
  end if;
  update public.guest_requests r
  set status = 'done', resolved_at = now(), resolved_by = (select auth.uid()), secret_hash = null, version = r.version + 1
  where r.id = v.id returning * into v;
  return private.gr_view(v);
end $$;

-- ============================================================ requests_serve_ready
-- Every ready line of the open order becomes served, in one statement under the order lock, like pos_set_line_status
-- (no version bump). Returns the number of lines served; 0 when a colleague was first.
create function public.requests_serve_ready(p_tenant_id uuid, p_order_id uuid) returns int
language plpgsql security definer set search_path = '' as $$
declare v_n int;
begin
  perform private.pos_require_role(p_tenant_id, array['owner', 'manager', 'waiter']::public.tenant_role[], 'guest_requests');
  perform private.pos_require_role(p_tenant_id, array['owner', 'manager', 'waiter']::public.tenant_role[], 'pos');
  perform private.pos_lock_open_order(p_tenant_id, p_order_id);
  update public.order_lines l set status = 'served', served_at = now()
  where l.tenant_id = p_tenant_id and l.order_id = p_order_id and l.status = 'ready';
  get diagnostics v_n = row_count;
  return v_n;
end $$;

-- ============================================================ manage_table_codes
-- One row per table that is on the floor (not archived), grouped by area then label (AC 4). Behind the manage session.
-- Volatile on purpose: manage_require slides the session.
create function public.manage_table_codes(p_tenant_id uuid)
returns table (table_id uuid, label text, area_id uuid, area_name text, area_sort_order int, token text,
               created_at timestamptz, replaced_at timestamptz)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
begin
  perform private.manage_require(p_tenant_id, 'guest_requests');
  return query
  select d.id, d.label, a.id, a.name, a.sort_order, c.token, c.created_at, c.replaced_at
  from public.dining_tables d
  join public.table_codes c on c.tenant_id = d.tenant_id and c.table_id = d.id
  left join public.areas a on a.tenant_id = d.tenant_id and a.id = d.area_id
  where d.tenant_id = p_tenant_id and d.archived_at is null
  order by a.sort_order nulls last, a.name, d.label, d.id;
end $$;

-- ============================================================ manage_replace_table_code
-- A new token in place: the old one stops existing at once (AC 5). The activity row is written by the trigger on
-- table_codes (20270116000000), with the label only.
create function public.manage_replace_table_code(p_tenant_id uuid, p_table_id uuid)
returns table (table_id uuid, token text, replaced_at timestamptz)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
begin
  perform private.manage_require(p_tenant_id, 'guest_requests');
  return query
  update public.table_codes c set token = private.gr_new_token(), replaced_at = now()
  from public.dining_tables d
  where c.tenant_id = p_tenant_id and c.table_id = p_table_id
    and d.tenant_id = c.tenant_id and d.id = c.table_id and d.archived_at is null
  returning c.table_id, c.token, c.replaced_at;
  if not found then perform private.manage_raise('not_found', 'table'); end if;
end $$;

-- ============================================================ execute privileges
do $$
declare r record;
begin
  for r in select p.oid::regprocedure as sig from pg_proc p
           where p.pronamespace = 'public'::regnamespace
             and p.proname in ('requests_inbox', 'requests_take', 'requests_assign', 'requests_done', 'requests_serve_ready',
                               'manage_table_codes', 'manage_replace_table_code')
  loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', r.sig);
    execute format('grant execute on function %s to authenticated', r.sig);
  end loop;
end $$;
