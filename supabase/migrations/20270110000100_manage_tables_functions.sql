-- Spec 006 (manage), part 006c, task C1, part 2 of 3: the definer functions of areas, tables and map elements.
--
-- Every function below is `security definer` with search_path '' and checks, first, the caller's role (owner or
-- manager, active), the plan feature `tables_admin` and the live manage session (private.manage_require, so MG017
-- applies: ADR 0016). The tenant is the p_tenant_id the server derived from the route; a row of another tenant is
-- "not found" (MG010), the same answer as an unknown id. Archived tables are "not found" too.
--
--   function                    who              error codes (SQLSTATE; detail)
--   manage_upsert_area          owner, manager   22023 (name, grid_width, grid_height, version), PL002 (max_areas, on create),
--                                                MG004 (bounds: the new grid leaves an item outside), MG005, MG010
--   manage_move_area            owner, manager   22023 (to_index), MG010
--   manage_delete_area          owner, manager   MG003 (tables | map_elements), MG010
--   manage_upsert_table         owner, manager   22023 (too_many_tables on create, area_id, label, label_taken, seats, shape, width, height, pos_x, pos_y,
--                                                version), MG004 (bounds | overlap), MG005, MG006 (holder), MG010
--   manage_move_table           owner, manager   22023 (pos_x, pos_y, area_id, version), MG004, MG005, MG006, MG010
--   manage_delete_table         owner, manager   MG006 (holder), MG010; returns 'deleted' or 'archived'
--   manage_upsert_map_element   owner, manager   22023 (too_many_map_elements, area_id, kind, label, width, height, pos_x, pos_y, version), MG004, MG005, MG010
--   manage_move_map_element     owner, manager   22023 (pos_x, pos_y, area_id, version), MG004, MG005, MG010
--   manage_delete_map_element   owner, manager   MG010
-- PL001 (feature_not_in_plan), 42501 (forbidden) and MG017 (reauth_required) come from the gate, as everywhere.
--
-- Optimistic version (AC 15): an update passes the `updated_at` it read (p_version, the exact string the API gave
-- back, never rounded through a JavaScript Date). A different value is MG005. Every writer returns the new row, so
-- the client has the next version. A drag (manage_move_*) writes only the position (and the area, when given).
--
-- MG006 detail names the holder: order:<id> | booking:<id> | seated:<id> | called:<id> | queue_seated:<id>, and
-- seats:<id> when lowering the seats would leave a booking (one that has not ended: until its ends_at) without a table
-- that fits. booking:<id> likewise holds the table until the booking's ends_at, so a late guest keeps it.
-- Fixed abuse caps (22023, detail too_many_areas | too_many_tables | too_many_map_elements): 20 areas and 100 active
-- tables per tenant, 100 map elements per area. The plan's max_areas (PL002) is checked first.
--
-- Realtime (AC 18, U13): every write sends { id, kind, action } on the private topic tenant:<tenant>:tables, event
-- `tables`. kind: area | table | map_element. action: created | updated | moved | deleted | archived.
--
-- LOCKS. The writers that decide whether a table is in use (any table writer) take, in the global order of
-- 20270104000100: queue (1), reservations (2), the order counter (3), and then the per-tenant tables lock (4). They
-- therefore queue behind queue_seat, a reservation writer or pos_open_order and the other way round, and the in-use
-- check cannot miss an order, a booking or a seat made at the same moment. Area and map element writers take (4) only.
-- The in-use checks and the caps assume READ COMMITTED (each statement sees what the lock holders committed); through
-- PostgREST that is always so.

