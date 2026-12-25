-- Spec 006 (manage), part 006c, task C1, part 3 of 3: archived tables are excluded everywhere (spec 006 AC 17; spec 003
-- amendment 6, spec 004 amendment 1, spec 005 amendment 1), and the demo keeps an archived table.
--
-- Each function below is its latest definition (the migration named above it) with ONE change: a table with archived_at
-- set is never offered, assigned, listed, seated or opened. History reads (labels on past orders, bookings and queue
-- entries) are untouched. Signatures, grants and every other line are unchanged.


-- ------------------------------------------------------------ res_slots (from 20270107000100_manage_settings_menu_functions.sql)
create or replace function private.res_slots(
  p_tenant_id uuid, p_day date, p_party int, p_now timestamptz, p_enforce_lead boolean, p_exclude uuid default null)
returns table (starts_at timestamptz, ends_at timestamptz, reason text)
language plpgsql stable set search_path = '' as $$
#variable_conflict use_column
declare
  v_tz text;
  v_set public.reservation_settings;
  v_dur interval;
  v_biggest int;
  v_weekday int := extract(isodow from p_day)::int - 1;  -- 0 = Monday, like opening_hours.weekday
  v_today date;
begin
  select t.timezone into v_tz from public.tenants t where t.id = p_tenant_id;
  if not found then return; end if;
  v_set := private.res_settings(p_tenant_id);
  v_dur := make_interval(mins => v_set.duration);
  v_today := (p_now at time zone v_tz)::date;
  select coalesce(max(d.seats), 0) into v_biggest from public.dining_tables d
  where d.tenant_id = p_tenant_id and d.archived_at is null;

  return query
  with hours as (
    select p_day + h.opens_at as l_open,
           case when h.closes_at <= h.opens_at then (p_day + 1) + h.closes_at else p_day + h.closes_at end as l_close,
           -- the end of the open period the row belongs to (touching rows merge, spec 006 AC 7); null = no end
           private.hours_period_end_local(p_tenant_id, p_day + h.opens_at) as l_pclose
    from public.opening_hours h
    where h.tenant_id = p_tenant_id and h.weekday = v_weekday
  ), steps as (
    select g.l_start, h.l_close, h.l_pclose
    from hours h
    cross join lateral (
      select h.l_open + n * interval '15 minutes' as l_start from generate_series(0, 95) n
    ) g
    where g.l_start < h.l_close
  ), slots as (
    select distinct on (u.s_utc) u.s_utc, u.c_utc
    from (
      select private.res_local_to_utc(st.l_start, v_tz) as s_utc,
             case when st.l_pclose is null then 'infinity'::timestamptz
                  else coalesce(private.res_local_to_utc(st.l_pclose, v_tz), (st.l_pclose at time zone v_tz) - interval '1 hour') end as c_utc
      from steps st
    ) u
    where u.s_utc is not null
    order by u.s_utc, u.c_utc desc
  )
  select sl.s_utc, sl.s_utc + v_dur,
    case
      when sl.s_utc < p_now then 'past'
      when p_enforce_lead and sl.s_utc < p_now + make_interval(mins => v_set.min_lead) then 'too_soon'
      when sl.s_utc + v_dur > sl.c_utc or (sl.s_utc at time zone v_tz)::date > v_today + v_set.horizon_days then 'closed'
      when v_biggest < p_party or not exists (
        select 1 from public.dining_tables d
        where d.tenant_id = p_tenant_id and d.archived_at is null and d.seats >= p_party
          and not exists (
            select 1 from public.reservations r
            where r.tenant_id = p_tenant_id and r.table_id = d.id and r.status in ('booked', 'seated')
              and r.id is distinct from p_exclude
              and tstzrange(r.starts_at, r.ends_at) && tstzrange(sl.s_utc, sl.s_utc + v_dur))
      ) then 'full'
    end
  from slots sl
  order by sl.s_utc;
end $$;

