-- Spec 005 (queue), task Q1, part 2 of 3: the readers, the writers and Realtime.
--
-- Every write to queue_entries, queue_entry_secrets, queue_events and notifications (queue rows) is a security
-- definer function (search_path ''). Every writer first takes the tenant's queue lock, persists the lazy expiry
-- (spec AC 12), then re-reads and decides. Every public reader is `stable` (it cannot write).
--
-- LOCK ORDER (global rule, spec AC 11, plan U2). A transaction that needs more than one of these takes them in
-- this order, and never goes back:
--   1. the queue lock         private.qu_lock(tenant)       hashtextextended('queue:' || tenant_id, 0)
--   2. the reservations lock  private.res_lock(tenant)      hashtextextended('reservations:' || tenant_id, 0)
--   3. the order-counter lock inside public.pos_open_order  (a row lock on private.order_counters)
-- Only queue_seat needs all three (it checks the table against reservations and opens the order). The spec 004
-- writers take 2 then 3 and never 1, and the other queue writers take only 1, so there is no cycle. A pgTAP test
-- keeps the order in the function text; the concurrency run is documented in supabase/tests/016_queue.test.sql.
--
-- PUBLIC functions (anon and authenticated; no login):
--   queue_status(slug)                     groups waiting, accepting, max_party, open_now          feature queue
--   queue_areas(slug)                      id and name of each area, for the preference select     feature queue
--   queue_eta_inputs(slug)                 server_now, avg_turn_minutes, tables (capacity, area_id, free_at),
--                                          entries (party, area_id, position): no names, phones or ids  feature queue
--   queue_live(slug, token)                the guest's own entry; the same not_found for every miss       no feature
--   queue_screen(slug)                     called entries and the next 5: first word of the name <= 12 chars  feature queue
--   queue_join(slug, name, party, phone, area_id)       the token once; status; joined_at                feature queue
--   queue_leave(slug, token)               idempotent                                                     no feature
--   queue_subscribe_push(slug, token, endpoint, p256dh, auth)   allowlist and key checks (AC 9)          no feature
--   The estimate is never computed or returned by SQL (spec AC 1): apps/web/lib/domain/queue/eta.ts.
-- STAFF functions (authenticated; roles owner, manager, host, waiter plus the feature; settings: owner, manager):
--   queue_staff_list, queue_free_tables, queue_get_settings, queue_update_settings (owner, manager),
--   queue_add_walk_in, queue_call, queue_seat, queue_no_show, queue_remove, queue_move.
--   Writers return public.queue_write_result (id, status, table_id, notification_ids) or, for the walk-in,
--   public.queue_add_result (id, status, token): the private token of a walk-in is returned once so that staff can
--   show its QR code.
-- SERVICE ROLE: queue_clear_push_subscription(entry_id), for `deliver` after a 404 or 410.
--
-- ERROR CODES (`raise exception '<code>'` with SQLSTATE, a hint and a machine-readable detail):
--
--   message              SQLSTATE  meaning (detail)
--   forbidden            42501     no role on the tenant (also anon)
--   invalid_input        22023     detail: the field (name, party, phone, area_id, table_id, reason, direction,
--                                  max_waiting, max_party, avg_turn_minutes, call_timeout_minutes, accepting, token)
--   feature_not_in_plan  PL001     the plan lacks `queue` (private.plan_raise, spec 013)
--   not_found            QU001     unknown slug, token, entry; the same answer for another tenant's row and for a
--                                  malformed token
--   queue_closed         QU002     detail: not_accepting | hours (joining only)
--   queue_full           QU003     max_waiting entries are waiting ("The queue is full, please ask at the door")
--   limit_reached        QU004     detail: phone (one active entry per phone) | rate (60 online joins per hour)
--   invalid_transition   QU005     the status does not allow it (detail: the current status)
--   table_unavailable    QU006     detail: unknown | capacity
--   table_occupied       QU007     seat: the table has an open order or a seated booking (detail: the table label)
--   too_early            QU008     no_show before call_timeout_minutes, without confirmation
--   invalid_subscription QU009     detail: endpoint | p256dh | auth

-- ============================================================ error helper
create function private.qu_raise(p_code text, p_detail text default null) returns void
language plpgsql set search_path = '' as $$
begin
  raise exception '%', p_code
    using errcode = case p_code
        when 'forbidden' then '42501'
        when 'invalid_input' then '22023'
        when 'not_found' then 'QU001'
        when 'queue_closed' then 'QU002'
        when 'queue_full' then 'QU003'
        when 'limit_reached' then 'QU004'
        when 'invalid_transition' then 'QU005'
        when 'table_unavailable' then 'QU006'
        when 'table_occupied' then 'QU007'
        when 'too_early' then 'QU008'
        when 'invalid_subscription' then 'QU009'
        else 'QU099' end,
      hint = case p_code
        when 'queue_full' then 'The queue is full, please ask at the door'
        when 'queue_closed' then 'The queue is closed'
        when 'forbidden' then 'Not allowed for your role'
        when 'not_found' then 'Not found'
        else replace(p_code, '_', ' ') end,
      detail = coalesce(p_detail, '');
end $$;
revoke all on function private.qu_raise(text, text) from public, anon, authenticated;

-- ============================================================ settings, lock, guards
-- The defaults are the column defaults of queue_settings (a pgTAP test keeps them equal).
create function private.qu_settings(p_tenant_id uuid) returns public.queue_settings
language plpgsql stable set search_path = '' as $$
declare v public.queue_settings;
begin
  select * into v from public.queue_settings s where s.tenant_id = p_tenant_id;
  if not found then
    v.tenant_id := p_tenant_id;
    v.accepting := true;
    v.max_waiting := 30;
    v.max_party := 8;
    v.avg_turn_minutes := 60;
    v.call_timeout_minutes := 10;
    v.created_at := now();
    v.updated_at := now();
  end if;
  return v;