-- ============================================================ notify
-- realtime.send is not security definer, so this is. Ids only.
create function private.tables_notify(p_tenant_id uuid, p_id uuid, p_kind text, p_action text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform realtime.send(jsonb_build_object('id', p_id, 'kind', p_kind, 'action', p_action),
                        'tables', 'tenant:' || p_tenant_id::text || ':tables', true);
end $$;
revoke all on function private.tables_notify(uuid, uuid, text, text) from public, anon, authenticated;

-- ============================================================ the gate
create function private.tables_begin(p_tenant_id uuid, p_heavy boolean default false) returns public.tenant_role
language plpgsql security definer set search_path = '' as $$
begin
  perform private.manage_require(p_tenant_id, 'tables_admin');
  if p_heavy then
    perform private.qu_lock(p_tenant_id);          -- 1
    perform private.res_lock(p_tenant_id);         -- 2
    insert into private.order_counters (tenant_id, last_number) values (p_tenant_id, 0)   -- 3
    on conflict (tenant_id) do update set last_number = private.order_counters.last_number;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('tables:' || p_tenant_id::text, 0));      -- 4
  return private.manage_require(p_tenant_id, 'tables_admin');
end $$;
revoke all on function private.tables_begin(uuid, boolean) from public, anon, authenticated;

-- ============================================================ in use, history, fit
-- What holds a table (spec 006 AC 16, Q-W), or null when nothing does:
--   * an open order,
--   * a `requested` or `booked` reservation that has not ended (the spec says "starts in the future"; a guest who is
--     late, booked and not yet arrived or no-show, still holds the table: Arrived would otherwise seat them on an archived one),
--   * a `seated` reservation whose ends_at is in the future,
--   * a `called` queue entry on it (not yet past its service end),
--   * a queue entry seated on it in the current open period (not past its service end, expires_at), unless an
--     order on that table was closed after it (the party has left, the rule of private.qu_seat_mark).
create function private.table_in_use(p_tenant_id uuid, p_table_id uuid) returns text
language sql stable set search_path = '' as $$
  select coalesce(
    (select 'order:' || o.id from public.orders o
      where o.tenant_id = p_tenant_id and o.table_id = p_table_id and o.status = 'open' limit 1),
    (select 'booking:' || r.id from public.reservations r
      where r.tenant_id = p_tenant_id and r.table_id = p_table_id and r.status in ('requested', 'booked')
        and r.ends_at > now() order by r.starts_at, r.id limit 1),
    (select 'seated:' || r.id from public.reservations r
      where r.tenant_id = p_tenant_id and r.table_id = p_table_id and r.status = 'seated' and r.ends_at > now()
      order by r.starts_at, r.id limit 1),
    (select 'called:' || q.id from public.queue_entries q
      where q.tenant_id = p_tenant_id and q.table_id = p_table_id and q.status = 'called' and q.expires_at > now()
      order by q.joined_at, q.id limit 1),
    (select 'queue_seated:' || q.id from public.queue_entries q
      where q.tenant_id = p_tenant_id and q.table_id = p_table_id and q.status = 'seated' and q.expires_at > now()
        and not exists (select 1 from public.orders o
                        where o.tenant_id = p_tenant_id and o.table_id = p_table_id and o.status <> 'open'
                          and o.closed_at > q.closed_at)
      order by q.joined_at, q.id limit 1));
$$;
revoke all on function private.table_in_use(uuid, uuid) from public, anon, authenticated;

-- "History" is any foreign-key reference (Q-W): an order, a reservation or a queue entry.
create function private.table_has_history(p_tenant_id uuid, p_table_id uuid) returns boolean
language sql stable set search_path = '' as $$
  select exists (select 1 from public.orders o where o.tenant_id = p_tenant_id and o.table_id = p_table_id)
      or exists (select 1 from public.reservations r where r.tenant_id = p_tenant_id and r.table_id = p_table_id)
      or exists (select 1 from public.queue_entries q where q.tenant_id = p_tenant_id and q.table_id = p_table_id);
$$;
revoke all on function private.table_has_history(uuid, uuid) from public, anon, authenticated;

-- A booking that has not ended (future, or the guest is late) that no longer fits with p_seats, or null.
create function private.table_booking_over(p_tenant_id uuid, p_table_id uuid, p_seats int) returns uuid
language sql stable set search_path = '' as $$
  select r.id from public.reservations r
  where r.tenant_id = p_tenant_id and r.table_id = p_table_id and r.status in ('requested', 'booked')
    and r.ends_at > now() and r.party > p_seats
  order by r.starts_at, r.id limit 1;
