-- Spec 008 (guest requests, part 008a), migration 5 of 5: review fixes, as a new migration (the four before are applied).
--
--   1. A request handed to a colleague, or released because its taker left, goes back to `open`. Its 30-minute open expiry
--      (AC 20) must not run from `created_at`: a request taken at minute 20 and handed off at minute 45 would expire at
--      once and vanish. `reopened_at` restarts the open clock; every reader and writer of the effective state uses
--      coalesce(reopened_at, created_at). private.guest_request_state keeps its signature (the callers pass that value).
--   2. Lock order (AC 28): table, then the open order, then the request rows. guest_request_create (bill) and
--      guest_request_cancel locked the order after persisting the table's stale request rows, the reverse of the order
--      triggers and pos_set_bill_requested, which lock the order and then update requests (a possible deadlock).
--   3. The table lock is FOR NO KEY UPDATE: it serialises guest writes just the same, without blocking the foreign-key
--      share locks of pos_open_order and table edits.

alter table public.guest_requests add column reopened_at timestamptz;

-- ============================================================ 1. the open clock
create or replace function private.gr_persist_stale(p_tenant_id uuid, p_table_id uuid default null) returns void
language sql set search_path = '' as $$
  update public.guest_requests r
  set status = case r.status when 'open' then 'expired' else 'done' end,
      resolved_at = case r.status when 'open' then coalesce(r.reopened_at, r.created_at) + interval '30 minutes' else r.taken_at + interval '60 minutes' end,
      resolved_by = null, secret_hash = null, version = r.version + 1
  where r.status in ('open', 'taken')
    and (p_tenant_id is null or r.tenant_id = p_tenant_id)
    and (p_table_id is null or r.table_id = p_table_id)
    and private.guest_request_state(r.status, coalesce(r.reopened_at, r.created_at), r.taken_at, now()) <> r.status;
$$;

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
    set status = 'open', taken_by = null, taken_at = null, assigned_to = null, reopened_at = now(), version = r.version + 1
    where r.tenant_id = old.tenant_id and r.status in ('open', 'taken')
      and (r.taken_by = old.user_id or r.assigned_to = old.user_id);
  end if;
  return null;
end $$;

create or replace function public.guest_request_create(
  p_slug text, p_token text, p_kind text, p_extras text[] default null, p_payment text default null,
  p_separate boolean default null)
returns table (request_id uuid, kind text, status text, extras text[], payment text, separate boolean, secret text)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_tenant uuid;
  v_table uuid;
  v_extras text[] := '{}';
  v_sep boolean := coalesce(p_separate, false);
  v_order public.orders;
  v_req public.guest_requests;
  v_secret text;
