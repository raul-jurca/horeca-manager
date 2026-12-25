-- Spec 006 amendment 1 (part 006f), task F1, migration 1 of 3: the restaurant activity log, write side.
--
--   A. public.tenant_activity: the append-only log (AC 2). Every grant is revoked, RLS is on with no policy: it is read
--      only through manage_activity_feed and manage_order_timeline (migration 2), and written only by the trigger
--      functions below (AC 3).
--   B. private.activity_actor, private.activity_muted: who did it (AC 6) and the seeding mute (AC 4).
--   C. The statement triggers (AC 4, 5): one AFTER ... FOR EACH STATEMENT trigger per source table and event that has an
--      action, each with REFERENCING transition tables. The trigger functions are security definers with search_path ''
--      that only insert. A failed insert rolls the source write back (fail closed, AC 11).
--   D. TRUNCATE revoked on the seven source tables (statement triggers do not see it).
--   E. private.tenant_has_rows skips tenant_activity; private.prune_tenant_activity (AC 9); the event-table indexes (AC 8).
--
-- Summary format: an event holds plain values ({"label": "T4", "seats": 4}); a change holds only the changed fields as
-- {"field": {"from": a, "to": b}}. Money is in minor units next to its "currency".
--
-- Not logged, on purpose (the spec names no action): deleting an order, a payment or a payment line, and changes that only
-- touch version, updated_at, bumped_at, ready_at or served_at, an area's sort_order or an unarchived table (never happens).
-- orders and payments are never deleted (their foreign keys restrict, and the demo reset is muted).

-- ============================================================ A. the table
create table public.tenant_activity (
  id bigint generated always as identity primary key,
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  occurred_at timestamptz not null default now(),
  -- the user who acted. No foreign key: the log survives a removed member.
  actor_user_id uuid,
  actor_kind text not null check (actor_kind in ('member', 'admin', 'system', 'guest')),
  -- snapshots at write time (AC 6): the role and the display name the actor had then
  actor_role text,
  actor_name text,
  action text not null check (action in (
    'order_opened', 'guests_changed', 'bill_requested', 'bill_request_cleared', 'split_set', 'split_cleared',
    'order_closed', 'order_cancelled', 'order_moved',
    'lines_added', 'line_changed', 'line_removed', 'lines_sent', 'lines_status', 'ticket_bumped', 'ticket_recalled',
    'line_voided',
    'payment_recorded', 'payment_voided',
    'table_created', 'table_renamed', 'table_moved', 'table_resized', 'seats_changed', 'table_archived', 'table_deleted',
    'area_created', 'area_renamed', 'area_resized', 'area_deleted',
    'element_added', 'element_moved', 'element_removed')),
  entity text not null check (entity in ('order', 'order_line', 'payment', 'table', 'area', 'map_element')),
  -- no foreign keys on these three: history survives deletes and archives
  order_id uuid,
  table_id uuid,
  entity_id uuid,
  -- the label the table had when the row was written
  table_label text,
  summary jsonb not null default '{}'::jsonb check (jsonb_typeof(summary) = 'object'),
  constraint tenant_activity_admin_has_user check (actor_kind <> 'admin' or actor_user_id is not null)
);
create index tenant_activity_tenant_time_idx on public.tenant_activity (tenant_id, occurred_at desc, id desc);
create index tenant_activity_order_idx on public.tenant_activity (tenant_id, order_id, occurred_at) where order_id is not null;
create index tenant_activity_table_idx on public.tenant_activity (tenant_id, table_id, occurred_at) where table_id is not null;
create index tenant_activity_actor_idx on public.tenant_activity (tenant_id, actor_user_id, occurred_at);

-- No client touches the table, not even to read it: a direct select would skip /manage's re-auth (ADR 0016).
alter table public.tenant_activity enable row level security;
revoke all on table public.tenant_activity from public, anon, authenticated, service_role;
revoke all on sequence public.tenant_activity_id_seq from public, anon, authenticated, service_role;

-- ============================================================ B. actor and mute
-- The actor of the statement running now, for a row of this tenant (AC 6). auth.uid() reads request.jwt.claims, which a
-- chain of definer functions does not change, so this is the user who called the outer function.
--   no uid                                 -> system (the service role, jobs)
--   uid is an active member of the tenant  -> member, role and display name now
--   uid is a platform admin (not a member) -> admin, no role, the fixed label "Platform admin"
--   any other uid                          -> member, the uid kept, role and name null
create function private.activity_actor(p_tenant_id uuid)
returns table (user_id uuid, kind text, role text, name text)
language sql stable set search_path = '' as $$
  with u as (select auth.uid() as id)
  select u.id,
    case when u.id is null then 'system'
         when m.user_id is null and exists (select 1 from private.platform_admins a where a.user_id = u.id) then 'admin'
         else 'member' end,
    case when u.id is not null and m.user_id is not null then m.role::text end,
    case when u.id is null then null
         when m.user_id is not null then m.display_name
         when exists (select 1 from private.platform_admins a where a.user_id = u.id) then 'Platform admin'
    end
  from u
  left join public.tenant_members m
    on m.tenant_id = p_tenant_id and m.user_id = u.id and m.active;
