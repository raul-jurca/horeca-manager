-- Spec 006 amendment 1 (part 006f), task F1, migration 2 of 3: the activity log, read side and the two linked definers.
--
--   A. MG015 activity_invalid_filter and MG016 activity_order_not_found in private.manage_raise (AC 1).
--   B. private.activity_page: the union of tenant_activity, reservation_events and queue_events, mapped to the same columns,
--      filtered, keyset-paged, details through an allowlist (AC 7, 8). Shared by the two definers below.
--   C. public.manage_activity_feed (the screen) and public.manage_order_timeline (one order), owner and manager only,
--      feature pos, through private.manage_require (role, plan, live manage session: ADR 0016).
--   D. public.reservation_arrived and public.queue_seat recreated from their latest bodies (20270110000200) so the
--      `arrived` and `seated` events carry details.order_id (AC 8, U25).
--
-- ERRORS (both definers): 42501 forbidden (not an active owner or manager of the tenant), PL001 feature_not_in_plan
-- (detail pos), MG017 reauth_required, MG015 activity_invalid_filter (detail range, groups, order_number or cursor),
-- MG016 activity_order_not_found (timeline only).

-- ============================================================ A. error codes
-- 20270108000000 body with the two codes added (that is the latest definition on main).
create or replace function private.manage_raise(p_code text, p_detail text default null) returns void
language plpgsql set search_path = '' as $$
begin
  raise exception '%', p_code
    using errcode = case p_code
        when 'forbidden' then '42501'
        when 'invalid_input' then '22023'
        when 'hours_overlap' then 'MG001'
        when 'category_not_empty' then 'MG002'
        when 'area_not_empty' then 'MG003'
        when 'map_conflict' then 'MG004'
        when 'stale_version' then 'MG005'
        when 'table_in_use' then 'MG006'
        when 'last_owner' then 'MG007'
        when 'timezone_blocked' then 'MG008'
        when 'too_many_public_dishes' then 'MG009'
        when 'not_found' then 'MG010'
        when 'invite_exists' then 'MG011'
        when 'invite_not_open' then 'MG012'
        when 'invite_rate_limited' then 'MG013'
        when 'demo_locked' then 'MG014'
        when 'activity_invalid_filter' then 'MG015'
        when 'activity_order_not_found' then 'MG016'
        when 'reauth_required' then 'MG017'
        else 'MG099' end,
      hint = case p_code
        when 'forbidden' then 'Not allowed for your role'
        when 'last_owner' then 'A restaurant always keeps one active owner'
        when 'demo_locked' then 'Demo: this cannot be changed'
        when 'invite_rate_limited' then 'This invite was sent 5 times in the last hour'
        when 'reauth_required' then 'Enter your password to open the manage area'
        else replace(p_code, '_', ' ') end,
      detail = coalesce(p_detail, '');
end $$;
revoke all on function private.manage_raise(text, text) from public, anon, authenticated;

-- ============================================================ B. helpers and the page
-- The activity actions of a filter group. Bookings and Queue are the two event tables, not tenant_activity.
create function private.activity_group_actions(p_group text) returns text[]
language sql immutable set search_path = '' as $$
  select case p_group
    when 'orders' then array['order_opened', 'guests_changed', 'bill_requested', 'bill_request_cleared', 'split_set',
                             'split_cleared', 'order_closed', 'order_cancelled', 'order_moved']
    when 'lines' then array['lines_added', 'line_changed', 'line_removed', 'lines_sent', 'line_voided']
    when 'kitchen' then array['lines_status', 'ticket_bumped', 'ticket_recalled']
    when 'payments' then array['payment_recorded', 'payment_voided']
    when 'tables' then array['table_created', 'table_renamed', 'table_moved', 'table_resized', 'seats_changed',
                             'table_archived', 'table_deleted', 'area_created', 'area_renamed', 'area_resized',
                             'area_deleted', 'element_added', 'element_moved', 'element_removed']
  end;