-- ------------------------------------------------------------ res_pick_table (from 20270103000100_reservations_functions.sql)
create or replace function private.res_pick_table(
  p_tenant_id uuid, p_starts timestamptz, p_ends timestamptz, p_party int, p_exclude uuid default null)
returns uuid language sql stable set search_path = '' as $$
  select d.id
  from public.dining_tables d
  where d.tenant_id = p_tenant_id and d.archived_at is null and d.seats >= p_party
    and not exists (
      select 1 from public.reservations r
      where r.tenant_id = p_tenant_id and r.table_id = d.id and r.status in ('booked', 'seated')
        and r.id is distinct from p_exclude
        and tstzrange(r.starts_at, r.ends_at) && tstzrange(p_starts, p_ends))
  order by d.seats, d.id
  limit 1;
$$;

-- ------------------------------------------------------------ res_check_table (from 20270103000100_reservations_functions.sql)
create or replace function private.res_check_table(
  p_tenant_id uuid, p_table_id uuid, p_starts timestamptz, p_ends timestamptz, p_party int, p_exclude uuid default null)
returns void language plpgsql stable set search_path = '' as $$
declare
  v_seats int;
  v_archived timestamptz;
begin
  select d.seats, d.archived_at into v_seats, v_archived from public.dining_tables d where d.id = p_table_id and d.tenant_id = p_tenant_id;
  if not found then perform private.res_raise('table_unavailable', 'unknown'); end if;
  if v_archived is not null then perform private.res_raise('table_unavailable', 'archived'); end if;
  if v_seats < p_party then perform private.res_raise('table_unavailable', 'capacity'); end if;
  if exists (
    select 1 from public.reservations r
    where r.tenant_id = p_tenant_id and r.table_id = p_table_id and r.status in ('booked', 'seated')
      and r.id is distinct from p_exclude
      and tstzrange(r.starts_at, r.ends_at) && tstzrange(p_starts, p_ends)) then
    perform private.res_raise('table_unavailable', 'taken');
  end if;
end $$;

-- ------------------------------------------------------------ reservation_public_config (from 20270103000100_reservations_functions.sql)
create or replace function public.reservation_public_config(p_slug text)
returns table (accepting boolean, max_party int, biggest_table int, horizon_days int, duration int, country text)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_id uuid := private.res_public_tenant(p_slug, true);
  v_set public.reservation_settings := private.res_settings(v_id);
begin
  return query
  select v_set.accepting, v_set.max_party,
         (select coalesce(max(d.seats), 0)::int from public.dining_tables d where d.tenant_id = v_id and d.archived_at is null),
         v_set.horizon_days, v_set.duration,
         (select t.country from public.tenants t where t.id = v_id);
end $$;

-- ------------------------------------------------------------ reservation_free_tables (from 20270103000100_reservations_functions.sql)
create or replace function public.reservation_free_tables(p_tenant_id uuid, p_starts_at timestamptz, p_party int, p_exclude_id uuid default null)
returns table (table_id uuid, label text, seats int)
language plpgsql stable security definer set search_path = '' as $$
declare v_ends timestamptz;
begin
  perform private.res_staff(p_tenant_id);
  if p_starts_at is null then perform private.res_raise('invalid_input', 'starts_at'); end if;
  if p_party is null or p_party not between 1 and 99 then perform private.res_raise('invalid_input', 'party'); end if;
  v_ends := p_starts_at + make_interval(mins => (private.res_settings(p_tenant_id)).duration);
  return query
  select d.id, d.label, d.seats from public.dining_tables d
  where d.tenant_id = p_tenant_id and d.archived_at is null and d.seats >= p_party
    and not exists (
      select 1 from public.reservations r
      where r.tenant_id = p_tenant_id and r.table_id = d.id and r.status in ('booked', 'seated')
        and r.id is distinct from p_exclude_id
        and tstzrange(r.starts_at, r.ends_at) && tstzrange(p_starts_at, v_ends))
  order by d.seats, d.id;
end $$;

