-- Spec 004 (reservations), task E1, part 2 of 3: availability, the writers and Realtime.
--
-- Every write to reservations, reservation_events and notifications is a security definer function
-- (search_path ''). Every function that writes a time, a table, a party or a status first takes the tenant's
-- advisory lock (private.res_lock, plan R3), then re-reads and decides; the exclusion constraint of the schema
-- migration is only the backstop.
--
-- PUBLIC functions (anon and authenticated; no login):
--   reservation_public_config(slug)                       settings the booking page needs
--   reservation_availability(slug, day, party)            times and reasons only (no table ids, no counts)
--   reservation_create_guest(slug, starts_at, party, name, phone, email, channel, note)
--                                                         the private token, once; status; notification ids
--   reservation_lookup(slug, token)                       allowed fields only
--   reservation_cancel_guest(slug, token)                 idempotent; refused after the start
--   A day without an opening-hours row has no availability rows (the page shows it as closed).
--   The first three and create need the plan feature `reservations`. Lookup and guest cancel do not: the link
--   keeps working after a downgrade or a demo plan switch (spec AC 7).
-- STAFF functions (authenticated; roles owner, manager, host, waiter, plus the feature; settings: owner, manager):
--   reservation_create, reservation_confirm, reservation_decline, reservation_assign_table, reservation_change,
--   reservation_arrived, reservation_no_show, reservation_cancel, reservation_update_settings (owner, manager),
--   reservation_get_settings, reservation_staff_availability, reservation_free_tables.
--   Writers return public.reservation_write_result: id, status, table_id, starts_at and the ids of the
--   notifications they queued (the Server Action hands those to `deliver` through after()).
--
-- ERROR CODES (`raise exception '<code>'` with SQLSTATE, a hint and a machine-readable detail):
--
--   message             SQLSTATE  meaning (detail)
--   forbidden           42501     no role on the tenant (also anon)
--   invalid_input       22023     detail: the field (name, phone, email, channel, note, party, starts_at, day,
--                                 reason, table_id, duration, min_lead, horizon_days, max_party, auto_confirm_max)
--   feature_not_in_plan PL001     the plan lacks `reservations` (private.plan_raise, spec 013)
--   not_found           RS001     unknown slug, token, reservation or table; the same answer for another
--                                 tenant's row and for a malformed token
--   booking_closed      RS002     reservation_settings.accepting is off (guests only)
--   slot_unavailable    RS003     detail: past | too_soon | closed | full
--   slot_taken          RS004     "That time was just taken": the exclusion constraint fired (23P01 is mapped
--                                 to this code by every writer; a direct insert still raises 23P01)
--   table_unavailable   RS005     detail: unknown | capacity | taken (staff picked a table that cannot take it)
--   table_occupied      RS006     arrived: the table has an open order (detail: the table label)
--   invalid_transition  RS007     the status does not allow it (detail: the current status)
--   limit_reached       RS008     detail phone | email: 2 future active bookings already hold this phone or email;
--                                 detail rate | requests: the tenant-wide abuse caps (60 online creates in the
--                                 last hour; 20 future online requests). Safety nets until the IP limit of #89
--   too_early           RS009     no_show before the start time plus 15 minutes
--   already_started     RS010     guest cancel after the start time

-- ============================================================ error helper
create function private.res_raise(p_code text, p_detail text default null) returns void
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
        else 'RS099' end,
      hint = case p_code
        when 'slot_taken' then 'That time was just taken'
        when 'booking_closed' then 'Online booking is closed, please call'
        when 'forbidden' then 'Not allowed for your role'
        when 'not_found' then 'Not found'
        else replace(p_code, '_', ' ') end,
      detail = coalesce(p_detail, '');
end $$;
revoke all on function private.res_raise(text, text) from public, anon, authenticated;

-- ============================================================ settings, lock, time helpers
-- The defaults are the column defaults of reservation_settings (a pgTAP test keeps them equal).
create function private.res_settings(p_tenant_id uuid) returns public.reservation_settings
language plpgsql stable set search_path = '' as $$
declare v public.reservation_settings;
begin
  select * into v from public.reservation_settings s where s.tenant_id = p_tenant_id;
  if not found then
    v.tenant_id := p_tenant_id;
    v.duration := 120;
    v.min_lead := 60;
    v.horizon_days := 14;
    v.max_party := 8;
    v.auto_confirm_max := 6;
    v.accepting := true;
  end if;
  return v;
end $$;
revoke all on function private.res_settings(uuid) from public, anon, authenticated;

-- Plan R3: one lock per tenant, held to the end of the transaction.
create function private.res_lock(p_tenant_id uuid) returns void
language sql set search_path = '' as $$
  select pg_advisory_xact_lock(hashtextextended('reservations:' || p_tenant_id::text, 0));