$$;
revoke all on function private.table_booking_over(uuid, uuid, int) from public, anon, authenticated;

-- The rectangle must lie inside the area's grid and touch no other active table or map element of the area
-- (spec AC 15, MG004: detail bounds | overlap). p_self is the item being saved (ids are unique across both tables).
create function private.tables_check_fit(
  p_tenant_id uuid, p_area_id uuid, p_self uuid, p_x int, p_y int, p_w int, p_h int) returns void
language plpgsql stable set search_path = '' as $$
declare
  v_gw int;
  v_gh int;
begin
  select a.grid_width, a.grid_height into v_gw, v_gh from public.areas a where a.id = p_area_id and a.tenant_id = p_tenant_id;
  if not found then perform private.manage_raise('invalid_input', 'area_id'); end if;
  if p_x < 0 or p_y < 0 or p_x + p_w > v_gw or p_y + p_h > v_gh then perform private.manage_raise('map_conflict', 'bounds'); end if;
  if exists (
    select 1 from (
      select d.id, d.pos_x, d.pos_y, d.width, d.height from public.dining_tables d
      where d.tenant_id = p_tenant_id and d.area_id = p_area_id and d.archived_at is null
      union all
      select m.id, m.pos_x, m.pos_y, m.width, m.height from public.map_elements m
      where m.tenant_id = p_tenant_id and m.area_id = p_area_id
    ) i
    where i.id is distinct from p_self
      and i.pos_x < p_x + p_w and p_x < i.pos_x + i.width
      and i.pos_y < p_y + p_h and p_y < i.pos_y + i.height) then
    perform private.manage_raise('map_conflict', 'overlap');
  end if;
end $$;
revoke all on function private.tables_check_fit(uuid, uuid, uuid, int, int, int, int) from public, anon, authenticated;

-- Shared field checks (invalid_input, detail: the field).
create function private.tables_check_position(p_x int, p_y int) returns void
language plpgsql immutable set search_path = '' as $$
begin
  if p_x is null or p_x not between 0 and 1000 then perform private.manage_raise('invalid_input', 'pos_x'); end if;
  if p_y is null or p_y not between 0 and 1000 then perform private.manage_raise('invalid_input', 'pos_y'); end if;
end $$;
revoke all on function private.tables_check_position(int, int) from public, anon, authenticated;

-- ============================================================ areas
-- p_area_id null creates (at the end of the list); then the plan's max_areas applies (PL002, detail max_areas) and
-- p_version is ignored. An update passes the updated_at it read. A smaller grid that leaves an item outside is
-- MG004 (bounds).
create function public.manage_upsert_area(
  p_tenant_id uuid, p_area_id uuid, p_version timestamptz, p_name text, p_grid_width int, p_grid_height int)
returns public.areas
language plpgsql security definer set search_path = '' as $$
declare
  v_name text := btrim(p_name);
  v_old public.areas;
  v_row public.areas;
  v_limit int;