end $$;
revoke all on function private.qu_settings(uuid) from public, anon, authenticated;

-- Lock 1 of the order above, held to the end of the transaction.
create function private.qu_lock(p_tenant_id uuid) returns void
language sql set search_path = '' as $$
  select pg_advisory_xact_lock(hashtextextended('queue:' || p_tenant_id::text, 0));
$$;
revoke all on function private.qu_lock(uuid) from public, anon, authenticated;

-- Staff guard: role first, then the plan feature (a non-member never learns about the plan).
create function private.qu_staff(p_tenant_id uuid, p_roles public.tenant_role[] default null) returns void
language plpgsql set search_path = '' as $$
begin
  perform private.pos_require_role(p_tenant_id,
    coalesce(p_roles, array['owner','manager','host','waiter']::public.tenant_role[]), 'queue');
end $$;
revoke all on function private.qu_staff(uuid, public.tenant_role[]) from public, anon, authenticated;

-- The tenant of a public call: unknown slug is not_found; the feature is checked unless p_need_feature is false.
create function private.qu_public_tenant(p_slug text, p_need_feature boolean) returns uuid
language plpgsql stable set search_path = '' as $$
declare v_id uuid;
begin
  select t.id into v_id from public.tenants t where t.slug = p_slug;
  if not found then perform private.qu_raise('not_found'); end if;
  if p_need_feature and not private.tenant_has_feature(v_id, 'queue') then
    perform private.plan_raise('feature_not_in_plan', 'queue');
  end if;
  return v_id;
end $$;
revoke all on function private.qu_public_tenant(text, boolean) from public, anon, authenticated;

-- ============================================================ service day
-- The end of the opening-hours row that contains p_at, or null when p_at is outside every row (spec 004 AC 2: an
-- entry belongs to the row it joined in, so 18:00-02:00 ends at 02:00 the next day). Both candidate rows (the
-- local date and the day before) are searched, the latest end wins. A closing time inside the spring gap is one
-- hour earlier, like private.res_slots.
create function private.qu_service_end(p_tenant_id uuid, p_at timestamptz) returns timestamptz
language plpgsql stable set search_path = '' as $$
declare
  v_tz text;
  v_day date;
  v_end timestamptz;
begin
  select t.timezone into v_tz from public.tenants t where t.id = p_tenant_id;
  if not found then return null; end if;
  v_day := (p_at at time zone v_tz)::date;
  select max(r.c_utc) into v_end
  from (
    select
      coalesce(private.res_local_to_utc(d.d + h.opens_at, v_tz), (d.d + h.opens_at) at time zone v_tz) as o_utc,
      coalesce(
        private.res_local_to_utc(case when h.closes_at <= h.opens_at then (d.d + 1) + h.closes_at else d.d + h.closes_at end, v_tz),
        (case when h.closes_at <= h.opens_at then (d.d + 1) + h.closes_at else d.d + h.closes_at end) at time zone v_tz - interval '1 hour') as c_utc
    from (values (v_day), (v_day - 1)) d(d)
    join public.opening_hours h on h.tenant_id = p_tenant_id and h.weekday = extract(isodow from d.d)::int - 1
  ) r
  where p_at >= r.o_utc and p_at < r.c_utc;
  return v_end;
end $$;
revoke all on function private.qu_service_end(uuid, timestamptz) from public, anon, authenticated;

-- ============================================================ events, Realtime, lazy expiry
create function private.qu_event(p_e public.queue_entries, p_actor text, p_action text, p_details jsonb default '{}')
returns void language sql set search_path = '' as $$
  insert into public.queue_events (tenant_id, entry_id, actor, action, details)
  values (p_e.tenant_id, p_e.id, p_actor, p_action, coalesce(p_details, '{}'::jsonb));
$$;
revoke all on function private.qu_event(public.queue_entries, text, text, jsonb) from public, anon, authenticated;

-- Realtime on tenant:<id>:queue. The payload is ids and status only: never a name, phone or subscription.
-- realtime.send is not security definer, so every caller of this function is.
create function private.qu_notify(p_e public.queue_entries, p_action text) returns void
language plpgsql set search_path = '' as $$
begin
  perform realtime.send(
    jsonb_build_object('id', p_e.id, 'action', p_action, 'status', p_e.status, 'table_id', p_e.table_id),
    'queue', 'tenant:' || p_e.tenant_id::text || ':queue', true);
end $$;
revoke all on function private.qu_notify(public.queue_entries, text) from public, anon, authenticated;

-- Persist the expiry of every waiting or called entry past expires_at (spec AC 12). Caller holds the queue lock.
-- closed_at is the moment it logically expired (expires_at), not the moment a writer noticed.
create function private.qu_expire(p_tenant_id uuid) returns void
language plpgsql set search_path = '' as $$
declare r public.queue_entries;
begin
  for r in
    with u as (
      update public.queue_entries q set status = 'expired', closed_at = q.expires_at
      where q.tenant_id = p_tenant_id and q.status in ('waiting', 'called') and q.expires_at <= now()
      returning q.*)
    select * from u
  loop
    update public.queue_entry_secrets s set push_subscription = null
    where s.tenant_id = r.tenant_id and s.entry_id = r.id and s.push_subscription is not null;
    perform private.qu_event(r, 'system', 'expired', '{}');
    perform private.qu_notify(r, 'expired');
  end loop;
end $$;
revoke all on function private.qu_expire(uuid) from public, anon, authenticated;

-- Close an entry: status, end time, the subscription is dropped (the token hash stays: the live page still
-- shows the final state), one event, one broadcast.
create function private.qu_finish(
  p_e public.queue_entries, p_status text, p_actor text, p_action text, p_details jsonb default '{}',
  p_table_id uuid default null)