begin
  if p_kind is null or p_kind not in ('call', 'bill', 'extras') then perform private.gr_raise('invalid_input', 'kind'); end if;
  if p_kind = 'extras' then
    select coalesce(array_agg(distinct e order by e), '{}') into v_extras from unnest(coalesce(p_extras, '{}')) e;
    if not private.gr_extras_ok(v_extras) then perform private.gr_raise('invalid_input', 'extras'); end if;
  elsif p_extras is not null and cardinality(p_extras) > 0 then
    perform private.gr_raise('invalid_input', 'extras');
  end if;
  if p_kind = 'bill' then
    if p_payment is null or p_payment not in ('card', 'cash') then perform private.gr_raise('invalid_input', 'payment'); end if;
  elsif p_payment is not null then
    perform private.gr_raise('invalid_input', 'payment');
  end if;

  select r.tenant_id, r.table_id into v_tenant, v_table from private.gr_resolve(p_slug, p_token) r;
  perform private.gr_check_tenant(v_tenant);

  -- AC 28: the table first, then the stale rows of the table
  perform 1 from public.dining_tables d where d.tenant_id = v_tenant and d.id = v_table for no key update;
  if p_kind = 'bill' then  -- the open order next (AC 28), before any request row
    select * into v_order from public.orders o
    where o.tenant_id = v_tenant and o.table_id = v_table and o.status = 'open' for update;
  end if;
  perform private.gr_persist_stale(v_tenant, v_table);
  if not private.gr_accepting(v_tenant, v_table, now()) then perform private.gr_raise('closed'); end if;

  if p_kind = 'call' then
    select * into v_req from public.guest_requests r
    where r.tenant_id = v_tenant and r.table_id = v_table and r.kind = 'call' and r.status in ('open', 'taken');
    if not found then
      if (select count(*) from public.guest_requests r where r.tenant_id = v_tenant and r.created_at > now() - interval '1 hour') >= 300 then
        perform private.gr_raise('limit_reached', 'tenant');
      end if;
      v_secret := encode(extensions.gen_random_bytes(32), 'hex');
      insert into public.guest_requests (tenant_id, table_id, kind, secret_hash)
      values (v_tenant, v_table, 'call', extensions.digest(v_secret, 'sha256'))
      returning * into v_req;
    end if;

  elsif p_kind = 'bill' then
    -- the open order was locked above (AC 28); no open order, no bill request (AC 13)
    if v_order.id is null then perform private.gr_raise('no_open_order'); end if;
    select * into v_req from public.guest_requests r
    where r.tenant_id = v_tenant and r.table_id = v_table and r.kind = 'bill' and r.status in ('open', 'taken');
    if found then
      -- AC 12: the payment choice changes while it is not taken; once taken it stays
      if v_req.status = 'open' and (v_req.payment is distinct from p_payment or v_req.separate is distinct from v_sep) then
        update public.guest_requests r set payment = p_payment, separate = v_sep, version = r.version + 1
        where r.id = v_req.id returning * into v_req;
      end if;
    else
      if (select count(*) from public.guest_requests r where r.tenant_id = v_tenant and r.created_at > now() - interval '1 hour') >= 300 then
        perform private.gr_raise('limit_reached', 'tenant');
      end if;
      v_secret := encode(extensions.gen_random_bytes(32), 'hex');
      insert into public.guest_requests (tenant_id, table_id, order_id, kind, payment, separate, set_bill_flag, secret_hash)
      values (v_tenant, v_table, v_order.id, 'bill', p_payment, v_sep, v_order.bill_requested_at is null,
              extensions.digest(v_secret, 'sha256'))
      returning * into v_req;
      -- AC 13: the flag, without a version bump (the :orders broadcast still fires)
      update public.orders o set bill_requested_at = now()
      where o.id = v_order.id and o.bill_requested_at is null;
    end if;

  else
    select * into v_req from public.guest_requests r
    where r.tenant_id = v_tenant and r.table_id = v_table and r.kind = 'extras' and r.status = 'open';
    if found then
      -- AC 12: new items join the open request; a taken one is left alone (the else branch makes a new one)
      if not (v_extras <@ v_req.extras) then
        update public.guest_requests r
        set extras = (select array_agg(distinct e order by e) from unnest(r.extras || v_extras) e), version = r.version + 1
        where r.id = v_req.id returning * into v_req;
      end if;
    else
      if (select count(*) from public.guest_requests r where r.tenant_id = v_tenant and r.created_at > now() - interval '1 hour') >= 300 then
        perform private.gr_raise('limit_reached', 'tenant');
      end if;
      v_secret := encode(extensions.gen_random_bytes(32), 'hex');
      insert into public.guest_requests (tenant_id, table_id, kind, extras, secret_hash)
      values (v_tenant, v_table, 'extras', v_extras, extensions.digest(v_secret, 'sha256'))
      returning * into v_req;
    end if;
  end if;

  return query select v_req.id, v_req.kind, v_req.status, v_req.extras, v_req.payment, v_req.separate, v_secret;
end $$;

create or replace function public.guest_request_cancel(p_slug text, p_token text, p_request_id uuid, p_secret text)
returns table (request_id uuid, status text)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_tenant uuid;
  v_table uuid;
  v_order_id uuid;
  v_req public.guest_requests;