begin
  perform private.tables_begin(p_tenant_id);
  if v_name is null or length(v_name) not between 1 and 120 or not private.manage_text_ok(v_name) then
    perform private.manage_raise('invalid_input', 'name');
  end if;
  if p_grid_width is null or p_grid_width not between 4 and 200 then perform private.manage_raise('invalid_input', 'grid_width'); end if;
  if p_grid_height is null or p_grid_height not between 4 and 200 then perform private.manage_raise('invalid_input', 'grid_height'); end if;

  if p_area_id is null then
    v_limit := private.tenant_limit(p_tenant_id, 'max_areas');   -- null = unlimited
    if v_limit is not null and (select count(*) from public.areas a where a.tenant_id = p_tenant_id) >= v_limit then
      perform private.plan_raise('limit_reached', 'max_areas');
    end if;
    -- a fixed abuse cap, whatever the plan says (even unlimited): 20 areas per tenant (22023, detail too_many_areas)
    if (select count(*) from public.areas a where a.tenant_id = p_tenant_id) >= 20 then
      perform private.manage_raise('invalid_input', 'too_many_areas');
    end if;
    insert into public.areas (tenant_id, name, sort_order, grid_width, grid_height)
    values (p_tenant_id, v_name,
            (select coalesce(max(a.sort_order), 0) + 1 from public.areas a where a.tenant_id = p_tenant_id),
            p_grid_width, p_grid_height)
    returning * into v_row;
    perform private.tables_notify(p_tenant_id, v_row.id, 'area', 'created');
  else
    if p_version is null then perform private.manage_raise('invalid_input', 'version'); end if;
    select * into v_old from public.areas a where a.id = p_area_id and a.tenant_id = p_tenant_id for no key update;
    if not found then perform private.manage_raise('not_found'); end if;
    if v_old.updated_at <> p_version then perform private.manage_raise('stale_version'); end if;
    if (p_grid_width < v_old.grid_width or p_grid_height < v_old.grid_height) and exists (
      select 1 from (
        select d.pos_x, d.pos_y, d.width, d.height from public.dining_tables d
        where d.tenant_id = p_tenant_id and d.area_id = p_area_id and d.archived_at is null
        union all
        select m.pos_x, m.pos_y, m.width, m.height from public.map_elements m
        where m.tenant_id = p_tenant_id and m.area_id = p_area_id) i
      where i.pos_x + i.width > p_grid_width or i.pos_y + i.height > p_grid_height) then
      perform private.manage_raise('map_conflict', 'bounds');
    end if;
    update public.areas a set name = v_name, grid_width = p_grid_width, grid_height = p_grid_height
    where a.id = p_area_id and a.tenant_id = p_tenant_id returning * into v_row;
    perform private.tables_notify(p_tenant_id, v_row.id, 'area', 'updated');
  end if;
  return v_row;
end $$;

-- p_to_index: the 0-based place in the tenant's order (drag, or up/down); clamped. Renumbers 1..n and returns the list.
create function public.manage_move_area(p_tenant_id uuid, p_area_id uuid, p_to_index int)
returns setof public.areas
language plpgsql security definer set search_path = '' as $$
declare
  v_ids uuid[];
  v_to int;
begin
  perform private.tables_begin(p_tenant_id);
  if p_to_index is null then perform private.manage_raise('invalid_input', 'to_index'); end if;
  select array_agg(a.id order by a.sort_order, a.created_at, a.id) into v_ids from public.areas a where a.tenant_id = p_tenant_id;
  if v_ids is null or array_position(v_ids, p_area_id) is null then perform private.manage_raise('not_found'); end if;
  v_to := least(greatest(p_to_index, 0), cardinality(v_ids) - 1);
  v_ids := array_remove(v_ids, p_area_id);
  v_ids := v_ids[1:v_to] || p_area_id || v_ids[v_to + 1:cardinality(v_ids)];
  update public.areas a set sort_order = o.n
  from unnest(v_ids) with ordinality o(id, n)
  where a.id = o.id and a.tenant_id = p_tenant_id and a.sort_order <> o.n;
  perform private.tables_notify(p_tenant_id, p_area_id, 'area', 'moved');
  return query select a.* from public.areas a where a.tenant_id = p_tenant_id order by a.sort_order, a.created_at, a.id;
end $$;