returns public.queue_entries language plpgsql set search_path = '' as $$
declare v public.queue_entries;
begin
  update public.queue_entries q set status = p_status, closed_at = now(), table_id = coalesce(p_table_id, q.table_id)
  where q.id = p_e.id and q.tenant_id = p_e.tenant_id returning * into v;
  update public.queue_entry_secrets s set push_subscription = null
  where s.tenant_id = v.tenant_id and s.entry_id = v.id and s.push_subscription is not null;
  perform private.qu_event(v, p_actor, p_action, p_details);
  perform private.qu_notify(v, p_action);
  return v;
end $$;
revoke all on function private.qu_finish(public.queue_entries, text, text, text, jsonb, uuid) from public, anon, authenticated;

-- An entry of the tenant, locked. A foreign tenant's id is not_found.
create function private.qu_load(p_tenant_id uuid, p_id uuid) returns public.queue_entries
language plpgsql set search_path = '' as $$
declare v public.queue_entries;
begin
  select * into v from public.queue_entries q where q.id = p_id and q.tenant_id = p_tenant_id for update;
  if not found then perform private.qu_raise('not_found'); end if;
  return v;
end $$;
revoke all on function private.qu_load(uuid, uuid) from public, anon, authenticated;

-- ============================================================ result types
create type public.queue_write_result as (
  id uuid,
  status text,
  table_id uuid,
  notification_ids uuid[]
);
create type public.queue_add_result as (
  id uuid,
  status text,
  token text
);

create function private.qu_result(p_e public.queue_entries, p_notification_ids uuid[] default '{}')
returns public.queue_write_result language sql immutable set search_path = '' as $$
  select row(p_e.id, p_e.status, p_e.table_id, coalesce(p_notification_ids, '{}'::uuid[]))::public.queue_write_result;
$$;
revoke all on function private.qu_result(public.queue_entries, uuid[]) from public, anon, authenticated;

-- ============================================================ shared reads
-- Rank among the waiting entries that have not expired (1 = next). Null when the entry is not waiting.
create function private.qu_rank(p_e public.queue_entries) returns int
language sql stable set search_path = '' as $$
  select case when p_e.status = 'waiting' and p_e.expires_at > now() then (
    select (count(*) + 1)::int from public.queue_entries w
    where w.tenant_id = p_e.tenant_id and w.status = 'waiting' and w.expires_at > now()
      and (w.position, w.id) < (p_e.position, p_e.id)) end;
$$;
revoke all on function private.qu_rank(public.queue_entries) from public, anon, authenticated;

-- Reported status: a waiting or called entry past its expiry is 'expired' (reads never write).
create function private.qu_status(p_e public.queue_entries) returns text
language sql stable set search_path = '' as $$
  select case when p_e.status in ('waiting', 'called') and p_e.expires_at <= now() then 'expired' else p_e.status end;
$$;
revoke all on function private.qu_status(public.queue_entries) from public, anon, authenticated;

-- The mark a host's Seat leaves (a host opens no order): the closed_at of the latest queue entry seated on the
-- table within the last avg_turn_minutes, unless an order on that table was closed (paid or cancelled) after it:
-- then the party has left and the mark lapses. Null when there is none.
create function private.qu_seat_mark(p_tenant_id uuid, p_table_id uuid) returns timestamptz
language sql stable set search_path = '' as $$
  select max(q.closed_at)
  from public.queue_entries q
  where q.tenant_id = p_tenant_id and q.table_id = p_table_id and q.status = 'seated'
    and q.closed_at > now() - make_interval(mins => (private.qu_settings(p_tenant_id)).avg_turn_minutes)
    and not exists (select 1 from public.orders o
                    where o.tenant_id = p_tenant_id and o.table_id = p_table_id and o.status <> 'open' and o.closed_at > q.closed_at);
$$;
revoke all on function private.qu_seat_mark(uuid, uuid) from public, anon, authenticated;

-- A table is occupied when it has an open order, a seated booking that has not ended, or the mark of a queue Seat.
create function private.qu_table_occupied(p_tenant_id uuid, p_table_id uuid) returns boolean
language sql stable set search_path = '' as $$
  select exists (select 1 from public.orders o where o.tenant_id = p_tenant_id and o.table_id = p_table_id and o.status = 'open')
      or exists (select 1 from public.reservations r where r.tenant_id = p_tenant_id and r.table_id = p_table_id
                 and r.status = 'seated' and r.ends_at > now())
      or private.qu_seat_mark(p_tenant_id, p_table_id) is not null;
$$;
revoke all on function private.qu_table_occupied(uuid, uuid) from public, anon, authenticated;

-- ============================================================ push validation (spec AC 9, plan U4)
-- The SQL twin of packages/shared/src/push.ts (PUSH_ALLOWED_HOSTS, isAllowedPushEndpoint). Same rules: https only,
-- no userinfo, no port other than 443, the raw authority is the host (no %, backslash or whitespace tricks), no
-- trailing dot; the host is one of the exact hosts or any subdomain of the two wildcard suffixes. The scheme must
-- be lower case here (the browser always sends it so); TypeScript also accepts HTTPS. The pgTAP test and
-- packages/shared push tests use the same example endpoints.
create function private.qu_push_endpoint_ok(p_endpoint text) returns boolean
language plpgsql immutable set search_path = '' as $$
declare
  v_auth text;
  v_host text;