-- ------------------------------------------------------------ queue_eta_inputs (from 20270104000100_queue_functions.sql)
create or replace function public.queue_eta_inputs(p_slug text)
returns table (server_now timestamptz, avg_turn_minutes int, tables jsonb, entries jsonb)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_id uuid := private.qu_public_tenant(p_slug, true);
  v_turn int := (private.qu_settings(v_id)).avg_turn_minutes;
  v_turn_i interval;
begin
  v_turn_i := make_interval(mins => v_turn);
  return query
  select now(), v_turn,
    coalesce((
      select jsonb_agg(jsonb_build_object('capacity', x.seats, 'area_id', x.area_id, 'free_at', x.free_at)
                       order by x.seats, x.id)
      from (
        select d.id, d.seats, d.area_id,
          greatest(
            (select o.opened_at + v_turn_i from public.orders o
              where o.tenant_id = v_id and o.table_id = d.id and o.status = 'open'),
            (select r.starts_at + v_turn_i from public.reservations r
              where r.tenant_id = v_id and r.table_id = d.id and r.status = 'seated' and r.ends_at > now()
                and not exists (select 1 from public.orders o2 where o2.tenant_id = v_id and o2.table_id = d.id and o2.status = 'open')
              order by r.starts_at desc limit 1),
            (select max(r.ends_at) from public.reservations r
              where r.tenant_id = v_id and r.table_id = d.id and r.status = 'booked'
                and r.starts_at >= now() and r.starts_at <= now() + v_turn_i),
            private.qu_seat_mark(v_id, d.id) + v_turn_i
          ) as free_at
        from public.dining_tables d where d.tenant_id = v_id and d.archived_at is null
      ) x), '[]'::jsonb),
    coalesce((
      select jsonb_agg(jsonb_build_object('party', w.party, 'area_id', w.area_id, 'position', w.rk) order by w.rk)
      from (
        select q.party, q.area_id, (row_number() over (order by q.position, q.id))::int as rk
        from public.queue_entries q
        where q.tenant_id = v_id and q.status = 'waiting' and q.expires_at > now()
      ) w), '[]'::jsonb);
end $$;