$$;
revoke all on function private.res_lock(uuid) from public, anon, authenticated;

-- A local wall-clock time as an instant. Null when the time does not exist (the spring change). When it happens
-- twice (the autumn change) the first occurrence is returned (spec AC 2). Only changes of one hour are handled.
create function private.res_local_to_utc(p_local timestamp, p_tz text) returns timestamptz
language plpgsql stable set search_path = '' as $$
declare v_u timestamptz := p_local at time zone p_tz;
begin
  if (v_u at time zone p_tz) <> p_local then return null; end if;
  if ((v_u - interval '1 hour') at time zone p_tz) = p_local then return v_u - interval '1 hour'; end if;
  return v_u;
end $$;
revoke all on function private.res_local_to_utc(timestamp, text) from public, anon, authenticated;

-- ============================================================ availability core
-- The slots of one service day for a party. A slot belongs to the opening-hours row it starts in (so with
-- 18:00-02:00, 00:30 is listed under the evening before). The grid is 15-minute wall-clock steps from the row's
-- opening time. `reason` is null when the slot is free, else the first that applies:
--   past      starts_at is before p_now (a slot at exactly p_now is 'too_soon' for guests, free for staff)
--   too_soon  starts_at is before p_now + min_lead (only when p_enforce_lead, i.e. for guests)
--   closed    the booking would end after the row's closing time, or the slot's local date is more than
--             horizon_days after today's local date
--   full      no table with seats >= party is free for [starts_at, starts_at + duration), or the party is larger
--             than the biggest table
-- A day without an opening-hours row has no rows (a past day is listed, every slot 'past'). Overlapping
-- opening rows on one weekday are not supported. A closing time inside the spring gap closes one hour earlier
-- (03:30 that does not exist = 02:30 before the change); one in the repeated autumn hour is the first
-- occurrence. p_exclude leaves one reservation out of the overlap test (rescheduling it).
-- p_now is a parameter so the DST cases can be tested; the public functions pass now().
create function private.res_slots(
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
  select coalesce(max(d.seats), 0) into v_biggest from public.dining_tables d where d.tenant_id = p_tenant_id;

  return query
  with hours as (
    select p_day + h.opens_at as l_open,
           case when h.closes_at <= h.opens_at then (p_day + 1) + h.closes_at else p_day + h.closes_at end as l_close
    from public.opening_hours h
    where h.tenant_id = p_tenant_id and h.weekday = v_weekday
  ), steps as (
    select g.l_start, h.l_close
    from hours h
    cross join lateral (
      select h.l_open + n * interval '15 minutes' as l_start from generate_series(0, 95) n
    ) g
    where g.l_start < h.l_close
  ), slots as (
    select distinct on (u.s_utc) u.s_utc, u.c_utc
    from (
      select private.res_local_to_utc(st.l_start, v_tz) as s_utc,
             coalesce(private.res_local_to_utc(st.l_close, v_tz), (st.l_close at time zone v_tz) - interval '1 hour') as c_utc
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
        where d.tenant_id = p_tenant_id and d.seats >= p_party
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
revoke all on function private.res_slots(uuid, date, int, timestamptz, boolean, uuid) from public, anon, authenticated;

-- The reason a given start cannot be booked, or null when it can. A start that is not on any service day's
-- grid is 'closed'. Both candidate service days (the local date and the day before, for after-midnight slots)
-- are searched and the free reading wins.
create function private.res_slot_reason(
  p_tenant_id uuid, p_starts_at timestamptz, p_party int, p_now timestamptz, p_enforce_lead boolean,
  p_exclude uuid default null)
returns text language plpgsql stable set search_path = '' as $$
declare
  v_tz text;
  v_local date;
  v_reason text;
begin
  if p_starts_at < p_now then return 'past'; end if;
  select t.timezone into v_tz from public.tenants t where t.id = p_tenant_id;
  v_local := (p_starts_at at time zone v_tz)::date;
  select s.reason into v_reason
  from (
    select * from private.res_slots(p_tenant_id, v_local, p_party, p_now, p_enforce_lead, p_exclude)
    union all
    select * from private.res_slots(p_tenant_id, v_local - 1, p_party, p_now, p_enforce_lead, p_exclude)
  ) s
  where s.starts_at = p_starts_at
  order by (s.reason is not null)
  limit 1;
  if not found then return 'closed'; end if;
  return v_reason;
end $$;
revoke all on function private.res_slot_reason(uuid, timestamptz, int, timestamptz, boolean, uuid) from public, anon, authenticated;

-- Smallest table (seats, then the lowest id) with seats >= party and no booked/seated overlap. Null when none.
create function private.res_pick_table(
  p_tenant_id uuid, p_starts timestamptz, p_ends timestamptz, p_party int, p_exclude uuid default null)
returns uuid language sql stable set search_path = '' as $$
  select d.id
  from public.dining_tables d
  where d.tenant_id = p_tenant_id and d.seats >= p_party
    and not exists (
      select 1 from public.reservations r
      where r.tenant_id = p_tenant_id and r.table_id = d.id and r.status in ('booked', 'seated')
        and r.id is distinct from p_exclude
        and tstzrange(r.starts_at, r.ends_at) && tstzrange(p_starts, p_ends))
  order by d.seats, d.id
  limit 1;
$$;
revoke all on function private.res_pick_table(uuid, timestamptz, timestamptz, int, uuid) from public, anon, authenticated;

-- A table chosen by staff: it exists in the tenant, it fits, and it is free for the range.
create function private.res_check_table(
  p_tenant_id uuid, p_table_id uuid, p_starts timestamptz, p_ends timestamptz, p_party int, p_exclude uuid default null)
returns void language plpgsql stable set search_path = '' as $$
declare v_seats int;
begin
  select d.seats into v_seats from public.dining_tables d where d.id = p_table_id and d.tenant_id = p_tenant_id;
  if not found then perform private.res_raise('table_unavailable', 'unknown'); end if;
  if v_seats < p_party then perform private.res_raise('table_unavailable', 'capacity'); end if;
  if exists (
    select 1 from public.reservations r
    where r.tenant_id = p_tenant_id and r.table_id = p_table_id and r.status in ('booked', 'seated')
      and r.id is distinct from p_exclude
      and tstzrange(r.starts_at, r.ends_at) && tstzrange(p_starts, p_ends)) then
    perform private.res_raise('table_unavailable', 'taken');
  end if;
end $$;
revoke all on function private.res_check_table(uuid, uuid, timestamptz, timestamptz, int, uuid) from public, anon, authenticated;

-- ============================================================ events, outbox, Realtime
create function private.res_event(p_res public.reservations, p_actor text, p_action text, p_details jsonb default '{}')
returns void language sql set search_path = '' as $$
  insert into public.reservation_events (tenant_id, reservation_id, actor, action, details)
  values (p_res.tenant_id, p_res.id, p_actor, p_action, coalesce(p_details, '{}'::jsonb));
$$;
revoke all on function private.res_event(public.reservations, text, text, jsonb) from public, anon, authenticated;

-- One outbox row for the guest, on the channel the guest chose. Returns its id.
create function private.res_enqueue(p_res public.reservations, p_template text, p_params jsonb default '{}')
returns uuid language sql set search_path = '' as $$
  insert into public.notifications (tenant_id, reservation_id, channel, recipient, template, params)
  values (p_res.tenant_id, p_res.id, p_res.notify_channel,
          case p_res.notify_channel when 'email' then p_res.email else p_res.phone end,
          p_template, coalesce(p_params, '{}'::jsonb))
  returning id;
$$;
revoke all on function private.res_enqueue(public.reservations, text, jsonb) from public, anon, authenticated;

-- Realtime on tenant:<id>:reservations. The payload never carries the name, phone, email or note: clients
-- refetch. realtime.send is not security definer, so every caller of this function is.
create function private.res_notify(p_res public.reservations, p_action text) returns void
language plpgsql set search_path = '' as $$
begin
  perform realtime.send(
    jsonb_build_object('id', p_res.id, 'action', p_action, 'status', p_res.status,
                       'starts_at', p_res.starts_at, 'table_id', p_res.table_id),
    'reservation', 'tenant:' || p_res.tenant_id::text || ':reservations', true);
end $$;
revoke all on function private.res_notify(public.reservations, text) from public, anon, authenticated;

-- ============================================================ result type of the staff writers
create type public.reservation_write_result as (
  id uuid,
  status text,
  table_id uuid,
  starts_at timestamptz,
  notification_ids uuid[]
);

create function private.res_result(p_res public.reservations, p_notification_ids uuid[] default '{}')
returns public.reservation_write_result language sql immutable set search_path = '' as $$
  select row(p_res.id, p_res.status, p_res.table_id, p_res.starts_at, coalesce(p_notification_ids, '{}'::uuid[]))::public.reservation_write_result;
$$;
revoke all on function private.res_result(public.reservations, uuid[]) from public, anon, authenticated;

-- Staff guard: role first, then the plan feature (a non-member never learns about the plan).
create function private.res_staff(p_tenant_id uuid) returns void
language plpgsql set search_path = '' as $$
begin
  perform private.pos_require_role(p_tenant_id, array['owner','manager','host','waiter']::public.tenant_role[], 'reservations');
end $$;
revoke all on function private.res_staff(uuid) from public, anon, authenticated;

-- A reservation of the tenant, locked. A foreign tenant's id is not_found.
create function private.res_load(p_tenant_id uuid, p_id uuid) returns public.reservations
language plpgsql set search_path = '' as $$
declare v public.reservations;
begin
  select * into v from public.reservations r where r.id = p_id and r.tenant_id = p_tenant_id for update;
  if not found then perform private.res_raise('not_found'); end if;
  return v;
end $$;
revoke all on function private.res_load(uuid, uuid) from public, anon, authenticated;

-- ============================================================ create (guest and staff share the core)
-- Guest: the plan feature, accepting, party <= max_party, the 2-active limit per phone and email, min_lead, and
-- auto_confirm_max decides booked or requested. Staff: always booked with a table (auto_confirm_max overridden),
-- no min_lead, horizon and opening rules still apply, capacity never. A guest create queues one message.
create function private.res_create(
  p_tenant_id uuid, p_guest boolean, p_starts_at timestamptz, p_party int, p_name text, p_phone text,
  p_email text, p_channel text, p_note text, p_table_id uuid,
  out o_res public.reservations, out o_token text, out o_notification_ids uuid[])
language plpgsql set search_path = '' as $$
declare
  v_name text := btrim(coalesce(p_name, ''));
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_email text := nullif(lower(btrim(coalesce(p_email, ''))), '');
  v_phone text;
  v_country text;
  v_set public.reservation_settings;
  v_reason text;
  v_ends timestamptz;
  v_status text;
  v_table uuid;
  v_actor text;
begin
  if p_starts_at is null then perform private.res_raise('invalid_input', 'starts_at'); end if;
  if length(v_name) not between 1 and 60 or v_name ~ '[[:cntrl:]]' then perform private.res_raise('invalid_input', 'name'); end if;
  if v_note is not null and (length(v_note) > 300 or translate(v_note, E'\n\r\t', '') ~ '[[:cntrl:]]') then
    perform private.res_raise('invalid_input', 'note');
  end if;
  if p_channel is null or p_channel not in ('email', 'phone') then perform private.res_raise('invalid_input', 'channel'); end if;
  if v_email is not null and (length(v_email) > 254 or v_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$') then
    perform private.res_raise('invalid_input', 'email');
  end if;
  if p_channel = 'email' and v_email is null then perform private.res_raise('invalid_input', 'email'); end if;
  if p_party is null or p_party not between 1 and 99 then perform private.res_raise('invalid_input', 'party'); end if;
  select t.country into v_country from public.tenants t where t.id = p_tenant_id;
  v_phone := private.normalize_phone(p_phone, v_country);
  if v_phone is null then perform private.res_raise('invalid_input', 'phone'); end if;

  perform private.res_lock(p_tenant_id);
  v_set := private.res_settings(p_tenant_id);

  if p_guest then
    if not v_set.accepting then perform private.res_raise('booking_closed'); end if;
    if p_party > v_set.max_party then perform private.res_raise('invalid_input', 'party'); end if;
    -- at most 2 future active bookings per phone and per email (spec AC 8)
    if (select count(*) from public.reservations r
        where r.tenant_id = p_tenant_id and r.phone = v_phone and r.status in ('requested', 'booked')
          and r.starts_at > now()) >= 2 then
      perform private.res_raise('limit_reached', 'phone');
    end if;
    if v_email is not null and (select count(*) from public.reservations r
        where r.tenant_id = p_tenant_id and r.email = v_email and r.status in ('requested', 'booked')
          and r.starts_at > now()) >= 2 then
      perform private.res_raise('limit_reached', 'email');
    end if;
  end if;

  if p_guest then
    -- tenant-wide safety nets for the public function (anyone with the anon key can call it directly)
    if (select count(*) from public.reservations r
        where r.tenant_id = p_tenant_id and r.source = 'online' and r.created_at > now() - interval '1 hour') >= 60 then
      perform private.res_raise('limit_reached', 'rate');
    end if;
    if p_party > v_set.auto_confirm_max and (select count(*) from public.reservations r
        where r.tenant_id = p_tenant_id and r.source = 'online' and r.status = 'requested'
          and r.starts_at > now()) >= 20 then
      perform private.res_raise('limit_reached', 'requests');
    end if;
  end if;

  v_reason := private.res_slot_reason(p_tenant_id, p_starts_at, p_party, now(), p_guest);
  if v_reason is not null then perform private.res_raise('slot_unavailable', v_reason); end if;
  v_ends := p_starts_at + make_interval(mins => v_set.duration);

  v_status := case when p_guest and p_party > v_set.auto_confirm_max then 'requested' else 'booked' end;
  if v_status = 'booked' then
    if p_table_id is not null and not p_guest then
      perform private.res_check_table(p_tenant_id, p_table_id, p_starts_at, v_ends, p_party);
      v_table := p_table_id;
    else
      v_table := private.res_pick_table(p_tenant_id, p_starts_at, v_ends, p_party);
      if v_table is null then perform private.res_raise('slot_unavailable', 'full'); end if;
    end if;
  end if;

  o_token := encode(extensions.gen_random_bytes(16), 'hex');
  v_actor := case when p_guest then 'guest' else (select auth.uid())::text end;
  begin
    insert into public.reservations (tenant_id, starts_at, ends_at, party, name, phone, email, notify_channel, note,
      status, table_id, source, manage_token_hash, created_by)
    values (p_tenant_id, p_starts_at, v_ends, p_party, v_name, v_phone, v_email, p_channel, v_note,
      v_status, v_table, case when p_guest then 'online' else 'staff' end,
      extensions.digest(o_token, 'sha256'), case when p_guest then null else (select auth.uid()) end)
    returning * into o_res;
  exception when exclusion_violation then
    perform private.res_raise('slot_taken');
  end;

  perform private.res_event(o_res, v_actor, 'created',
    jsonb_build_object('source', o_res.source, 'status', o_res.status, 'party', o_res.party));
  o_notification_ids := '{}';
  if p_guest then
    o_notification_ids := array[private.res_enqueue(o_res,
      case o_res.status when 'booked' then 'reservation_confirmed' else 'reservation_requested' end)];
  end if;
  perform private.res_notify(o_res, 'created');
end $$;
revoke all on function private.res_create(uuid, boolean, timestamptz, int, text, text, text, text, text, uuid)
  from public, anon, authenticated;

-- ============================================================ public functions
-- The tenant of a public call: unknown slug is not_found; the feature is checked unless p_need_feature is false.
create function private.res_public_tenant(p_slug text, p_need_feature boolean) returns uuid
language plpgsql stable set search_path = '' as $$
declare v_id uuid;
begin
  select t.id into v_id from public.tenants t where t.slug = p_slug;
  if not found then perform private.res_raise('not_found'); end if;
  if p_need_feature and not private.tenant_has_feature(v_id, 'reservations') then
    perform private.plan_raise('feature_not_in_plan', 'reservations');
  end if;
  return v_id;
end $$;
revoke all on function private.res_public_tenant(text, boolean) from public, anon, authenticated;

create function public.reservation_public_config(p_slug text)
returns table (accepting boolean, max_party int, biggest_table int, horizon_days int, duration int, country text)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_id uuid := private.res_public_tenant(p_slug, true);
  v_set public.reservation_settings := private.res_settings(v_id);
begin
  return query
  select v_set.accepting, v_set.max_party,
         (select coalesce(max(d.seats), 0)::int from public.dining_tables d where d.tenant_id = v_id),
         v_set.horizon_days, v_set.duration,
         (select t.country from public.tenants t where t.id = v_id);
end $$;

create function public.reservation_availability(p_slug text, p_day date, p_party int)
returns table (starts_at timestamptz, local_time text, available boolean, reason text)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_id uuid := private.res_public_tenant(p_slug, true);
  v_set public.reservation_settings := private.res_settings(v_id);
  v_tz text;
begin
  if p_day is null or p_day not between date '2000-01-01' and date '2100-01-01' then
    perform private.res_raise('invalid_input', 'day');
  end if;
  if p_party is null or p_party not between 1 and v_set.max_party then perform private.res_raise('invalid_input', 'party'); end if;
  if not v_set.accepting then perform private.res_raise('booking_closed'); end if;
  select t.timezone into v_tz from public.tenants t where t.id = v_id;
  return query
  select s.starts_at, to_char(s.starts_at at time zone v_tz, 'HH24:MI'), s.reason is null, s.reason
  from private.res_slots(v_id, p_day, p_party, now(), true) s
  order by s.starts_at;
end $$;

create function public.reservation_create_guest(
  p_slug text, p_starts_at timestamptz, p_party int, p_name text, p_phone text, p_email text, p_channel text,
  p_note text)
returns table (token text, status text, starts_at timestamptz, notification_ids uuid[])
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid := private.res_public_tenant(p_slug, true);
  c record;
begin
  select * into c from private.res_create(v_id, true, p_starts_at, p_party, p_name, p_phone, p_email, p_channel, p_note, null);
  return query select c.o_token, (c.o_res).status, (c.o_res).starts_at, c.o_notification_ids;
end $$;

-- Allowed fields only: never the guest's phone, email, note, nor any id. Unknown slug, malformed token, unknown
-- token and another tenant's token are all the same not_found. No plan check (the link outlives a downgrade).
-- ends_at is the one field beyond the spec's list (the .ics file needs the end of the booking).
create function public.reservation_lookup(p_slug text, p_token text)
returns table (starts_at timestamptz, ends_at timestamptz, party int, first_name text, status text,
               restaurant_name text, restaurant_phone text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if p_slug is null or p_token is null or p_token !~ '^[0-9a-f]{32}$' then perform private.res_raise('not_found'); end if;
  return query
  select r.starts_at, r.ends_at, r.party, split_part(r.name, ' ', 1), r.status, t.name, t.phone
  from public.reservations r
  join public.tenants t on t.id = r.tenant_id
  where t.slug = p_slug and r.manage_token_hash = extensions.digest(p_token, 'sha256');
  if not found then perform private.res_raise('not_found'); end if;
end $$;

-- Idempotent: a cancelled booking answers 'cancelled' again. Refused after the start time. No plan check.
create function public.reservation_cancel_guest(p_slug text, p_token text) returns text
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

  update public.reservations r set status = 'cancelled' where r.id = v_res.id returning * into v_res;
  perform private.res_event(v_res, 'guest', 'cancelled', '{}');
  perform private.res_notify(v_res, 'cancelled');
  return 'cancelled';
end $$;

-- ============================================================ staff functions
create function public.reservation_get_settings(p_tenant_id uuid) returns public.reservation_settings
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.res_staff(p_tenant_id);
  return private.res_settings(p_tenant_id);
end $$;

create function public.reservation_update_settings(
  p_tenant_id uuid, p_duration int, p_min_lead int, p_horizon_days int, p_max_party int, p_auto_confirm_max int,
  p_accepting boolean)
returns public.reservation_settings
language plpgsql security definer set search_path = '' as $$
declare v public.reservation_settings;
begin
  perform private.pos_require_role(p_tenant_id, array['owner','manager']::public.tenant_role[], 'reservations');
  if p_duration is null or p_duration not between 30 and 300 then perform private.res_raise('invalid_input', 'duration'); end if;
  if p_min_lead is null or p_min_lead not between 0 and 2880 then perform private.res_raise('invalid_input', 'min_lead'); end if;
  if p_horizon_days is null or p_horizon_days not between 1 and 60 then perform private.res_raise('invalid_input', 'horizon_days'); end if;
  if p_max_party is null or p_max_party not between 1 and 50 then perform private.res_raise('invalid_input', 'max_party'); end if;
  if p_auto_confirm_max is null or p_auto_confirm_max not between 0 and 50 then perform private.res_raise('invalid_input', 'auto_confirm_max'); end if;
  if p_accepting is null then perform private.res_raise('invalid_input', 'accepting'); end if;

  perform private.res_lock(p_tenant_id);
  insert into public.reservation_settings as s (tenant_id, duration, min_lead, horizon_days, max_party, auto_confirm_max, accepting)
  values (p_tenant_id, p_duration, p_min_lead, p_horizon_days, p_max_party, p_auto_confirm_max, p_accepting)
  on conflict (tenant_id) do update set duration = excluded.duration, min_lead = excluded.min_lead,
    horizon_days = excluded.horizon_days, max_party = excluded.max_party,
    auto_confirm_max = excluded.auto_confirm_max, accepting = excluded.accepting
  returning * into v;
  return v;
end $$;

-- Times of a day for staff: the guest rules without min_lead and without the accepting switch, any party up to 99.
-- p_exclude_id leaves one booking out (rescheduling it).
create function public.reservation_staff_availability(p_tenant_id uuid, p_day date, p_party int, p_exclude_id uuid default null)
returns table (starts_at timestamptz, local_time text, available boolean, reason text)
language plpgsql stable security definer set search_path = '' as $$
declare v_tz text;
begin
  perform private.res_staff(p_tenant_id);
  if p_day is null or p_day not between date '2000-01-01' and date '2100-01-01' then
    perform private.res_raise('invalid_input', 'day');
  end if;
  if p_party is null or p_party not between 1 and 99 then perform private.res_raise('invalid_input', 'party'); end if;
  select t.timezone into v_tz from public.tenants t where t.id = p_tenant_id;
  return query
  select s.starts_at, to_char(s.starts_at at time zone v_tz, 'HH24:MI'), s.reason is null, s.reason
  from private.res_slots(p_tenant_id, p_day, p_party, now(), false, p_exclude_id) s
  order by s.starts_at;
end $$;

-- Tables that fit the party and are free for [starts_at, starts_at + duration), smallest first.
create function public.reservation_free_tables(p_tenant_id uuid, p_starts_at timestamptz, p_party int, p_exclude_id uuid default null)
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
  where d.tenant_id = p_tenant_id and d.seats >= p_party
    and not exists (
      select 1 from public.reservations r
      where r.tenant_id = p_tenant_id and r.table_id = d.id and r.status in ('booked', 'seated')
        and r.id is distinct from p_exclude_id
        and tstzrange(r.starts_at, r.ends_at) && tstzrange(p_starts_at, v_ends))
  order by d.seats, d.id;
end $$;

create function public.reservation_create(
  p_tenant_id uuid, p_starts_at timestamptz, p_party int, p_name text, p_phone text, p_email text, p_channel text,
  p_note text, p_table_id uuid default null)
returns public.reservation_write_result
language plpgsql security definer set search_path = '' as $$
declare c record;
begin
  perform private.res_staff(p_tenant_id);
  select * into c from private.res_create(p_tenant_id, false, p_starts_at, p_party, p_name, p_phone, p_email, p_channel, p_note, p_table_id);
  return private.res_result(c.o_res, c.o_notification_ids);
end $$;

create function public.reservation_confirm(p_tenant_id uuid, p_id uuid, p_table_id uuid default null)
returns public.reservation_write_result
language plpgsql security definer set search_path = '' as $$
declare
  v_res public.reservations;
  v_reason text;
  v_ends timestamptz;
  v_table uuid;
  v_nid uuid;
begin
  perform private.res_staff(p_tenant_id);
  perform private.res_lock(p_tenant_id);
  v_res := private.res_load(p_tenant_id, p_id);
  if v_res.status <> 'requested' then perform private.res_raise('invalid_transition', v_res.status); end if;

  v_reason := private.res_slot_reason(p_tenant_id, v_res.starts_at, v_res.party, now(), false);
  if v_reason is not null then perform private.res_raise('slot_unavailable', v_reason); end if;
  v_ends := v_res.starts_at + make_interval(mins => (private.res_settings(p_tenant_id)).duration);
  if p_table_id is not null then
    perform private.res_check_table(p_tenant_id, p_table_id, v_res.starts_at, v_ends, v_res.party);
    v_table := p_table_id;
  else
    v_table := private.res_pick_table(p_tenant_id, v_res.starts_at, v_ends, v_res.party);
    if v_table is null then perform private.res_raise('slot_unavailable', 'full'); end if;
  end if;

  begin
    update public.reservations r set status = 'booked', table_id = v_table, ends_at = v_ends
    where r.id = v_res.id returning * into v_res;
  exception when exclusion_violation then
    perform private.res_raise('slot_taken');
  end;
  perform private.res_event(v_res, (select auth.uid())::text, 'confirmed', jsonb_build_object('table_id', v_table));
  v_nid := private.res_enqueue(v_res, 'reservation_confirmed');
  perform private.res_notify(v_res, 'confirmed');
  return private.res_result(v_res, array[v_nid]);
end $$;

create function public.reservation_decline(p_tenant_id uuid, p_id uuid, p_reason text)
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

  update public.reservations r set status = 'declined' where r.id = v_res.id returning * into v_res;
  perform private.res_event(v_res, (select auth.uid())::text, 'declined', jsonb_build_object('reason', v_reason));
  v_nid := private.res_enqueue(v_res, 'reservation_declined', jsonb_build_object('reason', v_reason));
  perform private.res_notify(v_res, 'declined');
  return private.res_result(v_res, array[v_nid]);
end $$;

-- Change the table of a booked reservation. Only a table that fits and is free for the range. The same table is
-- a no-op (no event, no message).
create function public.reservation_assign_table(p_tenant_id uuid, p_id uuid, p_table_id uuid)
returns public.reservation_write_result
language plpgsql security definer set search_path = '' as $$
declare
  v_res public.reservations;
  v_old uuid;
  v_nid uuid;
begin
  perform private.res_staff(p_tenant_id);
  if p_table_id is null then perform private.res_raise('invalid_input', 'table_id'); end if;
  perform private.res_lock(p_tenant_id);
  v_res := private.res_load(p_tenant_id, p_id);
  if v_res.status <> 'booked' then perform private.res_raise('invalid_transition', v_res.status); end if;
  if v_res.table_id = p_table_id then return private.res_result(v_res); end if;

  perform private.res_check_table(p_tenant_id, p_table_id, v_res.starts_at, v_res.ends_at, v_res.party, v_res.id);
  v_old := v_res.table_id;
  begin
    update public.reservations r set table_id = p_table_id where r.id = v_res.id returning * into v_res;
  exception when exclusion_violation then
    perform private.res_raise('slot_taken');
  end;
  perform private.res_event(v_res, (select auth.uid())::text, 'table_assigned',
    jsonb_build_object('from_table_id', v_old, 'to_table_id', p_table_id));
  v_nid := private.res_enqueue(v_res, 'reservation_changed', jsonb_build_object('change', 'table'));
  perform private.res_notify(v_res, 'table_assigned');
  return private.res_result(v_res, array[v_nid]);
end $$;

-- Change the time and/or party of a requested or booked reservation (null keeps the value). Availability is
-- checked again with this booking left out; a booked one keeps its table when it still fits and is free, else
-- takes the smallest free fit. A changed time queues a message.
create function public.reservation_change(p_tenant_id uuid, p_id uuid, p_starts_at timestamptz default null, p_party int default null)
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
    if exists (select 1 from public.dining_tables d where d.id = v_res.table_id and d.tenant_id = p_tenant_id and d.seats >= v_party)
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

-- Arrived: the booking becomes seated. A table with an open order refuses (table_occupied, detail: its label):
-- the party is never attached to the previous guests' order. owner, manager and waiter also open the order
-- through pos_open_order (the same transaction); a host only seats the booking. Idempotent when seated.
create function public.reservation_arrived(p_tenant_id uuid, p_id uuid)
returns public.reservation_write_result
language plpgsql security definer set search_path = '' as $$
declare
  v_res public.reservations;
  v_label text;
  v_order public.orders;
begin
  perform private.res_staff(p_tenant_id);
  perform private.res_lock(p_tenant_id);
  v_res := private.res_load(p_tenant_id, p_id);
  if v_res.status = 'seated' then return private.res_result(v_res); end if;
  if v_res.status <> 'booked' then perform private.res_raise('invalid_transition', v_res.status); end if;

  select d.label into v_label from public.dining_tables d where d.id = v_res.table_id and d.tenant_id = p_tenant_id;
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

-- No-show: only from the start time plus 15 minutes. Idempotent when already no_show.
create function public.reservation_no_show(p_tenant_id uuid, p_id uuid)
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

  update public.reservations r set status = 'no_show' where r.id = v_res.id returning * into v_res;
  perform private.res_event(v_res, (select auth.uid())::text, 'no_show', '{}');
  perform private.res_notify(v_res, 'no_show');
  return private.res_result(v_res);
end $$;

-- Staff cancel of a requested or booked reservation; the reason is required and is sent to the guest.
-- Idempotent when cancelled (no second message).
create function public.reservation_cancel(p_tenant_id uuid, p_id uuid, p_reason text)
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

  update public.reservations r set status = 'cancelled' where r.id = v_res.id returning * into v_res;
  perform private.res_event(v_res, (select auth.uid())::text, 'cancelled', jsonb_build_object('reason', v_reason));
  v_nid := private.res_enqueue(v_res, 'reservation_cancelled', jsonb_build_object('reason', v_reason));
  perform private.res_notify(v_res, 'cancelled');
  return private.res_result(v_res, array[v_nid]);
end $$;

-- ============================================================ execute privileges
-- Supabase gives new functions to every role; start from nothing, then grant.
do $$
declare r record;
begin
  for r in select p.oid::regprocedure as sig from pg_proc p
           where p.pronamespace = 'public'::regnamespace and p.proname like 'reservation\_%'
  loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', r.sig);
  end loop;
  for r in select p.oid::regprocedure as sig from pg_proc p
           where p.pronamespace = 'public'::regnamespace
             and p.proname in ('reservation_public_config', 'reservation_availability', 'reservation_create_guest',
                               'reservation_lookup', 'reservation_cancel_guest')
  loop
    execute format('grant execute on function %s to anon, authenticated', r.sig);
  end loop;
  for r in select p.oid::regprocedure as sig from pg_proc p
           where p.pronamespace = 'public'::regnamespace
             and p.proname in ('reservation_create', 'reservation_confirm', 'reservation_decline',
                               'reservation_assign_table', 'reservation_change', 'reservation_arrived',
                               'reservation_no_show', 'reservation_cancel', 'reservation_update_settings',
                               'reservation_get_settings', 'reservation_staff_availability', 'reservation_free_tables')
  loop
    execute format('grant execute on function %s to authenticated', r.sig);
  end loop;
end $$;

-- ============================================================ Realtime channel policy
-- :orders needs pos or kds, :plan every member (spec 013), :reservations the four roles plus the feature.
drop policy tenant_channel_read on realtime.messages;
create policy tenant_channel_read on realtime.messages for select to authenticated
using (
  extension = 'broadcast'
  and topic = (select realtime.topic())
  and case
    when (select realtime.topic()) ~ '^tenant:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}:orders$'
      then private.is_member(substring((select realtime.topic()) from 8 for 36)::uuid)
        and ((select private.tenant_has_feature(substring((select realtime.topic()) from 8 for 36)::uuid, 'pos'))
          or (select private.tenant_has_feature(substring((select realtime.topic()) from 8 for 36)::uuid, 'kds')))
    when (select realtime.topic()) ~ '^tenant:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}:plan$'
      then private.is_member(substring((select realtime.topic()) from 8 for 36)::uuid)
    when (select realtime.topic()) ~ '^tenant:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}:reservations$'
      then private.has_role(substring((select realtime.topic()) from 8 for 36)::uuid,
             array['owner','manager','host','waiter']::public.tenant_role[])
        and (select private.tenant_has_feature(substring((select realtime.topic()) from 8 for 36)::uuid, 'reservations'))
    else false
  end
);