begin
  select r.tenant_id, r.table_id into v_tenant, v_table from private.gr_resolve(p_slug, p_token) r;
  perform private.gr_check_tenant(v_tenant);
  if p_request_id is null or p_secret is null or length(p_secret) not between 16 and 128 then
    perform private.gr_raise('not_cancellable');
  end if;

  perform 1 from public.dining_tables d where d.tenant_id = v_tenant and d.id = v_table for no key update;
  -- the table's open order next (AC 28), before any request row is touched
  perform 1 from public.orders o where o.tenant_id = v_tenant and o.table_id = v_table and o.status = 'open' for update;
  perform private.gr_persist_stale(v_tenant, v_table);

  -- table, then order, then request (AC 28): read the request without a lock to learn its order
  select r.order_id into v_order_id from public.guest_requests r
  where r.id = p_request_id and r.tenant_id = v_tenant and r.table_id = v_table;
  if not found then perform private.gr_raise('not_cancellable'); end if;
  if v_order_id is not null then
    perform 1 from public.orders o where o.id = v_order_id and o.tenant_id = v_tenant for update;
  end if;
  select * into v_req from public.guest_requests r
  where r.id = p_request_id and r.tenant_id = v_tenant and r.table_id = v_table for update;
  if not found or v_req.status <> 'open' or v_req.secret_hash is null
     or v_req.secret_hash <> extensions.digest(p_secret, 'sha256') then
    perform private.gr_raise('not_cancellable');
  end if;

  update public.guest_requests r
  set status = 'cancelled', resolved_at = now(), resolved_by = null, secret_hash = null, version = r.version + 1
  where r.id = v_req.id returning * into v_req;
  -- a cancelled bill request clears the flag only if it set it (AC 13), without a version bump
  if v_req.kind = 'bill' and v_req.set_bill_flag and v_req.order_id is not null then
    update public.orders o set bill_requested_at = null
    where o.id = v_req.order_id and o.tenant_id = v_tenant and o.status = 'open' and o.bill_requested_at is not null;
  end if;
  return query select v_req.id, v_req.status;
end $$;

create or replace function public.guest_request_status(p_slug text, p_token text)
returns table (table_label text, restaurant_name text, feature_enabled boolean, accepting boolean, requests jsonb)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_tenant uuid;
  v_table uuid;
  v_feature boolean;
begin
  select r.tenant_id, r.table_id into v_tenant, v_table from private.gr_resolve(p_slug, p_token) r;
  if not private.tenant_is_active(v_tenant) then perform private.qu_raise('tenant_deactivated'); end if;
  v_feature := private.tenant_has_feature(v_tenant, 'guest_requests');
  return query
  select d.label, t.name, v_feature,
         v_feature and private.gr_accepting(v_tenant, v_table, now()),
         case when not v_feature then '[]'::jsonb else coalesce((
           select jsonb_agg(jsonb_build_object('id', x.id, 'kind', x.kind, 'status', x.state, 'extras', to_jsonb(x.extras),
                    'payment', x.payment, 'separate', x.separate, 'created_at', x.created_at, 'done_at', x.done_at)
                  order by x.created_at, x.id)
           from (
             select r.id, r.kind, st.state, r.extras, r.payment, r.separate, r.created_at,
                    case when st.state = 'done' then case when r.status = 'done' then r.resolved_at
                                                          else r.taken_at + interval '60 minutes' end end as done_at
             from public.guest_requests r
             cross join lateral (select private.guest_request_state(r.status, coalesce(r.reopened_at, r.created_at), r.taken_at, now()) as state) st
             where r.tenant_id = v_tenant and r.table_id = v_table
               and (st.state in ('open', 'taken')
                    or (st.state = 'done' and (case when r.status = 'done' then r.resolved_at else r.taken_at + interval '60 minutes' end)
                        > now() - interval '10 minutes'))
             order by r.created_at desc, r.id
             limit 20) x), '[]'::jsonb) end
  from public.dining_tables d
  join public.tenants t on t.id = d.tenant_id
  where d.tenant_id = v_tenant and d.id = v_table;
end $$;