begin
  -- whitespace and control characters are refused anywhere; % and backslash only in the authority (a push service
  -- puts a %-encoded token in the query, for example Windows' `?token=...%2b...`)
  if p_endpoint is null or length(p_endpoint) > 2048 or p_endpoint ~ '[[:space:][:cntrl:]]' then return false; end if;
  v_auth := substring(p_endpoint from '^https://([^/?#]*)');
  if v_auth is null or v_auth = '' or v_auth ~ '[\\%]' then return false; end if;
  v_host := lower(regexp_replace(v_auth, ':443$', ''));
  if v_host !~ '^[a-z0-9-]+(\.[a-z0-9-]+)*$' then return false; end if;
  return v_host in ('fcm.googleapis.com', 'updates.push.services.mozilla.com')
    or v_host ~ '^[a-z0-9-]+(\.[a-z0-9-]+)*\.push\.apple\.com$'
    or v_host ~ '^[a-z0-9-]+(\.[a-z0-9-]+)*\.notify\.windows\.com$';
end $$;
revoke all on function private.qu_push_endpoint_ok(text) from public, anon, authenticated;

-- Canonical unpadded base64url of exactly p_bytes bytes (p_chars characters), like decodeBase64Url in push.ts.
create function private.qu_b64url_bytes(p_value text, p_chars int, p_bytes int) returns bytea
language plpgsql immutable set search_path = '' as $$
declare v bytea;
begin
  if p_value is null or length(p_value) <> p_chars or p_value !~ '^[A-Za-z0-9_-]+$' then return null; end if;
  v := decode(translate(p_value, '-_', '+/') || repeat('=', (4 - p_chars % 4) % 4), 'base64');
  if octet_length(v) <> p_bytes then return null; end if;
  if rtrim(translate(replace(encode(v, 'base64'), E'\n', ''), '+/', '-_'), '=') <> p_value then return null; end if;
  return v;
exception when others then
  return null;
end $$;
revoke all on function private.qu_b64url_bytes(text, int, int) from public, anon, authenticated;

-- p256dh: a 65-byte uncompressed P-256 point (first byte 0x04), 87 characters. auth: 16 bytes, 22 characters.
create function private.qu_p256dh_ok(p_value text) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(get_byte(private.qu_b64url_bytes(p_value, 87, 65), 0) = 4, false);
$$;
create function private.qu_auth_ok(p_value text) returns boolean
language sql immutable set search_path = '' as $$
  select private.qu_b64url_bytes(p_value, 22, 16) is not null;
$$;
revoke all on function private.qu_p256dh_ok(text), private.qu_auth_ok(text) from public, anon, authenticated;

-- The first word of a name for the entrance screen: split on any space, including the no-break and Unicode ones.
create function private.qu_first_word(p_name text) returns text
language sql immutable set search_path = '' as $$
  select left(split_part(regexp_replace(btrim(p_name), '[[:space:]' || chr(160) || chr(8192) || '-' || chr(8203) || chr(12288) || ']+', ' ', 'g'), ' ', 1), 12);
$$;
revoke all on function private.qu_first_word(text) from public, anon, authenticated;

-- ============================================================ public readers
create function public.queue_status(p_slug text)
returns table (groups int, accepting boolean, max_party int, open_now boolean)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_id uuid := private.qu_public_tenant(p_slug, true);
  v_set public.queue_settings := private.qu_settings(v_id);
begin
  -- open_now: joining is allowed by the opening hours (a demo tenant may join outside them, spec AC 3)
  return query
  select (select count(*)::int from public.queue_entries q
          where q.tenant_id = v_id and q.status = 'waiting' and q.expires_at > now()),
         v_set.accepting, v_set.max_party,
         private.qu_service_end(v_id, now()) is not null
           or (select t.is_demo from public.tenants t where t.id = v_id);
end $$;

-- The area names of the preference select (areas are otherwise readable by members only). Only when the queue exists.
create function public.queue_areas(p_slug text)
returns table (id uuid, name text)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare v_id uuid := private.qu_public_tenant(p_slug, true);
begin
  return query select a.id, a.name from public.areas a where a.tenant_id = v_id order by a.sort_order, a.name, a.id;
end $$;

-- Inputs of the one estimate function (apps/web/lib/domain/queue/eta.ts). Nothing else: no name, phone, order or
-- reservation id. SQL never computes an estimate.
--   tables   one object per dining table: capacity, area_id and free_at. free_at is null when the table is free
--            now, else the raw instant (the app clamps it to now + 5 minutes):
--              * occupied: the open order's opened_at + avg_turn_minutes (a seated booking without an order counts
--                as occupied since its starts_at);
--              * a queue Seat on it within the last avg_turn_minutes with no order closed since (the host's Seat
--                opens no order): the seat time + avg_turn_minutes;
--              * a `booked` reservation starting within the next avg_turn_minutes: the table is busy for the
--                reservation itself, so that reservation's ends_at (the latest one).
--              All that apply: the latest instant wins.
--            Ordered by capacity, then id, so equal free times go to the smallest table (tech lead decision).
--   entries  the waiting entries that have not expired: party, area_id and position, where position is the rank
--            (1 = next), ordered by position.
-- The case table apps/web/lib/domain/queue/cases.ts defines the same free_at semantics; 016_queue.test.sql builds
-- those cases and checks them against this function.
create function public.queue_eta_inputs(p_slug text)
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
        from public.dining_tables d where d.tenant_id = v_id
      ) x), '[]'::jsonb),
    coalesce((
      select jsonb_agg(jsonb_build_object('party', w.party, 'area_id', w.area_id, 'position', w.rk) order by w.rk)
      from (
        select q.party, q.area_id, (row_number() over (order by q.position, q.id))::int as rk
        from public.queue_entries q
        where q.tenant_id = v_id and q.status = 'waiting' and q.expires_at > now()
      ) w), '[]'::jsonb);
end $$;