-- MG003 (detail tables | map_elements) while the area has active tables or map elements. Archived tables of the area
-- (kept for history) are detached first (area_id = null), so the foreign key's cascade never reaches them.
create function public.manage_delete_area(p_tenant_id uuid, p_area_id uuid)
returns uuid
language plpgsql security definer set search_path = '' as $$
begin
  perform private.tables_begin(p_tenant_id);
  perform 1 from public.areas a where a.id = p_area_id and a.tenant_id = p_tenant_id for update;
  if not found then perform private.manage_raise('not_found'); end if;
  if exists (select 1 from public.dining_tables d
             where d.tenant_id = p_tenant_id and d.area_id = p_area_id and d.archived_at is null) then
    perform private.manage_raise('area_not_empty', 'tables');
  end if;
  if exists (select 1 from public.map_elements m where m.tenant_id = p_tenant_id and m.area_id = p_area_id) then
    perform private.manage_raise('area_not_empty', 'map_elements');
  end if;
  update public.dining_tables d set area_id = null
  where d.tenant_id = p_tenant_id and d.area_id = p_area_id and d.archived_at is not null;
  delete from public.areas a where a.id = p_area_id and a.tenant_id = p_tenant_id;
  perform private.tables_notify(p_tenant_id, p_area_id, 'area', 'deleted');
  return p_area_id;
end $$;

-- ============================================================ tables
-- p_table_id null creates. An update replaces every field (the side panel), so it passes them all, and the version it
-- read. Moving to another area, or lowering the seats under a future booking, is refused while the table is in use /
-- booked (MG006). The label is trimmed and unique among the tenant's active tables (22023, detail label_taken).
create function public.manage_upsert_table(
  p_tenant_id uuid, p_table_id uuid, p_version timestamptz, p_area_id uuid, p_label text, p_seats int,
  p_shape text, p_width int, p_height int, p_pos_x int, p_pos_y int)
returns public.dining_tables
language plpgsql security definer set search_path = '' as $$
declare
  v_label text := btrim(p_label);
  v_old public.dining_tables;
  v_row public.dining_tables;
  v_use text;
  v_booking uuid;
begin
  perform private.tables_begin(p_tenant_id, true);
  if v_label is null or length(v_label) not between 1 and 40 or not private.manage_text_ok(v_label) then
    perform private.manage_raise('invalid_input', 'label');
  end if;
  if p_seats is null or p_seats not between 1 and 99 then perform private.manage_raise('invalid_input', 'seats'); end if;
  if p_shape is null or p_shape not in ('square', 'rectangle', 'stool') then perform private.manage_raise('invalid_input', 'shape'); end if;
  if p_width is null or p_width not between 1 and 20 then perform private.manage_raise('invalid_input', 'width'); end if;
  if p_height is null or p_height not between 1 and 20 then perform private.manage_raise('invalid_input', 'height'); end if;
  if p_shape = 'square' and p_width <> p_height then perform private.manage_raise('invalid_input', 'height'); end if;
  if p_shape = 'stool' and (p_width <> 1 or p_height <> 1) then perform private.manage_raise('invalid_input', 'width'); end if;
  if p_shape = 'stool' and p_seats <> 1 then perform private.manage_raise('invalid_input', 'seats'); end if;
  perform private.tables_check_position(p_pos_x, p_pos_y);
  if p_area_id is null or not exists (select 1 from public.areas a where a.id = p_area_id and a.tenant_id = p_tenant_id) then
    perform private.manage_raise('invalid_input', 'area_id');
  end if;

  if p_table_id is not null then
    if p_version is null then perform private.manage_raise('invalid_input', 'version'); end if;
    select * into v_old from public.dining_tables d
    where d.id = p_table_id and d.tenant_id = p_tenant_id and d.archived_at is null for no key update;
    if not found then perform private.manage_raise('not_found'); end if;
    if v_old.updated_at <> p_version then perform private.manage_raise('stale_version'); end if;
    if p_area_id is distinct from v_old.area_id then
      v_use := private.table_in_use(p_tenant_id, p_table_id);
      if v_use is not null then perform private.manage_raise('table_in_use', v_use); end if;
    end if;
    if p_seats < v_old.seats then
      v_booking := private.table_booking_over(p_tenant_id, p_table_id, p_seats);
      if v_booking is not null then perform private.manage_raise('table_in_use', 'seats:' || v_booking); end if;
    end if;
  end if;

  -- a fixed abuse cap, not a plan limit: at most 100 active tables per tenant (22023, detail too_many_tables)
  if p_table_id is null and (select count(*) from public.dining_tables d
                             where d.tenant_id = p_tenant_id and d.archived_at is null) >= 100 then
    perform private.manage_raise('invalid_input', 'too_many_tables');
  end if;
  perform private.tables_check_fit(p_tenant_id, p_area_id, p_table_id, p_pos_x, p_pos_y, p_width, p_height);
  if exists (select 1 from public.dining_tables d
             where d.tenant_id = p_tenant_id and d.label = v_label and d.archived_at is null
               and d.id is distinct from p_table_id) then
    perform private.manage_raise('invalid_input', 'label_taken');
  end if;

  begin
    if p_table_id is null then
      insert into public.dining_tables (tenant_id, area_id, label, seats, shape, width, height, pos_x, pos_y)
      values (p_tenant_id, p_area_id, v_label, p_seats, p_shape, p_width, p_height, p_pos_x, p_pos_y)
      returning * into v_row;
    else
      update public.dining_tables d
      set area_id = p_area_id, label = v_label, seats = p_seats, shape = p_shape, width = p_width, height = p_height,
          pos_x = p_pos_x, pos_y = p_pos_y
      where d.id = p_table_id and d.tenant_id = p_tenant_id returning * into v_row;
    end if;
  exception when unique_violation then
    perform private.manage_raise('invalid_input', 'label_taken');
  end;
  perform private.tables_notify(p_tenant_id, v_row.id, 'table', case when p_table_id is null then 'created' else 'updated' end);
  return v_row;