create or replace function public.requests_inbox(p_tenant_id uuid) returns jsonb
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
      select r.*, private.guest_request_state(r.status, coalesce(r.reopened_at, r.created_at), r.taken_at, v_now) as state,
             case when r.status in ('done', 'cancelled', 'expired') then r.resolved_at
                  when private.guest_request_state(r.status, coalesce(r.reopened_at, r.created_at), r.taken_at, v_now) = 'expired' then coalesce(r.reopened_at, r.created_at) + interval '30 minutes'
                  when private.guest_request_state(r.status, coalesce(r.reopened_at, r.created_at), r.taken_at, v_now) = 'done' then r.taken_at + interval '60 minutes'
             end as ended_at
      from public.guest_requests r
      where r.tenant_id = p_tenant_id
        and (r.status in ('open', 'taken') or r.resolved_at >= v_day)),
    live as (
      select jsonb_build_object(
               'id', s.id, 'table_id', s.table_id, 'table_label', d.label, 'kind', s.kind, 'extras', to_jsonb(s.extras),
               'payment', s.payment, 'separate', s.separate, 'status', s.state, 'created_at', s.created_at,
               'taken_at', s.taken_at,
               'expires_at', case s.state when 'open' then coalesce(s.reopened_at, s.created_at) + interval '30 minutes'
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

create or replace function public.requests_take(p_tenant_id uuid, p_request_id uuid) returns public.guest_request_view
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
    and private.guest_request_state(r.status, coalesce(r.reopened_at, r.created_at), r.taken_at, now()) = 'open'
  returning * into v;
  if found then return private.gr_view(v); end if;

  select * into v from public.guest_requests r where r.id = p_request_id and r.tenant_id = p_tenant_id;
  if not found then perform private.pos_raise('not_found'); end if;
  if private.guest_request_state(v.status, coalesce(v.reopened_at, v.created_at), v.taken_at, now()) = 'taken' then
    select m.display_name into v_name from public.tenant_members m where m.tenant_id = p_tenant_id and m.user_id = v.taken_by;
    perform private.gr_raise('already_taken', v_name);
  end if;
  perform private.pos_raise('invalid_transition', private.guest_request_state(v.status, coalesce(v.reopened_at, v.created_at), v.taken_at, now()));
  return null;
end $$;

create or replace function public.requests_done(p_tenant_id uuid, p_request_id uuid, p_expected_version int)
returns public.guest_request_view
language plpgsql security definer set search_path = '' as $$
declare v public.guest_requests;
begin
  perform private.pos_require_role(p_tenant_id, array['owner', 'manager', 'waiter']::public.tenant_role[], 'guest_requests');
  select * into v from public.guest_requests r where r.id = p_request_id and r.tenant_id = p_tenant_id for update;
  if not found then perform private.pos_raise('not_found'); end if;
  if v.status = 'done' then return private.gr_view(v); end if;
  if p_expected_version is distinct from v.version then perform private.pos_raise('stale_version'); end if;
  if private.guest_request_state(v.status, coalesce(v.reopened_at, v.created_at), v.taken_at, now()) not in ('open', 'taken') then
    perform private.pos_raise('invalid_transition', private.guest_request_state(v.status, coalesce(v.reopened_at, v.created_at), v.taken_at, now()));
  end if;
  update public.guest_requests r
  set status = 'done', resolved_at = now(), resolved_by = (select auth.uid()), secret_hash = null, version = r.version + 1
  where r.id = v.id returning * into v;
  return private.gr_view(v);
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
  set status = 'open', taken_by = null, taken_at = null, assigned_to = p_assignee, reopened_at = now(), version = r.version + 1
  where r.id = v.id returning * into v;
  return private.gr_view(v);
end $$;

-- Create or replace keeps the grants; restate them for the three guest functions so a re-run of this file is safe.
revoke all on function public.guest_request_create(text, text, text, text[], text, boolean) from public, anon, authenticated;
revoke all on function public.guest_request_cancel(text, text, uuid, text) from public, anon, authenticated;
revoke all on function public.guest_request_status(text, text) from public;