$$;

-- A uuid inside a json value, or null (never raises)
create function private.activity_uuid(p_json jsonb) returns uuid
language sql immutable set search_path = '' as $$
  select case when jsonb_typeof(p_json) = 'string'
               and (p_json #>> '{}') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
              then (p_json #>> '{}')::uuid end;
$$;

-- A value that is a plain string, number or boolean, or null (an object or array is never passed on)
create function private.activity_scalar(p_details jsonb, p_key text) returns jsonb
language sql immutable set search_path = '' as $$
  select case when jsonb_typeof(p_details -> p_key) in ('string', 'number', 'boolean') then p_details -> p_key end;
$$;

-- The details of a reservation or queue event that the feed may show (AC 7, U22). Built from the allowed keys, never by
-- removing keys from the original: a name, phone, email, note or push subscription cannot get through.
create function private.activity_allow(p_details jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'table_id', to_jsonb(private.activity_uuid(p_details -> 'table_id')),
    'party', private.activity_scalar(p_details, 'party'),
    'from_party', private.activity_scalar(p_details, 'from_party'),
    'to_party', private.activity_scalar(p_details, 'to_party'),
    'from_table_id', to_jsonb(private.activity_uuid(p_details -> 'from_table_id')),
    'to_table_id', to_jsonb(private.activity_uuid(p_details -> 'to_table_id')),
    'from_starts_at', private.activity_scalar(p_details, 'from_starts_at'),
    'to_starts_at', private.activity_scalar(p_details, 'to_starts_at'),
    'direction', private.activity_scalar(p_details, 'direction'),
    'reason', private.activity_scalar(p_details, 'reason'),
    'order_id', to_jsonb(private.activity_uuid(p_details -> 'order_id'))));
$$;
revoke all on function private.activity_group_actions(text), private.activity_uuid(jsonb),
  private.activity_scalar(jsonb, text), private.activity_allow(jsonb) from public, anon, authenticated, service_role;

-- One page of the log, newest first by the key (occurred_at desc, source, id desc), after the cursor when there is one.
-- `id` is text: a tenant_activity id left-padded to 19 digits (so text order is numeric order), or a uuid. Text is compared
-- with collate "C" everywhere, so the order here, in the cursor test and in the index agree. p_res and p_qu say whether the
-- reservation and queue sources are included (the caller has applied the plan and the groups). Every read filters on the
-- tenant; the caller has already checked that the user may read it.
create function private.activity_page(
  p_tenant_id uuid, p_from timestamptz, p_to timestamptz, p_table_id uuid, p_order_id uuid, p_actor uuid,
  p_act_f boolean, p_acts text[], p_res boolean, p_qu boolean,
  p_cur_at timestamptz, p_cur_src text, p_cur_id text, p_limit int)
returns table (
  source text, id text, occurred_at timestamptz, actor_kind text, actor_user_id uuid, actor_name text, actor_role text,
  actor_active boolean, action text, entity text, order_id uuid, order_number int, table_id uuid, table_label text, summary jsonb)
language sql stable set search_path = '' as $$
  with a as (
    select 'activity'::text as source, lpad(t.id::text, 19, '0') as id, t.occurred_at, t.actor_kind, t.actor_user_id,
           t.actor_name, t.actor_role, t.action, t.entity, t.order_id, t.table_id, t.table_label, t.summary
    from public.tenant_activity t
    where t.tenant_id = p_tenant_id
      and t.occurred_at >= p_from and (p_to is null or t.occurred_at < p_to)
      and (p_table_id is null or t.table_id = p_table_id)
      and (p_order_id is null or t.order_id = p_order_id)
      and (p_actor is null or t.actor_user_id = p_actor)
      and (not p_act_f or t.action = any (p_acts))
      and (p_cur_at is null or t.occurred_at <= p_cur_at)
      and (p_cur_at is null or t.occurred_at < p_cur_at
           or (t.occurred_at = p_cur_at and ('activity' collate "C" > p_cur_src collate "C"
               or ('activity' = p_cur_src and lpad(t.id::text, 19, '0') collate "C" < p_cur_id collate "C"))))
    order by t.occurred_at desc, t.id desc
    limit p_limit),
  r as (
    select 'reservation'::text as source, e.id::text as id, e.at as occurred_at,
           case when e.actor = 'guest' then 'guest' else 'member' end as actor_kind,
           case when e.actor <> 'guest' then e.actor::uuid end as actor_user_id,
           null::text as actor_name, null::text as actor_role, e.action, 'reservation'::text as entity,
           private.activity_uuid(e.details -> 'order_id') as order_id,
           coalesce(private.activity_uuid(e.details -> 'table_id'), res.table_id) as table_id,
           null::text as table_label, private.activity_allow(e.details) as summary
    from public.reservation_events e
    left join public.reservations res on res.tenant_id = e.tenant_id and res.id = e.reservation_id
    where p_res and e.tenant_id = p_tenant_id
      and e.at >= p_from and (p_to is null or e.at < p_to)
      and (p_table_id is null or coalesce(private.activity_uuid(e.details -> 'table_id'), res.table_id) = p_table_id
           or private.activity_uuid(e.details -> 'from_table_id') = p_table_id
           or private.activity_uuid(e.details -> 'to_table_id') = p_table_id)
      and (p_order_id is null or private.activity_uuid(e.details -> 'order_id') = p_order_id)
      and (p_actor is null or e.actor = p_actor::text)
      and (p_cur_at is null or e.at <= p_cur_at)
      and (p_cur_at is null or e.at < p_cur_at
           or (e.at = p_cur_at and ('reservation' collate "C" > p_cur_src collate "C"
               or ('reservation' = p_cur_src and e.id::text collate "C" < p_cur_id collate "C"))))
    order by e.at desc, e.id desc
    limit p_limit),
  q as (
    select 'queue'::text as source, e.id::text as id, e.at as occurred_at,
           case e.actor when 'guest' then 'guest' when 'system' then 'system' else 'member' end as actor_kind,
           case when e.actor not in ('guest', 'system') then e.actor::uuid end as actor_user_id,
           null::text as actor_name, null::text as actor_role, e.action, 'queue_entry'::text as entity,
           private.activity_uuid(e.details -> 'order_id') as order_id,
           coalesce(private.activity_uuid(e.details -> 'table_id'), qe.table_id) as table_id,
           null::text as table_label, private.activity_allow(e.details) as summary
    from public.queue_events e
    left join public.queue_entries qe on qe.tenant_id = e.tenant_id and qe.id = e.entry_id
    where p_qu and e.tenant_id = p_tenant_id
      and e.at >= p_from and (p_to is null or e.at < p_to)
      and (p_table_id is null or coalesce(private.activity_uuid(e.details -> 'table_id'), qe.table_id) = p_table_id
           or private.activity_uuid(e.details -> 'from_table_id') = p_table_id
           or private.activity_uuid(e.details -> 'to_table_id') = p_table_id)
      and (p_order_id is null or private.activity_uuid(e.details -> 'order_id') = p_order_id)
      and (p_actor is null or e.actor = p_actor::text)
      and (p_cur_at is null or e.at <= p_cur_at)
      and (p_cur_at is null or e.at < p_cur_at
           or (e.at = p_cur_at and ('queue' collate "C" > p_cur_src collate "C"
               or ('queue' = p_cur_src and e.id::text collate "C" < p_cur_id collate "C"))))
    order by e.at desc, e.id desc
    limit p_limit),
  u as (
    select x.* from (select * from a union all select * from r union all select * from q) x
    order by x.occurred_at desc, x.source collate "C", x.id collate "C" desc
    limit p_limit)
  select u.source, u.id, u.occurred_at, u.actor_kind, u.actor_user_id,
         -- activity rows keep the name and role they had then; reservation and queue rows keep none, so: the member now
         coalesce(u.actor_name, case when u.source <> 'activity' then m.display_name end),
         coalesce(u.actor_role, case when u.source <> 'activity' then m.role::text end),
         case when u.actor_kind = 'member' and u.actor_user_id is not null then coalesce(m.active, false) end,
         u.action, u.entity, u.order_id, ord.number, u.table_id, coalesce(u.table_label, d.label), u.summary
  from u
  left join public.tenant_members m on m.tenant_id = p_tenant_id and m.user_id = u.actor_user_id
  left join public.orders ord on ord.tenant_id = p_tenant_id and ord.id = u.order_id
  left join public.dining_tables d on d.tenant_id = p_tenant_id and d.id = u.table_id
  order by u.occurred_at desc, u.source collate "C", u.id collate "C" desc;
$$;
revoke all on function private.activity_page(uuid, timestamptz, timestamptz, uuid, uuid, uuid, boolean, text[], boolean, boolean,
  timestamptz, text, text, int) from public, anon, authenticated, service_role;

-- ============================================================ C. the definers
-- The feed: one page of 50 rows, newest first. Arguments:
--   p_from, p_to      [from, to) as instants (the app turns the tenant's local days into them); null = no bound. Both set:
--                     from < to and at most 12 months apart. Rows older than 12 months are never returned (AC 8).
--   p_table_id        a table (rows keep the label it had when written)
--   p_order_number    the order's number, not its id; an unknown number gives an empty page
--   p_actor_user_id   a staff user (matched by id)
--   p_groups          null = all; else any of orders, lines, kitchen, payments, tables, bookings, queue (never empty)
--   p_cursor_*        all three null (first page) or all three of the `next` of the previous page
-- Returns { rows: [ { source, id, occurred_at, actor_kind, actor_user_id, actor_name, actor_role, actor_active, action,
--                     entity, order_id, order_number, table_id, table_label, summary } ],
--           next: { t, s, id } | null }.
-- Bookings and queue rows are returned only when the plan has reservations / queue (Full).
create function public.manage_activity_feed(
  p_tenant_id uuid, p_from timestamptz default null, p_to timestamptz default null, p_table_id uuid default null,
  p_order_number integer default null, p_actor_user_id uuid default null, p_groups text[] default null,
  p_cursor_at timestamptz default null, p_cursor_source text default null, p_cursor_id text default null)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_lo constant timestamptz := now() - interval '12 months';
  v_order uuid;
  v_acts text[] := '{}';
  v_g text;
  v_res boolean;
  v_qu boolean;
  v_rows jsonb;
  v_next jsonb;
begin
  perform private.manage_require(p_tenant_id, 'pos');

  if p_from is not null and p_to is not null and (p_from >= p_to or p_to > p_from + interval '12 months') then
    perform private.manage_raise('activity_invalid_filter', 'range');
  end if;
  if p_order_number is not null and p_order_number < 1 then
    perform private.manage_raise('activity_invalid_filter', 'order_number');
  end if;
  if p_groups is not null then
    if cardinality(p_groups) = 0 then perform private.manage_raise('activity_invalid_filter', 'groups'); end if;
    foreach v_g in array p_groups loop
      if v_g is null or v_g not in ('orders', 'lines', 'kitchen', 'payments', 'tables', 'bookings', 'queue') then
        perform private.manage_raise('activity_invalid_filter', 'groups');
      end if;
      v_acts := v_acts || coalesce(private.activity_group_actions(v_g), '{}');
    end loop;
  end if;
  if (p_cursor_at is null) <> (p_cursor_source is null) or (p_cursor_at is null) <> (p_cursor_id is null)
     or (p_cursor_at is not null and (p_cursor_source not in ('activity', 'reservation', 'queue')
                                      or length(p_cursor_id) not between 1 and 64)) then
    perform private.manage_raise('activity_invalid_filter', 'cursor');
  end if;

  if p_order_number is not null then
    select o.id into v_order from public.orders o where o.tenant_id = p_tenant_id and o.number = p_order_number;
    if v_order is null then return jsonb_build_object('rows', '[]'::jsonb, 'next', null); end if;
  end if;

  v_res := (p_groups is null or 'bookings' = any (p_groups)) and private.tenant_has_feature(p_tenant_id, 'reservations');
  v_qu := (p_groups is null or 'queue' = any (p_groups)) and private.tenant_has_feature(p_tenant_id, 'queue');

  with page as (
    select p.*, row_number() over (order by p.occurred_at desc, p.source collate "C", p.id collate "C" desc) as rn
    from private.activity_page(p_tenant_id, greatest(coalesce(p_from, v_lo), v_lo), p_to, p_table_id, v_order, p_actor_user_id,
      p_groups is not null, v_acts, v_res, v_qu, p_cursor_at, p_cursor_source, p_cursor_id, 51) p)
  select coalesce(jsonb_agg(jsonb_build_object(
           'source', source, 'id', id, 'occurred_at', occurred_at, 'actor_kind', actor_kind, 'actor_user_id', actor_user_id,
           'actor_name', actor_name, 'actor_role', actor_role, 'actor_active', actor_active, 'action', action,
           'entity', entity, 'order_id', order_id, 'order_number', order_number, 'table_id', table_id,
           'table_label', table_label, 'summary', summary) order by rn) filter (where rn <= 50), '[]'::jsonb),
         (select jsonb_build_object('t', l.occurred_at, 's', l.source, 'id', l.id)
          from page l where l.rn = 50 and exists (select 1 from page x where x.rn = 51))
  into v_rows, v_next
  from page;

  return jsonb_build_object('rows', v_rows, 'next', v_next);
end $$;
revoke all on function public.manage_activity_feed(uuid, timestamptz, timestamptz, uuid, integer, uuid, text[],
  timestamptz, text, text) from public, anon;
grant execute on function public.manage_activity_feed(uuid, timestamptz, timestamptz, uuid, integer, uuid, text[],
  timestamptz, text, text) to authenticated;

-- One order's timeline, oldest first: its own rows plus the reservation or queue events that seated it (details.order_id).
-- Returns { order: { id, number, status, table_id, table_label, opened_at, closed_at },
--           rows: [ the feed's row shape ], truncated: bool }  (at most 500 rows: the newest, shown oldest first).
-- MG016 for an order that is not in the tenant (or never existed).
create function public.manage_order_timeline(p_tenant_id uuid, p_order_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_order jsonb;
  v_rows jsonb;
  v_n int;
begin
  perform private.manage_require(p_tenant_id, 'pos');

  select jsonb_build_object('id', o.id, 'number', o.number, 'status', o.status, 'table_id', o.table_id,
                            'table_label', d.label, 'opened_at', o.opened_at, 'closed_at', o.closed_at)
  into v_order
  from public.orders o
  left join public.dining_tables d on d.tenant_id = o.tenant_id and d.id = o.table_id
  where o.tenant_id = p_tenant_id and o.id = p_order_id;
  if v_order is null then perform private.manage_raise('activity_order_not_found'); end if;

  with page as (
    select p.* from private.activity_page(p_tenant_id, now() - interval '12 months', null, null, p_order_id, null,
      false, null, private.tenant_has_feature(p_tenant_id, 'reservations'), private.tenant_has_feature(p_tenant_id, 'queue'),
      null, null, null, 501) p)
  select coalesce(jsonb_agg(jsonb_build_object(
           'source', source, 'id', id, 'occurred_at', occurred_at, 'actor_kind', actor_kind, 'actor_user_id', actor_user_id,
           'actor_name', actor_name, 'actor_role', actor_role, 'actor_active', actor_active, 'action', action,
           'entity', entity, 'order_id', order_id, 'order_number', order_number, 'table_id', table_id,
           'table_label', table_label, 'summary', summary)
           order by occurred_at, source collate "C" desc, id collate "C") filter (where rn <= 500), '[]'::jsonb),
         count(*)
  into v_rows, v_n
  from (select page.*, row_number() over (order by occurred_at desc, source collate "C", id collate "C" desc) as rn from page) x;

  return jsonb_build_object('order', v_order, 'rows', v_rows, 'truncated', v_n > 500);
end $$;
revoke all on function public.manage_order_timeline(uuid, uuid) from public, anon;
grant execute on function public.manage_order_timeline(uuid, uuid) to authenticated;

-- ============================================================ D. events that carry their order
-- reservation_arrived (from 20270110000200_manage_tables_exclusions.sql): details.order_id when the arrival opened an order.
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

  update public.reservations r set status = 'seated' where r.id = v_res.id returning * into v_res;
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

-- queue_seat (from 20270110000200_manage_tables_exclusions.sql): the order is opened first, so the seated event can carry it.
create or replace function public.queue_seat(p_tenant_id uuid, p_entry_id uuid, p_table_id uuid)
returns public.queue_write_result
language plpgsql security definer set search_path = '' as $$
declare
  v_e public.queue_entries;
  v_label text;
  v_seats int;
  v_archived timestamptz;
  v_order public.orders;
begin
  perform private.qu_staff(p_tenant_id);
  if p_table_id is null then perform private.qu_raise('invalid_input', 'table_id'); end if;
  perform private.qu_lock(p_tenant_id);          -- 1. queue lock
  perform private.res_lock(p_tenant_id);         -- 2. reservations lock
  if private.has_role(p_tenant_id, array['owner','manager','waiter']::public.tenant_role[]) then
    -- 3. the order-counter lock, taken now (as pos_open_order does) and before any row of the tenant is locked by
    -- the events below, so the order matches admin_set_tenant_currency (counter, then the tenant row)
    insert into private.order_counters (tenant_id, last_number) values (p_tenant_id, 0)
    on conflict (tenant_id) do update set last_number = private.order_counters.last_number;
  end if;
  perform private.qu_expire(p_tenant_id);
  v_e := private.qu_load(p_tenant_id, p_entry_id);
  if v_e.status = 'seated' and v_e.table_id = p_table_id then return private.qu_result(v_e); end if;
  if v_e.status not in ('waiting', 'called') then perform private.qu_raise('invalid_transition', v_e.status); end if;

  select d.label, d.seats, d.archived_at into v_label, v_seats, v_archived from public.dining_tables d where d.id = p_table_id and d.tenant_id = p_tenant_id;
  if not found then perform private.qu_raise('table_unavailable', 'unknown'); end if;
  if v_archived is not null then perform private.qu_raise('table_unavailable', 'archived'); end if;
  if v_seats < v_e.party then perform private.qu_raise('table_unavailable', 'capacity'); end if;
  if private.qu_table_occupied(p_tenant_id, p_table_id) then perform private.qu_raise('table_occupied', v_label); end if;

  -- Spec 006 amendment 1 (U25): the order is opened first, so the `seated` event can carry its id (details.order_id) and
  -- the activity log's order timeline can join on it. Same checks, same rollback; the order of the two writes is the only change.
  if private.has_role(p_tenant_id, array['owner','manager','waiter']::public.tenant_role[]) then
    v_order := public.pos_open_order(p_tenant_id, p_table_id, v_e.party);  -- 3. counter lock, inside
    -- an order that is not new (opened by someone between the check and here) is the previous guests': refuse,
    -- which rolls the seating back
    if v_order.opened_at <> now() then perform private.qu_raise('table_occupied', v_label); end if;
  end if;
  v_e := private.qu_finish(v_e, 'seated', (select auth.uid())::text, 'seated',
    case when v_order.id is null then jsonb_build_object('table_id', p_table_id)
         else jsonb_build_object('table_id', p_table_id, 'order_id', v_order.id) end, p_table_id);
  return private.qu_result(v_e);
end $$;