-- The guest's own entry, by token. Unknown slug, malformed token, unknown token and another tenant's token are all
-- the same not_found. No plan check: the link outlives a downgrade (spec AC 4). The status is reported lazily
-- ('expired' once the entry's service period ended) and nothing is written.
create function public.queue_live(p_slug text, p_token text)
returns table (status text, queue_position int, groups_ahead int, party int, name text, joined_at timestamptz,
               table_label text, restaurant_name text)
language plpgsql stable security definer set search_path = '' as $$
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
  v_rank := private.qu_rank(v_e);
  return query
  select private.qu_status(v_e), v_rank, v_rank - 1, v_e.party, v_e.name, v_e.joined_at,
    case when private.qu_status(v_e) in ('called', 'seated') then
      (select d.label from public.dining_tables d where d.tenant_id = v_e.tenant_id and d.id = v_e.table_id) end,
    (select t.name from public.tenants t where t.id = v_e.tenant_id);
end $$;

-- The entrance screen: every called entry, then the next 5 waiting. Only the first word of the name, cut to 12
-- characters, the party, the table label of a called entry and the rank of a waiting one. Never a phone.
create function public.queue_screen(p_slug text)
returns table (kind text, first_name text, party int, table_label text, queue_position int)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare v_id uuid := private.qu_public_tenant(p_slug, true);
begin
  return query
  select u.kind, u.first_name, u.party, u.table_label, u.queue_position
  from (
    (select 'called'::text as kind, private.qu_first_word(q.name) as first_name, q.party,
            (select d.label from public.dining_tables d where d.tenant_id = q.tenant_id and d.id = q.table_id) as table_label,
            null::int as queue_position, q.called_at as sort_at
     from public.queue_entries q
     where q.tenant_id = v_id and q.status = 'called' and q.expires_at > now()
     order by q.called_at, q.id
     limit 20)
    union all
    (select 'waiting'::text, private.qu_first_word(w.name), w.party, null::text, w.rk, null::timestamptz
     from (select q.name, q.party, (row_number() over (order by q.position, q.id))::int as rk
           from public.queue_entries q
           where q.tenant_id = v_id and q.status = 'waiting' and q.expires_at > now()) w
     where w.rk <= 5)
  ) u
  order by (u.kind = 'waiting'), u.sort_at, u.queue_position;
end $$;

-- ============================================================ public writers
-- Core of join: the guest (queue_join) and staff (queue_add_walk_in) share it. A guest: the feature, accepting,
-- party <= max_party, max_waiting, 60 online joins per hour. Staff: the walk-in ignores accepting, max_waiting and
-- max_party (up to 99), and has no hourly cap. Both: opening hours (a demo tenant may join outside them), one
-- active entry per phone.
create function private.qu_join(
  p_tenant_id uuid, p_guest boolean, p_name text, p_party int, p_phone text, p_area_id uuid,
  out o_entry public.queue_entries, out o_token text)
language plpgsql set search_path = '' as $$
declare
  v_name text := btrim(coalesce(p_name, ''));
  v_phone text;
  v_country text;
  v_demo boolean;
  v_set public.queue_settings;
  v_end timestamptz;
  v_expires timestamptz;
begin
  if length(v_name) not between 1 and 30 or v_name ~ '[[:cntrl:]]' then perform private.qu_raise('invalid_input', 'name'); end if;
  if p_party is null or p_party not between 1 and 99 then perform private.qu_raise('invalid_input', 'party'); end if;
  select t.country, t.is_demo into v_country, v_demo from public.tenants t where t.id = p_tenant_id;
  if nullif(btrim(coalesce(p_phone, '')), '') is not null then
    v_phone := private.normalize_phone(p_phone, v_country);
    if v_phone is null then perform private.qu_raise('invalid_input', 'phone'); end if;
  end if;
  if p_area_id is not null and not exists (select 1 from public.areas a where a.id = p_area_id and a.tenant_id = p_tenant_id) then
    perform private.qu_raise('invalid_input', 'area_id');
  end if;

  -- the hourly cap is also read before the lock: once it is hit, a flood of joins no longer takes the lock
  if p_guest and (select count(*) from public.queue_entries q
      where q.tenant_id = p_tenant_id and q.source = 'online' and q.joined_at > now() - interval '1 hour') >= 60 then
    perform private.qu_raise('limit_reached', 'rate');
  end if;
  perform private.qu_lock(p_tenant_id);
  perform private.qu_expire(p_tenant_id);
  v_set := private.qu_settings(p_tenant_id);

  if p_guest then
    if not v_set.accepting then perform private.qu_raise('queue_closed', 'not_accepting'); end if;
    if p_party > v_set.max_party then perform private.qu_raise('invalid_input', 'party'); end if;
  end if;
  v_end := private.qu_service_end(p_tenant_id, now());
  if v_end is null and not v_demo then perform private.qu_raise('queue_closed', 'hours'); end if;
  if p_guest then
    if (select count(*) from public.queue_entries q
        where q.tenant_id = p_tenant_id and q.status = 'waiting') >= v_set.max_waiting then
      perform private.qu_raise('queue_full');
    end if;
  end if;
  if v_phone is not null and exists (
      select 1 from public.queue_entries q
      where q.tenant_id = p_tenant_id and q.phone = v_phone and q.status in ('waiting', 'called')) then
    perform private.qu_raise('limit_reached', 'phone');
  end if;
  if p_guest and (select count(*) from public.queue_entries q
      where q.tenant_id = p_tenant_id and q.source = 'online' and q.joined_at > now() - interval '1 hour') >= 60 then
    perform private.qu_raise('limit_reached', 'rate');
  end if;

  -- a demo entry also expires 30 minutes after joining (spec AC 3); least() ignores a null row end
  v_expires := case when v_demo then least(now() + interval '30 minutes', v_end) else v_end end;
  o_token := encode(extensions.gen_random_bytes(16), 'hex');
  begin
    insert into public.queue_entries (tenant_id, name, party, phone, area_id, source, position, expires_at, created_by)
    values (p_tenant_id, v_name, p_party, v_phone, p_area_id, case when p_guest then 'online' else 'door' end,
      (select coalesce(max(q.position), 0) + 1 from public.queue_entries q where q.tenant_id = p_tenant_id),
      v_expires, case when p_guest then null else (select auth.uid()) end)
    returning * into o_entry;
  exception when unique_violation then
    perform private.qu_raise('limit_reached', 'phone');
  end;
  insert into public.queue_entry_secrets (entry_id, tenant_id, access_token_hash)
  values (o_entry.id, p_tenant_id, extensions.digest(o_token, 'sha256'));
  perform private.qu_event(o_entry, case when p_guest then 'guest' else (select auth.uid())::text end, 'joined',
    jsonb_build_object('source', o_entry.source, 'party', o_entry.party));
  perform private.qu_notify(o_entry, 'joined');
end $$;
revoke all on function private.qu_join(uuid, boolean, text, int, text, uuid) from public, anon, authenticated;

create function public.queue_join(p_slug text, p_name text, p_party int, p_phone text default null, p_area_id uuid default null)
returns table (token text, status text, joined_at timestamptz)
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid := private.qu_public_tenant(p_slug, true);
  j record;
begin
  select * into j from private.qu_join(v_id, true, p_name, p_party, p_phone, p_area_id);
  return query select j.o_token, (j.o_entry).status, (j.o_entry).joined_at;
end $$;

-- Idempotent: a left (or expired) entry answers 'left' (or 'expired') again, and the expiry persisted above is
-- kept. A seated, no-show or removed entry cannot leave.
create function public.queue_leave(p_slug text, p_token text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
  v_hash bytea;
  v_e public.queue_entries;
begin
  if p_slug is null or p_token is null or p_token !~ '^[0-9a-f]{32}$' then perform private.qu_raise('not_found'); end if;
  v_hash := extensions.digest(p_token, 'sha256');
  select t.id into v_id from public.tenants t where t.slug = p_slug;
  if not found then perform private.qu_raise('not_found'); end if;

  -- an unknown token is answered before the lock is taken, so a flood of guesses cannot queue up behind (or in
  -- front of) staff writes
  if not exists (select 1 from public.queue_entry_secrets s where s.tenant_id = v_id and s.access_token_hash = v_hash) then
    perform private.qu_raise('not_found');
  end if;
  perform private.qu_lock(v_id);
  perform private.qu_expire(v_id);
  select e.* into v_e from public.queue_entries e
  join public.queue_entry_secrets s on s.tenant_id = e.tenant_id and s.entry_id = e.id
  where e.tenant_id = v_id and s.access_token_hash = v_hash for update of e;
  if not found then perform private.qu_raise('not_found'); end if;

  if v_e.status in ('left', 'expired') then return v_e.status; end if;  -- expired: the expiry above is kept
  if v_e.status not in ('waiting', 'called') then perform private.qu_raise('invalid_transition', v_e.status); end if;
  v_e := private.qu_finish(v_e, 'left', 'guest', 'left');
  return v_e.status;
end $$;

-- Store the Web Push subscription of an active entry (spec AC 9). Replaces an earlier one. The endpoint must be an
-- https URL on the allowlist and the keys must have the exact lengths, or nothing is stored.
create function public.queue_subscribe_push(p_slug text, p_token text, p_endpoint text, p_p256dh text, p_auth text)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
  v_hash bytea;
  v_e public.queue_entries;
begin
  if p_slug is null or p_token is null or p_token !~ '^[0-9a-f]{32}$' then perform private.qu_raise('not_found'); end if;
  if not private.qu_push_endpoint_ok(p_endpoint) then perform private.qu_raise('invalid_subscription', 'endpoint'); end if;
  if not private.qu_p256dh_ok(p_p256dh) then perform private.qu_raise('invalid_subscription', 'p256dh'); end if;
  if not private.qu_auth_ok(p_auth) then perform private.qu_raise('invalid_subscription', 'auth'); end if;
  v_hash := extensions.digest(p_token, 'sha256');
  select t.id into v_id from public.tenants t where t.slug = p_slug;
  if not found then perform private.qu_raise('not_found'); end if;

  if not exists (select 1 from public.queue_entry_secrets s where s.tenant_id = v_id and s.access_token_hash = v_hash) then
    perform private.qu_raise('not_found');
  end if;
  perform private.qu_lock(v_id);
  perform private.qu_expire(v_id);
  select e.* into v_e from public.queue_entries e
  join public.queue_entry_secrets s on s.tenant_id = e.tenant_id and s.entry_id = e.id
  where e.tenant_id = v_id and s.access_token_hash = v_hash for update of e;
  if not found then perform private.qu_raise('not_found'); end if;
  if v_e.status not in ('waiting', 'called') then perform private.qu_raise('invalid_transition', v_e.status); end if;

  update public.queue_entry_secrets s
  set push_subscription = jsonb_build_object('endpoint', p_endpoint, 'p256dh', p_p256dh, 'auth', p_auth)
  where s.tenant_id = v_id and s.entry_id = v_e.id;
end $$;

-- `deliver` (service role): the endpoint answered 404 or 410, so the subscription is gone. Only the subscription is
-- cleared; the token hash stays so the guest's live link keeps working.
create function public.queue_clear_push_subscription(p_entry_id uuid) returns void
language sql security definer set search_path = '' as $$
  update public.queue_entry_secrets s set push_subscription = null where s.entry_id = p_entry_id;
$$;

-- ============================================================ staff readers
create function public.queue_get_settings(p_tenant_id uuid) returns public.queue_settings
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.qu_staff(p_tenant_id);
  return private.qu_settings(p_tenant_id);
end $$;

-- The queue list: waiting (rank 1, 2, ...) and called entries that have not expired, called first. Explicit
-- columns, the phone included (staff only).
create function public.queue_staff_list(p_tenant_id uuid)
returns table (id uuid, name text, party int, phone text, area_id uuid, source text, status text, rank int,
               sort_key bigint, table_id uuid, table_label text, joined_at timestamptz, called_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  perform private.qu_staff(p_tenant_id);
  return query
  select a.id, a.name, a.party, a.phone, a.area_id, a.source, a.status,
    case when a.status = 'waiting' then
      (count(*) filter (where a.status = 'waiting') over (order by a.position, a.id))::int end,
    a.position, a.table_id,
    (select d.label from public.dining_tables d where d.tenant_id = a.tenant_id and d.id = a.table_id),
    a.joined_at, a.called_at
  from (select q.* from public.queue_entries q
        where q.tenant_id = p_tenant_id and q.status in ('waiting', 'called') and q.expires_at > now()) a
  order by (a.status = 'waiting'), a.called_at, a.position, a.id;
end $$;

-- Tables that fit the party, with no open order and no seated booking, smallest first. reserved_at is the start of
-- the earliest `booked` reservation within the next avg_turn_minutes ("Reserved 20:30" in the picker); staff may
-- still pick such a table.
create function public.queue_free_tables(p_tenant_id uuid, p_party int)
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
  where d.tenant_id = p_tenant_id and d.seats >= p_party and not private.qu_table_occupied(p_tenant_id, d.id)
  order by d.seats, d.label, d.id;
end $$;

-- ============================================================ staff writers
create function public.queue_update_settings(
  p_tenant_id uuid, p_accepting boolean, p_max_waiting int, p_max_party int, p_avg_turn_minutes int,
  p_call_timeout_minutes int)
returns public.queue_settings
language plpgsql security definer set search_path = '' as $$
declare v public.queue_settings;
begin
  perform private.qu_staff(p_tenant_id, array['owner','manager']::public.tenant_role[]);
  if p_accepting is null then perform private.qu_raise('invalid_input', 'accepting'); end if;
  if p_max_waiting is null or p_max_waiting not between 1 and 200 then perform private.qu_raise('invalid_input', 'max_waiting'); end if;
  if p_max_party is null or p_max_party not between 1 and 50 then perform private.qu_raise('invalid_input', 'max_party'); end if;
  if p_avg_turn_minutes is null or p_avg_turn_minutes not between 5 and 240 then perform private.qu_raise('invalid_input', 'avg_turn_minutes'); end if;
  if p_call_timeout_minutes is null or p_call_timeout_minutes not between 1 and 120 then perform private.qu_raise('invalid_input', 'call_timeout_minutes'); end if;

  perform private.qu_lock(p_tenant_id);
  insert into public.queue_settings as s (tenant_id, accepting, max_waiting, max_party, avg_turn_minutes, call_timeout_minutes)
  values (p_tenant_id, p_accepting, p_max_waiting, p_max_party, p_avg_turn_minutes, p_call_timeout_minutes)
  on conflict (tenant_id) do update set accepting = excluded.accepting, max_waiting = excluded.max_waiting,
    max_party = excluded.max_party, avg_turn_minutes = excluded.avg_turn_minutes,
    call_timeout_minutes = excluded.call_timeout_minutes
  returning * into v;
  return v;
end $$;

create function public.queue_add_walk_in(p_tenant_id uuid, p_name text, p_party int, p_phone text default null, p_area_id uuid default null)
returns public.queue_add_result
language plpgsql security definer set search_path = '' as $$
declare j record;
begin
  perform private.qu_staff(p_tenant_id);
  select * into j from private.qu_join(p_tenant_id, false, p_name, p_party, p_phone, p_area_id);
  return row((j.o_entry).id, (j.o_entry).status, j.o_token)::public.queue_add_result;
end $$;

-- Call a waiting entry. The table is optional (it must exist and fit; it need not be free now). A push row is queued
-- only when the guest has a subscription; the ids go back so the Server Action can hand them to `deliver`.
create function public.queue_call(p_tenant_id uuid, p_entry_id uuid, p_table_id uuid default null)
returns public.queue_write_result
language plpgsql security definer set search_path = '' as $$
declare
  v_e public.queue_entries;
  v_label text;
  v_seats int;
  v_nid uuid;
begin
  perform private.qu_staff(p_tenant_id);
  perform private.qu_lock(p_tenant_id);
  perform private.qu_expire(p_tenant_id);
  v_e := private.qu_load(p_tenant_id, p_entry_id);
  if v_e.status <> 'waiting' then perform private.qu_raise('invalid_transition', v_e.status); end if;
  if p_table_id is not null then
    select d.label, d.seats into v_label, v_seats from public.dining_tables d where d.id = p_table_id and d.tenant_id = p_tenant_id;
    if not found then perform private.qu_raise('table_unavailable', 'unknown'); end if;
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

-- Seat: ONE call, so an entry is never seated without its order. Locks in the documented order: queue, then
-- reservations, then (inside pos_open_order) the order counter. The table must exist, fit and be free; owner,
-- manager and waiter also open the order with the party size in the same transaction, a host only seats (as in
-- spec 004 AC 10). Idempotent when already seated on the same table.
create function public.queue_seat(p_tenant_id uuid, p_entry_id uuid, p_table_id uuid)
returns public.queue_write_result
language plpgsql security definer set search_path = '' as $$
declare
  v_e public.queue_entries;
  v_label text;
  v_seats int;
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

  select d.label, d.seats into v_label, v_seats from public.dining_tables d where d.id = p_table_id and d.tenant_id = p_tenant_id;
  if not found then perform private.qu_raise('table_unavailable', 'unknown'); end if;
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

-- No-show: only from `called`, and only after call_timeout_minutes unless staff confirm. Idempotent when no_show.
create function public.queue_no_show(p_tenant_id uuid, p_entry_id uuid, p_confirmed boolean default false)
returns public.queue_write_result
language plpgsql security definer set search_path = '' as $$
declare
  v_e public.queue_entries;
  v_set public.queue_settings;
begin
  perform private.qu_staff(p_tenant_id);
  perform private.qu_lock(p_tenant_id);
  perform private.qu_expire(p_tenant_id);
  v_e := private.qu_load(p_tenant_id, p_entry_id);
  if v_e.status = 'no_show' then return private.qu_result(v_e); end if;
  if v_e.status <> 'called' then perform private.qu_raise('invalid_transition', v_e.status); end if;
  v_set := private.qu_settings(p_tenant_id);
  if not coalesce(p_confirmed, false) and now() < v_e.called_at + make_interval(mins => v_set.call_timeout_minutes) then
    perform private.qu_raise('too_early');
  end if;
  v_e := private.qu_finish(v_e, 'no_show', (select auth.uid())::text, 'no_show',
    jsonb_build_object('confirmed', coalesce(p_confirmed, false)));
  return private.qu_result(v_e);
end $$;

-- Staff remove of a waiting or called entry (for example the guest left). The reason is required (1 to 200
-- characters) and goes to the event. Idempotent when removed.
create function public.queue_remove(p_tenant_id uuid, p_entry_id uuid, p_reason text)
returns public.queue_write_result
language plpgsql security definer set search_path = '' as $$
declare
  v_e public.queue_entries;
  v_reason text := btrim(coalesce(p_reason, ''));
begin
  perform private.qu_staff(p_tenant_id);
  if length(v_reason) not between 1 and 200 or v_reason ~ '[[:cntrl:]]' then perform private.qu_raise('invalid_input', 'reason'); end if;
  perform private.qu_lock(p_tenant_id);
  perform private.qu_expire(p_tenant_id);
  v_e := private.qu_load(p_tenant_id, p_entry_id);
  if v_e.status = 'removed' then return private.qu_result(v_e); end if;
  if v_e.status not in ('waiting', 'called') then perform private.qu_raise('invalid_transition', v_e.status); end if;
  v_e := private.qu_finish(v_e, 'removed', (select auth.uid())::text, 'removed', jsonb_build_object('reason', v_reason));
  return private.qu_result(v_e);
end $$;

-- Move a waiting entry one place up or down (a staff correction): it swaps its ordering key with the neighbour.
-- At the end of the line nothing changes (no event).
create function public.queue_move(p_tenant_id uuid, p_entry_id uuid, p_direction text)
returns public.queue_write_result
language plpgsql security definer set search_path = '' as $$
declare
  v_e public.queue_entries;
  v_n public.queue_entries;
begin
  perform private.qu_staff(p_tenant_id);
  if p_direction is null or p_direction not in ('up', 'down') then perform private.qu_raise('invalid_input', 'direction'); end if;
  perform private.qu_lock(p_tenant_id);
  perform private.qu_expire(p_tenant_id);
  v_e := private.qu_load(p_tenant_id, p_entry_id);
  if v_e.status <> 'waiting' then perform private.qu_raise('invalid_transition', v_e.status); end if;

  if p_direction = 'up' then
    select n.* into v_n from public.queue_entries n
    where n.tenant_id = p_tenant_id and n.status = 'waiting' and (n.position, n.id) < (v_e.position, v_e.id)
    order by n.position desc, n.id desc limit 1 for update;
  else
    select n.* into v_n from public.queue_entries n
    where n.tenant_id = p_tenant_id and n.status = 'waiting' and (n.position, n.id) > (v_e.position, v_e.id)
    order by n.position, n.id limit 1 for update;
  end if;
  if not found then return private.qu_result(v_e); end if;

  update public.queue_entries q
  set position = case q.id when v_e.id then v_n.position else v_e.position end
  where q.id in (v_e.id, v_n.id);
  select * into v_e from public.queue_entries q where q.id = v_e.id;
  perform private.qu_event(v_e, (select auth.uid())::text, 'moved', jsonb_build_object('direction', p_direction));
  perform private.qu_notify(v_e, 'moved');
  return private.qu_result(v_e);
end $$;

-- ============================================================ execute privileges
-- Supabase gives new functions to every role; start from nothing, then grant.
do $$
declare r record;
begin
  for r in select p.oid::regprocedure as sig from pg_proc p
           where p.pronamespace = 'public'::regnamespace and p.proname like 'queue\_%'
  loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', r.sig);
  end loop;
  for r in select p.oid::regprocedure as sig from pg_proc p
           where p.pronamespace = 'public'::regnamespace
             and p.proname in ('queue_status', 'queue_areas', 'queue_eta_inputs', 'queue_live', 'queue_screen',
                               'queue_join', 'queue_leave', 'queue_subscribe_push')
  loop
    execute format('grant execute on function %s to anon, authenticated', r.sig);
  end loop;
  for r in select p.oid::regprocedure as sig from pg_proc p
           where p.pronamespace = 'public'::regnamespace
             and p.proname in ('queue_staff_list', 'queue_free_tables', 'queue_get_settings', 'queue_update_settings',
                               'queue_add_walk_in', 'queue_call', 'queue_seat', 'queue_no_show', 'queue_remove',
                               'queue_move')
  loop
    execute format('grant execute on function %s to authenticated', r.sig);
  end loop;
  execute 'grant execute on function public.queue_clear_push_subscription(uuid) to service_role';
end $$;

-- ============================================================ Realtime channel policy
-- :orders needs pos or kds, :plan every member (spec 013), :reservations the four roles plus the feature (spec
-- 004), :queue the same four roles plus the feature `queue`.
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
    when (select realtime.topic()) ~ '^tenant:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}:queue$'
      then private.has_role(substring((select realtime.topic()) from 8 for 36)::uuid,
             array['owner','manager','host','waiter']::public.tenant_role[])
        and (select private.tenant_has_feature(substring((select realtime.topic()) from 8 for 36)::uuid, 'queue'))
    else false
  end
);