-- ------------------------------------------------------------ queue_free_tables (from 20270104000100_queue_functions.sql)
create or replace function public.queue_free_tables(p_tenant_id uuid, p_party int)
returns table (table_id uuid, label text, seats int, area_id uuid, reserved_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare v_turn interval;
begin
  perform private.qu_staff(p_tenant_id);
  if p_party is null or p_party not between 1 and 99 then perform private.qu_raise('invalid_input', 'party'); end if;
  v_turn := make_interval(mins => (private.qu_settings(p_tenant_id)).avg_turn_minutes);
  return query
  select d.id, d.label, d.seats, d.area_id,
    (select min(r.starts_at) from public.reservations r
     where r.tenant_id = p_tenant_id and r.table_id = d.id and r.status = 'booked'
       and r.starts_at >= now() and r.starts_at <= now() + v_turn)
  from public.dining_tables d
  where d.tenant_id = p_tenant_id and d.archived_at is null and d.seats >= p_party
    and not private.qu_table_occupied(p_tenant_id, d.id)
  order by d.seats, d.label, d.id;
end $$;

-- ------------------------------------------------------------ queue_call (from 20270104000100_queue_functions.sql)
create or replace function public.queue_call(p_tenant_id uuid, p_entry_id uuid, p_table_id uuid default null)
returns public.queue_write_result
language plpgsql security definer set search_path = '' as $$
declare
  v_e public.queue_entries;
  v_label text;
  v_seats int;
  v_archived timestamptz;
  v_nid uuid;
begin
  perform private.qu_staff(p_tenant_id);
  perform private.qu_lock(p_tenant_id);
  perform private.qu_expire(p_tenant_id);
  v_e := private.qu_load(p_tenant_id, p_entry_id);
  if v_e.status <> 'waiting' then perform private.qu_raise('invalid_transition', v_e.status); end if;
  if p_table_id is not null then
    select d.label, d.seats, d.archived_at into v_label, v_seats, v_archived from public.dining_tables d where d.id = p_table_id and d.tenant_id = p_tenant_id;
    if not found then perform private.qu_raise('table_unavailable', 'unknown'); end if;
    if v_archived is not null then perform private.qu_raise('table_unavailable', 'archived'); end if;
    if v_seats < v_e.party then perform private.qu_raise('table_unavailable', 'capacity'); end if;
  end if;

  update public.queue_entries q set status = 'called', called_at = now(), table_id = p_table_id
  where q.id = v_e.id returning * into v_e;
  perform private.qu_event(v_e, (select auth.uid())::text, 'called', jsonb_build_object('table_id', p_table_id));
  if exists (select 1 from public.queue_entry_secrets s
             where s.tenant_id = p_tenant_id and s.entry_id = v_e.id and s.push_subscription is not null) then
    insert into public.notifications (tenant_id, queue_entry_id, channel, recipient, template, params)
    values (p_tenant_id, v_e.id, 'push', 'push', 'queue_called',
            case when v_label is null then '{}'::jsonb else jsonb_build_object('table_label', v_label) end)
    returning id into v_nid;
  end if;
  perform private.qu_notify(v_e, 'called');
  return private.qu_result(v_e, case when v_nid is null then '{}'::uuid[] else array[v_nid] end);
end $$;

-- ------------------------------------------------------------ queue_seat (from 20270104000100_queue_functions.sql)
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

  v_e := private.qu_finish(v_e, 'seated', (select auth.uid())::text, 'seated',
    jsonb_build_object('table_id', p_table_id), p_table_id);
  if private.has_role(p_tenant_id, array['owner','manager','waiter']::public.tenant_role[]) then
    v_order := public.pos_open_order(p_tenant_id, p_table_id, v_e.party);  -- 3. counter lock, inside
    -- an order that is not new (opened by someone between the check and here) is the previous guests': refuse,
    -- which rolls the seating back
    if v_order.opened_at <> now() then perform private.qu_raise('table_occupied', v_label); end if;
  end if;
  return private.qu_result(v_e);
end $$;

-- ------------------------------------------------------------ pos_open_order (from 20261225000000_order_numbers_display_names.sql)
create or replace function public.pos_open_order(p_tenant_id uuid, p_table_id uuid, p_guest_count int default null)
returns public.orders language plpgsql security definer set search_path = '' as $$
declare
  v_table public.dining_tables;
  v_order public.orders;
begin
  perform private.pos_require_role(p_tenant_id, array['owner','manager','waiter']::public.tenant_role[]);
  if p_guest_count is not null and p_guest_count not between 1 and 99 then
    perform private.pos_raise('invalid_input', 'guest_count');
  end if;

  -- Serialize openers of this tenant: create the counter row if missing, and hold its lock until the
  -- end of the transaction. A second opener of the same table waits here, then finds the first
  -- one's order below and returns it without taking a number.
  insert into private.order_counters (tenant_id, last_number) values (p_tenant_id, 0)
  on conflict (tenant_id) do update set last_number = private.order_counters.last_number;

  -- Read the table only now, under the counter lock: manage_delete_table archives or deletes a table holding this lock
  -- (as queue_seat and the reservation writers do first), so an opener that waited here sees what it committed.
  select * into v_table from public.dining_tables where id = p_table_id and tenant_id = p_tenant_id;
  if not found then perform private.pos_raise('not_found'); end if;
  -- spec 003 amendment 6 AC 2: an archived table cannot take an order (past orders on it stay readable)
  if v_table.archived_at is not null then perform private.pos_raise('not_found', 'archived'); end if;

  for i in 1..3 loop
    select * into v_order from public.orders
    where tenant_id = v_table.tenant_id and table_id = v_table.id and status = 'open';
    if found then return v_order; end if;

    insert into public.orders (tenant_id, table_id, guest_count, opened_by)
    values (v_table.tenant_id, v_table.id, coalesce(p_guest_count, least(v_table.seats, 99)), (select auth.uid()))
    on conflict (tenant_id, table_id) where status = 'open' do nothing
    returning * into v_order;
    if found then return v_order; end if;
  end loop;
  perform private.pos_raise('not_found');
end $$;

-- ------------------------------------------------------------ reservation_change (from 20270103000100_reservations_functions.sql)
create or replace function public.reservation_change(p_tenant_id uuid, p_id uuid, p_starts_at timestamptz default null, p_party int default null)
returns public.reservation_write_result
language plpgsql security definer set search_path = '' as $$
declare
  v_res public.reservations;
  v_old public.reservations;
  v_start timestamptz;
  v_party int;
  v_ends timestamptz;
  v_reason text;
  v_table uuid;
  v_nid uuid;
begin
  perform private.res_staff(p_tenant_id);
  if p_starts_at is null and p_party is null then perform private.res_raise('invalid_input', 'starts_at'); end if;
  if p_party is not null and p_party not between 1 and 99 then perform private.res_raise('invalid_input', 'party'); end if;
  perform private.res_lock(p_tenant_id);
  v_res := private.res_load(p_tenant_id, p_id);
  if v_res.status not in ('requested', 'booked') then perform private.res_raise('invalid_transition', v_res.status); end if;
  v_old := v_res;
  v_start := coalesce(p_starts_at, v_res.starts_at);
  v_party := coalesce(p_party, v_res.party);
  if v_start = v_res.starts_at and v_party = v_res.party then return private.res_result(v_res); end if;

  v_reason := private.res_slot_reason(p_tenant_id, v_start, v_party, now(), false, v_res.id);
  if v_reason is not null then perform private.res_raise('slot_unavailable', v_reason); end if;
  v_ends := v_start + make_interval(mins => (private.res_settings(p_tenant_id)).duration);

  v_table := null;
  if v_res.status = 'booked' then
    if exists (select 1 from public.dining_tables d where d.id = v_res.table_id and d.tenant_id = p_tenant_id and d.archived_at is null and d.seats >= v_party)
       and not exists (select 1 from public.reservations r
          where r.tenant_id = p_tenant_id and r.table_id = v_res.table_id and r.status in ('booked', 'seated')
            and r.id <> v_res.id and tstzrange(r.starts_at, r.ends_at) && tstzrange(v_start, v_ends)) then
      v_table := v_res.table_id;
    else
      v_table := private.res_pick_table(p_tenant_id, v_start, v_ends, v_party, v_res.id);
      if v_table is null then perform private.res_raise('slot_unavailable', 'full'); end if;
    end if;
  end if;

  begin
    update public.reservations r set starts_at = v_start, ends_at = v_ends, party = v_party, table_id = v_table
    where r.id = v_res.id returning * into v_res;
  exception when exclusion_violation then
    perform private.res_raise('slot_taken');
  end;
  perform private.res_event(v_res, (select auth.uid())::text, 'changed', jsonb_build_object(
    'from_starts_at', v_old.starts_at, 'to_starts_at', v_res.starts_at, 'from_party', v_old.party, 'to_party', v_res.party));
  if v_res.starts_at <> v_old.starts_at then
    v_nid := private.res_enqueue(v_res, 'reservation_changed',
      jsonb_build_object('change', 'time', 'previous_starts_at', v_old.starts_at));
  end if;
  perform private.res_notify(v_res, 'changed');
  return private.res_result(v_res, case when v_nid is null then '{}'::uuid[] else array[v_nid] end);
end $$;

-- ------------------------------------------------------------ reservation_arrived (from 20270103000100_reservations_functions.sql)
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
  perform private.res_event(v_res, (select auth.uid())::text, 'arrived',
    jsonb_build_object('order_opened', v_order.id is not null));
  perform private.res_notify(v_res, 'arrived');
  return private.res_result(v_res);
end $$;