end $$;

-- Saving a drag: only the position changes (and the area, when p_area_id names another one: then the table must not
-- be in use). The size and everything else stay as they are.
create function public.manage_move_table(
  p_tenant_id uuid, p_table_id uuid, p_version timestamptz, p_pos_x int, p_pos_y int, p_area_id uuid default null)
returns public.dining_tables
language plpgsql security definer set search_path = '' as $$
declare
  v_peek uuid;
  v_old public.dining_tables;
  v_row public.dining_tables;
  v_area uuid;
  v_use text;
  v_heavy boolean;
begin
  perform private.manage_require(p_tenant_id, 'tables_admin');
  perform private.tables_check_position(p_pos_x, p_pos_y);
  if p_version is null then perform private.manage_raise('invalid_input', 'version'); end if;
  -- only a change of area has to decide "in use", and so takes the heavy locks (an unlocked peek decides which)
  select d.area_id into v_peek from public.dining_tables d
  where d.id = p_table_id and d.tenant_id = p_tenant_id and d.archived_at is null;
  v_heavy := p_area_id is not null and p_area_id is distinct from v_peek;
  perform private.tables_begin(p_tenant_id, v_heavy);

  select * into v_old from public.dining_tables d
  where d.id = p_table_id and d.tenant_id = p_tenant_id and d.archived_at is null for no key update;
  if not found then perform private.manage_raise('not_found'); end if;
  if v_old.updated_at <> p_version then perform private.manage_raise('stale_version'); end if;
  v_area := coalesce(p_area_id, v_old.area_id);
  if v_area is distinct from v_old.area_id then
    -- the area changed between the peek and the lock without the version changing: cannot happen, fail closed
    if not v_heavy then perform private.manage_raise('stale_version'); end if;
    v_use := private.table_in_use(p_tenant_id, p_table_id);
    if v_use is not null then perform private.manage_raise('table_in_use', v_use); end if;
  end if;
  perform private.tables_check_fit(p_tenant_id, v_area, p_table_id, p_pos_x, p_pos_y, v_old.width, v_old.height);
  update public.dining_tables d set area_id = v_area, pos_x = p_pos_x, pos_y = p_pos_y
  where d.id = p_table_id and d.tenant_id = p_tenant_id returning * into v_row;
  perform private.tables_notify(p_tenant_id, v_row.id, 'table', 'moved');
  return v_row;
end $$;