$$;
revoke all on function private.activity_actor(uuid) from public, anon, authenticated, service_role;

-- Seeding and the demo reset do not write the log (AC 4). The flags mute only for a trusted caller: a client role
-- (anon, authenticated) that sets them anyway is still logged. Inside a security definer function current_user is the
-- function owner, so the role the session runs as is read from the `role` setting (PostgREST sets it per request).
create function private.activity_muted() returns boolean
language sql stable set search_path = '' as $$
  select (coalesce(current_setting('app.seeding', true), '') = 'on' or coalesce(current_setting('app.demo_reset', true), '') = 'on')
    and coalesce(nullif(current_setting('role', true), ''), 'none') not in ('anon', 'authenticated')
    and current_user not in ('anon', 'authenticated');
$$;
revoke all on function private.activity_muted() from public, anon, authenticated, service_role;

-- ---- small helpers for the summaries
-- {"from": a, "to": b} when they differ, else null.
create function private.activity_ft(p_from anyelement, p_to anyelement) returns jsonb
language sql immutable set search_path = '' as $$
  select case when p_from is distinct from p_to then jsonb_build_object('from', to_jsonb(p_from), 'to', to_jsonb(p_to)) end;
$$;
-- an object without its null-valued top-level keys (the fields that did not change)
create function private.activity_compact(p_obj jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select coalesce(jsonb_object_agg(e.key, e.value), '{}'::jsonb) from jsonb_each(p_obj) e where e.value <> 'null'::jsonb;
$$;
-- the currency of an order: its lines', else the restaurant's
create function private.activity_currency(p_tenant_id uuid, p_order_id uuid) returns text
language sql stable set search_path = '' as $$
  select coalesce(
    (select min(l.currency) from public.order_lines l where l.tenant_id = p_tenant_id and l.order_id = p_order_id),
    (select t.currency from public.tenants t where t.id = p_tenant_id));
$$;
revoke all on function private.activity_ft(anyelement, anyelement), private.activity_compact(jsonb),
  private.activity_currency(uuid, uuid) from public, anon, authenticated, service_role;

-- ============================================================ C. the trigger functions
-- Every function: muted? nothing to log? write. The last statement of each is the same insert: the events (ev) get their
-- actor, resolved once per tenant of the statement, and the order's table (id and label now). A DELETE function skips a
-- tenant that is being deleted (the cascade has already removed it, and the foreign key would refuse the row).

-- ---------------------------------------------------------------- orders
create function private.activity_orders_ins() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if private.activity_muted() then return null; end if;
  with ev as (
    select n.tenant_id, 'order_opened'::text as action, 'order'::text as entity, n.id as order_id, n.id as entity_id,
           jsonb_build_object('table', d.label, 'guests', n.guest_count) as summary
    from new_rows n
    left join public.dining_tables d on d.tenant_id = n.tenant_id and d.id = n.table_id),
  actors as materialized (
    select t.tenant_id, a.* from (select distinct tenant_id from ev) t cross join lateral private.activity_actor(t.tenant_id) a)
  insert into public.tenant_activity (tenant_id, actor_user_id, actor_kind, actor_role, actor_name, action, entity,
    order_id, table_id, entity_id, table_label, summary)
  select e.tenant_id, a.user_id, a.kind, a.role, a.name, e.action, e.entity, e.order_id, o.table_id, e.entity_id, d.label, e.summary
  from ev e
  join actors a on a.tenant_id = e.tenant_id
  left join public.orders o on o.tenant_id = e.tenant_id and o.id = e.order_id
  left join public.dining_tables d on d.tenant_id = o.tenant_id and d.id = o.table_id;
  return null;
end $$;

create function private.activity_orders_upd() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if private.activity_muted() then return null; end if;
  with j as (
    select n.tenant_id, n.id, n.status, n.guest_count, n.bill_requested_at, n.split_parts, n.split_base_minor, n.split_seq,
           o.status as o_status, o.guest_count as o_guest_count, o.bill_requested_at as o_bill, o.split_parts as o_parts,
           o.split_base_minor as o_base, o.split_seq as o_seq
    from new_rows n join old_rows o on o.id = n.id),
  ev as (
    select tenant_id, 'guests_changed'::text as action, id as order_id,
           jsonb_build_object('guests', private.activity_ft(o_guest_count, guest_count)) as summary
    from j where o_guest_count <> guest_count
    union all
    select tenant_id, 'bill_requested', id, '{}'::jsonb from j where o_bill is null and bill_requested_at is not null
    union all
    select tenant_id, 'bill_request_cleared', id, '{}'::jsonb from j where o_bill is not null and bill_requested_at is null
    union all
    select tenant_id, 'split_set', id,
           jsonb_build_object('parts', split_parts, 'base_minor', split_base_minor,
                              'currency', private.activity_currency(tenant_id, id))
    from j where split_parts is not null
      and (o_parts is distinct from split_parts or o_base is distinct from split_base_minor or o_seq <> split_seq)
    union all
    select tenant_id, 'split_cleared', id, jsonb_build_object('parts', o_parts) from j where o_parts is not null and split_parts is null
    union all
    select tenant_id, 'order_closed', id,
           jsonb_build_object('total_minor', private.order_total_minor(id), 'paid_minor', private.order_paid_minor(id),
             'tips_minor', (select coalesce(sum(p.tip_minor), 0) from public.payments p
                            where p.tenant_id = j.tenant_id and p.order_id = j.id and p.voided_at is null),
             'currency', private.activity_currency(tenant_id, id))
    from j where o_status = 'open' and status = 'closed'
    union all
    select tenant_id, 'order_cancelled', id, '{}'::jsonb from j where o_status = 'open' and status = 'cancelled'),
  actors as materialized (
    select t.tenant_id, a.* from (select distinct tenant_id from ev) t cross join lateral private.activity_actor(t.tenant_id) a)
  insert into public.tenant_activity (tenant_id, actor_user_id, actor_kind, actor_role, actor_name, action, entity,
    order_id, table_id, entity_id, table_label, summary)
  select e.tenant_id, a.user_id, a.kind, a.role, a.name, e.action, 'order', e.order_id, o.table_id, e.order_id, d.label, e.summary
  from ev e
  join actors a on a.tenant_id = e.tenant_id
  left join public.orders o on o.tenant_id = e.tenant_id and o.id = e.order_id
  left join public.dining_tables d on d.tenant_id = o.tenant_id and d.id = o.table_id;
  return null;
end $$;

-- ---------------------------------------------------------------- order_lines
create function private.activity_lines_ins() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if private.activity_muted() then return null; end if;
  with ev as (
    select n.tenant_id, n.order_id, 'lines_added'::text as action,
           case when count(*) = 1 then (array_agg(n.id))[1] end as entity_id,
           jsonb_build_object('count', count(*), 'currency', min(n.currency),
             'items', jsonb_agg(jsonb_build_object('name', n.name, 'quantity', n.quantity,
                                                   'unit_price_minor', n.unit_price_minor) order by n.name)) as summary
    from new_rows n group by n.tenant_id, n.order_id),
  actors as materialized (
    select t.tenant_id, a.* from (select distinct tenant_id from ev) t cross join lateral private.activity_actor(t.tenant_id) a)
  insert into public.tenant_activity (tenant_id, actor_user_id, actor_kind, actor_role, actor_name, action, entity,
    order_id, table_id, entity_id, table_label, summary)
  select e.tenant_id, a.user_id, a.kind, a.role, a.name, e.action, 'order_line', e.order_id, o.table_id, e.entity_id, d.label, e.summary
  from ev e
  join actors a on a.tenant_id = e.tenant_id
  left join public.orders o on o.tenant_id = e.tenant_id and o.id = e.order_id
  left join public.dining_tables d on d.tenant_id = o.tenant_id and d.id = o.table_id;
  return null;
end $$;

create function private.activity_lines_upd() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if private.activity_muted() then return null; end if;
  with j as (
    select n.tenant_id, n.id, n.order_id, n.name, n.station, n.quantity, n.unit_price_minor, n.currency, n.note, n.status,
           n.send_batch, n.bumped_at, n.void_reason,
           o.status as o_status, o.quantity as o_quantity, o.note as o_note, o.bumped_at as o_bumped
    from new_rows n join old_rows o on o.id = n.id),
  ev as (
    -- one row per order, station and batch (never per line)
    select tenant_id, order_id, 'lines_sent'::text as action, case when count(*) = 1 then (array_agg(id))[1] end as entity_id,
           jsonb_build_object('station', station, 'batch', send_batch, 'count', count(*)) as summary
    from j where o_status = 'draft' and status in ('sent', 'preparing', 'ready', 'served')
    group by tenant_id, order_id, station, send_batch
    union all
    select tenant_id, order_id, 'lines_status', case when count(*) = 1 then (array_agg(id))[1] end,
           jsonb_build_object('station', station, 'from', o_status, 'to', status, 'count', count(*))
    from j where o_status <> 'draft' and o_status <> status and status in ('preparing', 'ready', 'served')
    group by tenant_id, order_id, station, o_status, status
    union all
    select tenant_id, order_id, 'line_voided', id,
           jsonb_build_object('name', name, 'quantity', quantity, 'amount_minor', quantity::bigint * unit_price_minor,
                              'currency', currency, 'reason', void_reason)
    from j where status = 'voided' and o_status <> 'voided'
    union all
    select tenant_id, order_id, 'line_changed', id,
           jsonb_build_object('name', name) || private.activity_compact(jsonb_build_object(
             'quantity', private.activity_ft(o_quantity, quantity),
             'note_changed', case when note is distinct from o_note then to_jsonb(true) end))
    from j where quantity <> o_quantity or note is distinct from o_note
    union all
    select tenant_id, order_id, 'ticket_bumped', case when count(*) = 1 then (array_agg(id))[1] end,
           jsonb_build_object('station', station, 'batch', send_batch, 'count', count(*))
    from j where o_bumped is null and bumped_at is not null
    group by tenant_id, order_id, station, send_batch
    union all
    select tenant_id, order_id, 'ticket_recalled', case when count(*) = 1 then (array_agg(id))[1] end,
           jsonb_build_object('station', station, 'batch', send_batch, 'count', count(*))
    from j where o_bumped is not null and bumped_at is null
    group by tenant_id, order_id, station, send_batch),
  actors as materialized (
    select t.tenant_id, a.* from (select distinct tenant_id from ev) t cross join lateral private.activity_actor(t.tenant_id) a)
  insert into public.tenant_activity (tenant_id, actor_user_id, actor_kind, actor_role, actor_name, action, entity,
    order_id, table_id, entity_id, table_label, summary)
  select e.tenant_id, a.user_id, a.kind, a.role, a.name, e.action, 'order_line', e.order_id, o.table_id, e.entity_id, d.label, e.summary
  from ev e
  join actors a on a.tenant_id = e.tenant_id
  left join public.orders o on o.tenant_id = e.tenant_id and o.id = e.order_id
  left join public.dining_tables d on d.tenant_id = o.tenant_id and d.id = o.table_id;
  return null;
end $$;

-- Every deleted line is logged, whatever its status (the POS only deletes drafts; the status is in the summary).
create function private.activity_lines_del() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if private.activity_muted() then return null; end if;
  with ev as (
    select n.tenant_id, n.order_id, 'line_removed'::text as action,
           case when count(*) = 1 then (array_agg(n.id))[1] end as entity_id,
           jsonb_build_object('count', count(*), 'currency', min(n.currency),
             'items', jsonb_agg(jsonb_build_object('name', n.name, 'quantity', n.quantity, 'status', n.status) order by n.name)) as summary
    from old_rows n
    where exists (select 1 from public.tenants t where t.id = n.tenant_id)
    group by n.tenant_id, n.order_id),
  actors as materialized (
    select t.tenant_id, a.* from (select distinct tenant_id from ev) t cross join lateral private.activity_actor(t.tenant_id) a)
  insert into public.tenant_activity (tenant_id, actor_user_id, actor_kind, actor_role, actor_name, action, entity,
    order_id, table_id, entity_id, table_label, summary)
  select e.tenant_id, a.user_id, a.kind, a.role, a.name, e.action, 'order_line', e.order_id, o.table_id, e.entity_id, d.label, e.summary
  from ev e
  join actors a on a.tenant_id = e.tenant_id
  left join public.orders o on o.tenant_id = e.tenant_id and o.id = e.order_id
  left join public.dining_tables d on d.tenant_id = o.tenant_id and d.id = o.table_id;
  return null;
end $$;

-- ---------------------------------------------------------------- payments, payment_lines
create function private.activity_payments_ins() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if private.activity_muted() then return null; end if;
  with ev as (
    select n.tenant_id, n.order_id, n.id as entity_id, 'payment_recorded'::text as action,
           jsonb_build_object('amount_minor', n.amount_minor, 'tip_minor', n.tip_minor,
                              'currency', private.activity_currency(n.tenant_id, n.order_id),
                              'method', n.method, 'kind', n.kind)
             || case when n.split_part is not null then jsonb_build_object('split_part', n.split_part) else '{}'::jsonb end as summary
    from new_rows n),
  actors as materialized (
    select t.tenant_id, a.* from (select distinct tenant_id from ev) t cross join lateral private.activity_actor(t.tenant_id) a)
  insert into public.tenant_activity (tenant_id, actor_user_id, actor_kind, actor_role, actor_name, action, entity,
    order_id, table_id, entity_id, table_label, summary)
  select e.tenant_id, a.user_id, a.kind, a.role, a.name, e.action, 'payment', e.order_id, o.table_id, e.entity_id, d.label, e.summary
  from ev e
  join actors a on a.tenant_id = e.tenant_id
  left join public.orders o on o.tenant_id = e.tenant_id and o.id = e.order_id
  left join public.dining_tables d on d.tenant_id = o.tenant_id and d.id = o.table_id;
  return null;
end $$;

create function private.activity_payments_upd() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if private.activity_muted() then return null; end if;
  with ev as (
    select n.tenant_id, n.order_id, n.id as entity_id, 'payment_voided'::text as action,
           jsonb_build_object('amount_minor', n.amount_minor, 'tip_minor', n.tip_minor,
                              'currency', private.activity_currency(n.tenant_id, n.order_id), 'reason', n.void_reason) as summary
    from new_rows n join old_rows o on o.id = n.id
    where o.voided_at is null and n.voided_at is not null),
  actors as materialized (
    select t.tenant_id, a.* from (select distinct tenant_id from ev) t cross join lateral private.activity_actor(t.tenant_id) a)
  insert into public.tenant_activity (tenant_id, actor_user_id, actor_kind, actor_role, actor_name, action, entity,
    order_id, table_id, entity_id, table_label, summary)
  select e.tenant_id, a.user_id, a.kind, a.role, a.name, e.action, 'payment', e.order_id, o.table_id, e.entity_id, d.label, e.summary
  from ev e
  join actors a on a.tenant_id = e.tenant_id
  left join public.orders o on o.tenant_id = e.tenant_id and o.id = e.order_id
  left join public.dining_tables d on d.tenant_id = o.tenant_id and d.id = o.table_id;
  return null;
end $$;

-- A payment for items inserts its payments row first and its payment_lines right after, so the payment_recorded row of
-- the payments trigger cannot know the item count yet. This trigger completes that one row (same transaction only) with
-- "items": the units paid. It writes no row of its own, so every payment is logged exactly once, also one without lines.
create function private.activity_payment_lines_ins() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if private.activity_muted() then return null; end if;
  update public.tenant_activity a
  set summary = a.summary || jsonb_build_object('items', x.units)
  from (select pl.tenant_id, pl.payment_id, sum(pl.quantity)::int as units
        from new_rows pl group by pl.tenant_id, pl.payment_id) x
  where a.tenant_id = x.tenant_id and a.entity = 'payment' and a.action = 'payment_recorded' and a.entity_id = x.payment_id
    and a.occurred_at = now() and not (a.summary ? 'items');
  return null;
end $$;

-- ---------------------------------------------------------------- dining_tables
create function private.activity_tables_ins() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if private.activity_muted() then return null; end if;
  with ev as (
    select n.tenant_id, n.id as table_id, n.label, 'table_created'::text as action,
           jsonb_build_object('label', n.label, 'seats', n.seats, 'area', ar.name, 'shape', n.shape) as summary
    from new_rows n
    left join public.areas ar on ar.tenant_id = n.tenant_id and ar.id = n.area_id),
  actors as materialized (
    select t.tenant_id, a.* from (select distinct tenant_id from ev) t cross join lateral private.activity_actor(t.tenant_id) a)
  insert into public.tenant_activity (tenant_id, actor_user_id, actor_kind, actor_role, actor_name, action, entity,
    table_id, entity_id, table_label, summary)
  select e.tenant_id, a.user_id, a.kind, a.role, a.name, e.action, 'table', e.table_id, e.table_id, e.label, e.summary
  from ev e join actors a on a.tenant_id = e.tenant_id;
  return null;
end $$;

create function private.activity_tables_upd() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if private.activity_muted() then return null; end if;
  with j as (
    select n.tenant_id, n.id, n.label, n.seats, n.shape, n.width, n.height, n.pos_x, n.pos_y, n.area_id, n.archived_at,
           o.label as o_label, o.seats as o_seats, o.shape as o_shape, o.width as o_width, o.height as o_height,
           o.pos_x as o_x, o.pos_y as o_y, o.area_id as o_area, o.archived_at as o_archived,
           oa.name as o_area_name, na.name as n_area_name
    from new_rows n join old_rows o on o.id = n.id
    left join public.areas oa on oa.tenant_id = o.tenant_id and oa.id = o.area_id
    left join public.areas na on na.tenant_id = n.tenant_id and na.id = n.area_id),
  ev as (
    select tenant_id, id, label, 'table_renamed'::text as action, jsonb_build_object('label', private.activity_ft(o_label, label)) as summary
    from j where o_label <> label
    union all
    select tenant_id, id, label, 'table_moved',
           private.activity_compact(jsonb_build_object('area', private.activity_ft(o_area_name, n_area_name),
             'x', private.activity_ft(o_x, pos_x), 'y', private.activity_ft(o_y, pos_y)))
    from j where o_area is distinct from area_id or o_x <> pos_x or o_y <> pos_y
    union all
    select tenant_id, id, label, 'table_resized',
           private.activity_compact(jsonb_build_object('shape', private.activity_ft(o_shape, shape),
             'w', private.activity_ft(o_width, width), 'h', private.activity_ft(o_height, height)))
    from j where o_shape <> shape or o_width <> width or o_height <> height
    union all
    select tenant_id, id, label, 'seats_changed', jsonb_build_object('seats', private.activity_ft(o_seats, seats))
    from j where o_seats <> seats
    union all
    select tenant_id, id, label, 'table_archived', '{}'::jsonb from j where o_archived is null and archived_at is not null),
  actors as materialized (
    select t.tenant_id, a.* from (select distinct tenant_id from ev) t cross join lateral private.activity_actor(t.tenant_id) a)
  insert into public.tenant_activity (tenant_id, actor_user_id, actor_kind, actor_role, actor_name, action, entity,
    table_id, entity_id, table_label, summary)
  select e.tenant_id, a.user_id, a.kind, a.role, a.name, e.action, 'table', e.id, e.id, e.label, e.summary
  from ev e join actors a on a.tenant_id = e.tenant_id;
  return null;
end $$;

create function private.activity_tables_del() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if private.activity_muted() then return null; end if;
  with ev as (
    select n.tenant_id, n.id as table_id, n.label, 'table_deleted'::text as action,
           jsonb_build_object('label', n.label, 'seats', n.seats, 'area', ar.name) as summary
    from old_rows n
    left join public.areas ar on ar.tenant_id = n.tenant_id and ar.id = n.area_id
    where exists (select 1 from public.tenants t where t.id = n.tenant_id)),
  actors as materialized (
    select t.tenant_id, a.* from (select distinct tenant_id from ev) t cross join lateral private.activity_actor(t.tenant_id) a)
  insert into public.tenant_activity (tenant_id, actor_user_id, actor_kind, actor_role, actor_name, action, entity,
    table_id, entity_id, table_label, summary)
  select e.tenant_id, a.user_id, a.kind, a.role, a.name, e.action, 'table', e.table_id, e.table_id, e.label, e.summary
  from ev e join actors a on a.tenant_id = e.tenant_id;
  return null;
end $$;

-- ---------------------------------------------------------------- areas
create function private.activity_areas_ins() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if private.activity_muted() then return null; end if;
  with ev as (
    select n.tenant_id, n.id, 'area_created'::text as action,
           jsonb_build_object('name', n.name, 'grid_width', n.grid_width, 'grid_height', n.grid_height) as summary
    from new_rows n),
  actors as materialized (
    select t.tenant_id, a.* from (select distinct tenant_id from ev) t cross join lateral private.activity_actor(t.tenant_id) a)
  insert into public.tenant_activity (tenant_id, actor_user_id, actor_kind, actor_role, actor_name, action, entity, entity_id, summary)
  select e.tenant_id, a.user_id, a.kind, a.role, a.name, e.action, 'area', e.id, e.summary
  from ev e join actors a on a.tenant_id = e.tenant_id;
  return null;
end $$;

create function private.activity_areas_upd() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if private.activity_muted() then return null; end if;
  with j as (
    select n.tenant_id, n.id, n.name, n.grid_width, n.grid_height,
           o.name as o_name, o.grid_width as o_w, o.grid_height as o_h
    from new_rows n join old_rows o on o.id = n.id),
  ev as (
    select tenant_id, id, 'area_renamed'::text as action, jsonb_build_object('name', private.activity_ft(o_name, name)) as summary
    from j where o_name <> name
    union all
    select tenant_id, id, 'area_resized', jsonb_build_object('name', name) || private.activity_compact(jsonb_build_object(
      'grid_width', private.activity_ft(o_w, grid_width), 'grid_height', private.activity_ft(o_h, grid_height)))
    from j where o_w <> grid_width or o_h <> grid_height),
  actors as materialized (
    select t.tenant_id, a.* from (select distinct tenant_id from ev) t cross join lateral private.activity_actor(t.tenant_id) a)
  insert into public.tenant_activity (tenant_id, actor_user_id, actor_kind, actor_role, actor_name, action, entity, entity_id, summary)
  select e.tenant_id, a.user_id, a.kind, a.role, a.name, e.action, 'area', e.id, e.summary
  from ev e join actors a on a.tenant_id = e.tenant_id;
  return null;
end $$;

create function private.activity_areas_del() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if private.activity_muted() then return null; end if;
  with ev as (
    select n.tenant_id, n.id, 'area_deleted'::text as action, jsonb_build_object('name', n.name) as summary
    from old_rows n where exists (select 1 from public.tenants t where t.id = n.tenant_id)),
  actors as materialized (
    select t.tenant_id, a.* from (select distinct tenant_id from ev) t cross join lateral private.activity_actor(t.tenant_id) a)
  insert into public.tenant_activity (tenant_id, actor_user_id, actor_kind, actor_role, actor_name, action, entity, entity_id, summary)
  select e.tenant_id, a.user_id, a.kind, a.role, a.name, e.action, 'area', e.id, e.summary
  from ev e join actors a on a.tenant_id = e.tenant_id;
  return null;
end $$;

-- ---------------------------------------------------------------- map_elements
create function private.activity_elements_ins() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if private.activity_muted() then return null; end if;
  with ev as (
    select n.tenant_id, n.id, 'element_added'::text as action,
           jsonb_strip_nulls(jsonb_build_object('kind', n.kind, 'label', n.label, 'area', ar.name,
             'x', n.pos_x, 'y', n.pos_y, 'w', n.width, 'h', n.height)) as summary
    from new_rows n
    left join public.areas ar on ar.tenant_id = n.tenant_id and ar.id = n.area_id),
  actors as materialized (
    select t.tenant_id, a.* from (select distinct tenant_id from ev) t cross join lateral private.activity_actor(t.tenant_id) a)
  insert into public.tenant_activity (tenant_id, actor_user_id, actor_kind, actor_role, actor_name, action, entity, entity_id, summary)
  select e.tenant_id, a.user_id, a.kind, a.role, a.name, e.action, 'map_element', e.id, e.summary
  from ev e join actors a on a.tenant_id = e.tenant_id;
  return null;
end $$;

-- element_moved also carries a resize, a relabel or a change of kind (the spec has no separate action for them).
create function private.activity_elements_upd() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if private.activity_muted() then return null; end if;
  with j as (
    select n.tenant_id, n.id, n.kind, n.label, n.pos_x, n.pos_y, n.width, n.height, n.area_id,
           o.kind as o_kind, o.label as o_label, o.pos_x as o_x, o.pos_y as o_y, o.width as o_w, o.height as o_h, o.area_id as o_area,
           oa.name as o_area_name, na.name as n_area_name
    from new_rows n join old_rows o on o.id = n.id
    left join public.areas oa on oa.tenant_id = o.tenant_id and oa.id = o.area_id
    left join public.areas na on na.tenant_id = n.tenant_id and na.id = n.area_id),
  ev as (
    select tenant_id, id, 'element_moved'::text as action,
           jsonb_build_object('kind', kind) || private.activity_compact(jsonb_build_object(
             'area', private.activity_ft(o_area_name, n_area_name), 'x', private.activity_ft(o_x, pos_x),
             'y', private.activity_ft(o_y, pos_y), 'w', private.activity_ft(o_w, width), 'h', private.activity_ft(o_h, height),
             'label', private.activity_ft(o_label, label), 'kind_changed', private.activity_ft(o_kind, kind))) as summary
    from j
    where o_area is distinct from area_id or o_x <> pos_x or o_y <> pos_y or o_w <> width or o_h <> height
       or o_label is distinct from label or o_kind <> kind),
  actors as materialized (
    select t.tenant_id, a.* from (select distinct tenant_id from ev) t cross join lateral private.activity_actor(t.tenant_id) a)
  insert into public.tenant_activity (tenant_id, actor_user_id, actor_kind, actor_role, actor_name, action, entity, entity_id, summary)
  select e.tenant_id, a.user_id, a.kind, a.role, a.name, e.action, 'map_element', e.id, e.summary
  from ev e join actors a on a.tenant_id = e.tenant_id;
  return null;
end $$;

create function private.activity_elements_del() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if private.activity_muted() then return null; end if;
  with ev as (
    select n.tenant_id, n.id, 'element_removed'::text as action,
           jsonb_strip_nulls(jsonb_build_object('kind', n.kind, 'label', n.label, 'area', ar.name)) as summary
    from old_rows n
    left join public.areas ar on ar.tenant_id = n.tenant_id and ar.id = n.area_id
    where exists (select 1 from public.tenants t where t.id = n.tenant_id)),
  actors as materialized (
    select t.tenant_id, a.* from (select distinct tenant_id from ev) t cross join lateral private.activity_actor(t.tenant_id) a)
  insert into public.tenant_activity (tenant_id, actor_user_id, actor_kind, actor_role, actor_name, action, entity, entity_id, summary)
  select e.tenant_id, a.user_id, a.kind, a.role, a.name, e.action, 'map_element', e.id, e.summary
  from ev e join actors a on a.tenant_id = e.tenant_id;
  return null;
end $$;

-- Trigger functions are never called by a client (and cannot be: they return trigger).
revoke all on function
  private.activity_orders_ins(), private.activity_orders_upd(),
  private.activity_lines_ins(), private.activity_lines_upd(), private.activity_lines_del(),
  private.activity_payments_ins(), private.activity_payments_upd(), private.activity_payment_lines_ins(),
  private.activity_tables_ins(), private.activity_tables_upd(), private.activity_tables_del(),
  private.activity_areas_ins(), private.activity_areas_upd(), private.activity_areas_del(),
  private.activity_elements_ins(), private.activity_elements_upd(), private.activity_elements_del()
from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------- the triggers (one per table and event)
create trigger activity_log_ins after insert on public.orders
  referencing new table as new_rows for each statement execute function private.activity_orders_ins();
create trigger activity_log_upd after update on public.orders
  referencing old table as old_rows new table as new_rows for each statement execute function private.activity_orders_upd();

create trigger activity_log_ins after insert on public.order_lines
  referencing new table as new_rows for each statement execute function private.activity_lines_ins();
create trigger activity_log_upd after update on public.order_lines
  referencing old table as old_rows new table as new_rows for each statement execute function private.activity_lines_upd();
create trigger activity_log_del after delete on public.order_lines
  referencing old table as old_rows for each statement execute function private.activity_lines_del();

create trigger activity_log_ins after insert on public.payments
  referencing new table as new_rows for each statement execute function private.activity_payments_ins();
create trigger activity_log_upd after update on public.payments
  referencing old table as old_rows new table as new_rows for each statement execute function private.activity_payments_upd();
create trigger activity_log_ins after insert on public.payment_lines
  referencing new table as new_rows for each statement execute function private.activity_payment_lines_ins();

create trigger activity_log_ins after insert on public.dining_tables
  referencing new table as new_rows for each statement execute function private.activity_tables_ins();
create trigger activity_log_upd after update on public.dining_tables
  referencing old table as old_rows new table as new_rows for each statement execute function private.activity_tables_upd();
create trigger activity_log_del after delete on public.dining_tables
  referencing old table as old_rows for each statement execute function private.activity_tables_del();

create trigger activity_log_ins after insert on public.areas
  referencing new table as new_rows for each statement execute function private.activity_areas_ins();
create trigger activity_log_upd after update on public.areas
  referencing old table as old_rows new table as new_rows for each statement execute function private.activity_areas_upd();
create trigger activity_log_del after delete on public.areas
  referencing old table as old_rows for each statement execute function private.activity_areas_del();

create trigger activity_log_ins after insert on public.map_elements
  referencing new table as new_rows for each statement execute function private.activity_elements_ins();
create trigger activity_log_upd after update on public.map_elements
  referencing old table as old_rows new table as new_rows for each statement execute function private.activity_elements_upd();
create trigger activity_log_del after delete on public.map_elements
  referencing old table as old_rows for each statement execute function private.activity_elements_del();

-- ============================================================ D. TRUNCATE
-- Statement triggers do not see a truncate, so no client role may run one on a source table (AC 4).
revoke truncate on public.orders, public.order_lines, public.payments, public.payment_lines, public.dining_tables,
  public.areas, public.map_elements from public, anon, authenticated, service_role;

-- ============================================================ E. tenant delete, retention, event indexes
-- tenant_has_rows (migration 20261230000000) with one more table skipped: a log alone never blocks a platform delete,
-- the cascade removes it.
create or replace function private.tenant_has_rows(p_tenant_id uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  r record;
  v_found boolean;
begin
  for r in
    select n.nspname as schema_name, c.relname as table_name
    from pg_catalog.pg_class c
    join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    join pg_catalog.pg_attribute a on a.attrelid = c.oid and a.attname = 'tenant_id' and a.attnum > 0 and not a.attisdropped
    where n.nspname in ('public', 'private') and c.relkind in ('r', 'p')
      and not (n.nspname = 'public' and c.relname = 'tenant_invites')
      and not (n.nspname = 'public' and c.relname = 'tenant_activity')
      and not (n.nspname = 'private' and c.relname = 'admin_audit')
      and not (n.nspname = 'private' and c.relname = 'order_counters')  -- see below
    order by 1, 2
  loop
    execute format('select exists (select 1 from %I.%I where tenant_id = $1)', r.schema_name, r.table_name)
      into v_found using p_tenant_id;
    if v_found then return true; end if;
  end loop;
  -- set_tenant_currency (and pos_open_order) create the order counter row. A counter that has never issued a
  -- number (last_number = 0) is not data: admin_delete_tenant removes it. One that has issued a number counts.
  return exists (select 1 from private.order_counters where tenant_id = p_tenant_id and last_number > 0);
end $$;
revoke all on function private.tenant_has_rows(uuid) from public, anon, authenticated;

-- Rows older than 12 months (AC 9). Called by the nightly job of spec 007 (service role); until it is scheduled nothing is
-- pruned, but the feed never shows older rows. Returns the number of rows deleted.
create function private.prune_tenant_activity() returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_n bigint;
begin
  delete from public.tenant_activity where occurred_at < now() - interval '12 months';
  get diagnostics v_n = row_count;
  return v_n;
end $$;
revoke all on function private.prune_tenant_activity() from public, anon, authenticated;
grant execute on function private.prune_tenant_activity() to service_role;

-- The feed pages each event table by (at desc, id desc) inside a tenant (AC 8).
create index reservation_events_tenant_time_idx on public.reservation_events (tenant_id, at desc, id desc);
create index queue_events_tenant_time_idx on public.queue_events (tenant_id, at desc, id desc);