-- Q-W: a table that any order, reservation or queue entry references is ARCHIVED (archived_at set, never restorable,
-- gone from the map, the pickers and availability, its label free again); one nothing references is deleted. A table
-- in use is refused (MG006). Returns 'archived' or 'deleted'.
create function public.manage_delete_table(p_tenant_id uuid, p_table_id uuid)
returns text
language plpgsql security definer set search_path = '' as $$
declare v_use text;
begin
  perform private.tables_begin(p_tenant_id, true);
  perform 1 from public.dining_tables d
  where d.id = p_table_id and d.tenant_id = p_tenant_id and d.archived_at is null for update;
  if not found then perform private.manage_raise('not_found'); end if;
  v_use := private.table_in_use(p_tenant_id, p_table_id);
  if v_use is not null then perform private.manage_raise('table_in_use', v_use); end if;
  if private.table_has_history(p_tenant_id, p_table_id) then
    update public.dining_tables d set archived_at = now() where d.id = p_table_id and d.tenant_id = p_tenant_id;
    perform private.tables_notify(p_tenant_id, p_table_id, 'table', 'archived');
    return 'archived';
  end if;
  delete from public.dining_tables d where d.id = p_table_id and d.tenant_id = p_tenant_id;
  perform private.tables_notify(p_tenant_id, p_table_id, 'table', 'deleted');
  return 'deleted';
end $$;

-- ============================================================ map elements
-- kind: bar | wall | entrance; the label is optional (blank = none), 1 to 40 characters.
create function public.manage_upsert_map_element(
  p_tenant_id uuid, p_element_id uuid, p_version timestamptz, p_area_id uuid, p_kind text, p_label text,
  p_width int, p_height int, p_pos_x int, p_pos_y int)
returns public.map_elements
language plpgsql security definer set search_path = '' as $$
declare
  v_label text := nullif(btrim(coalesce(p_label, '')), '');
  v_old public.map_elements;
  v_row public.map_elements;
begin
  perform private.tables_begin(p_tenant_id);
  if p_kind is null or p_kind not in ('bar', 'wall', 'entrance') then perform private.manage_raise('invalid_input', 'kind'); end if;
  if v_label is not null and (length(v_label) > 40 or not private.manage_text_ok(v_label)) then
    perform private.manage_raise('invalid_input', 'label');
  end if;
  if p_width is null or p_width not between 1 and 200 then perform private.manage_raise('invalid_input', 'width'); end if;
  if p_height is null or p_height not between 1 and 200 then perform private.manage_raise('invalid_input', 'height'); end if;
  perform private.tables_check_position(p_pos_x, p_pos_y);
  if p_area_id is null or not exists (select 1 from public.areas a where a.id = p_area_id and a.tenant_id = p_tenant_id) then
    perform private.manage_raise('invalid_input', 'area_id');
  end if;

  if p_element_id is not null then
    if p_version is null then perform private.manage_raise('invalid_input', 'version'); end if;
    select * into v_old from public.map_elements m where m.id = p_element_id and m.tenant_id = p_tenant_id for no key update;
    if not found then perform private.manage_raise('not_found'); end if;
    if v_old.updated_at <> p_version then perform private.manage_raise('stale_version'); end if;
  end if;
  -- a fixed abuse cap: at most 100 map elements per area (a create, or a move into another area)
  if (p_element_id is null or p_area_id is distinct from v_old.area_id)
     and (select count(*) from public.map_elements m where m.tenant_id = p_tenant_id and m.area_id = p_area_id) >= 100 then
    perform private.manage_raise('invalid_input', 'too_many_map_elements');
  end if;
  perform private.tables_check_fit(p_tenant_id, p_area_id, p_element_id, p_pos_x, p_pos_y, p_width, p_height);

  if p_element_id is null then
    insert into public.map_elements (tenant_id, area_id, kind, pos_x, pos_y, width, height, label)
    values (p_tenant_id, p_area_id, p_kind, p_pos_x, p_pos_y, p_width, p_height, v_label)
    returning * into v_row;
  else
    update public.map_elements m
    set area_id = p_area_id, kind = p_kind, label = v_label, width = p_width, height = p_height,
        pos_x = p_pos_x, pos_y = p_pos_y
    where m.id = p_element_id and m.tenant_id = p_tenant_id returning * into v_row;
  end if;
  perform private.tables_notify(p_tenant_id, v_row.id, 'map_element', case when p_element_id is null then 'created' else 'updated' end);
  return v_row;
end $$;

create function public.manage_move_map_element(
  p_tenant_id uuid, p_element_id uuid, p_version timestamptz, p_pos_x int, p_pos_y int, p_area_id uuid default null)
returns public.map_elements
language plpgsql security definer set search_path = '' as $$
declare
  v_old public.map_elements;
  v_row public.map_elements;
begin
  perform private.tables_begin(p_tenant_id);
  perform private.tables_check_position(p_pos_x, p_pos_y);
  if p_version is null then perform private.manage_raise('invalid_input', 'version'); end if;
  select * into v_old from public.map_elements m where m.id = p_element_id and m.tenant_id = p_tenant_id for no key update;
  if not found then perform private.manage_raise('not_found'); end if;
  if v_old.updated_at <> p_version then perform private.manage_raise('stale_version'); end if;
  if p_area_id is distinct from v_old.area_id and p_area_id is not null
     and (select count(*) from public.map_elements m where m.tenant_id = p_tenant_id and m.area_id = p_area_id) >= 100 then
    perform private.manage_raise('invalid_input', 'too_many_map_elements');
  end if;
  perform private.tables_check_fit(p_tenant_id, coalesce(p_area_id, v_old.area_id), p_element_id, p_pos_x, p_pos_y, v_old.width, v_old.height);
  update public.map_elements m set area_id = coalesce(p_area_id, m.area_id), pos_x = p_pos_x, pos_y = p_pos_y
  where m.id = p_element_id and m.tenant_id = p_tenant_id returning * into v_row;
  perform private.tables_notify(p_tenant_id, v_row.id, 'map_element', 'moved');
  return v_row;
end $$;

create function public.manage_delete_map_element(p_tenant_id uuid, p_element_id uuid)
returns uuid
language plpgsql security definer set search_path = '' as $$
begin
  perform private.tables_begin(p_tenant_id);
  delete from public.map_elements m where m.id = p_element_id and m.tenant_id = p_tenant_id;
  if not found then perform private.manage_raise('not_found'); end if;
  perform private.tables_notify(p_tenant_id, p_element_id, 'map_element', 'deleted');
  return p_element_id;
end $$;

revoke all on function
  public.manage_upsert_area(uuid, uuid, timestamptz, text, int, int), public.manage_move_area(uuid, uuid, int),
  public.manage_delete_area(uuid, uuid),
  public.manage_upsert_table(uuid, uuid, timestamptz, uuid, text, int, text, int, int, int, int),
  public.manage_move_table(uuid, uuid, timestamptz, int, int, uuid), public.manage_delete_table(uuid, uuid),
  public.manage_upsert_map_element(uuid, uuid, timestamptz, uuid, text, text, int, int, int, int),
  public.manage_move_map_element(uuid, uuid, timestamptz, int, int, uuid), public.manage_delete_map_element(uuid, uuid)
  from public, anon;
grant execute on function
  public.manage_upsert_area(uuid, uuid, timestamptz, text, int, int), public.manage_move_area(uuid, uuid, int),
  public.manage_delete_area(uuid, uuid),
  public.manage_upsert_table(uuid, uuid, timestamptz, uuid, text, int, text, int, int, int, int),
  public.manage_move_table(uuid, uuid, timestamptz, int, int, uuid), public.manage_delete_table(uuid, uuid),
  public.manage_upsert_map_element(uuid, uuid, timestamptz, uuid, text, text, int, int, int, int),
  public.manage_move_map_element(uuid, uuid, timestamptz, int, int, uuid), public.manage_delete_map_element(uuid, uuid)
  to authenticated;
