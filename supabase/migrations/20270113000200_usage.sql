-- Spec 009 amendment 3 (009c1), part 3 of 3: usage.
--
--   A. private.tenant_has_rows ignores private.tenant_usage_daily (snapshots are not data: otherwise one nightly run
--      would make every restaurant undeletable, AD005). Replaced from its latest body (20270112000000).
--   B. private.tenant_usage_daily: one row per tenant and service day, no foreign key (the history survives
--      admin_delete_tenant), RLS on with no policy and no grant.
--   C. private.usage_counts: the counts of one tenant over a range of local days. Shared by the live reader and the
--      snapshot so the two never disagree. Orders and revenue come from private.stats_orders (ADR 0017).
--   D. public.admin_usage: the live counts of 7, 30 or 90 days, one row per tenant. Counts and sums only: no guest or
--      staff names, phones or emails.
--   E. private.snapshot_tenant_usage: the nightly job (phase 11 calls it with psql as the database owner; service_role
--      keeps the grant for server code). Idempotent.
--   F. public.admin_usage_history: monthly totals from the snapshots, deleted restaurants included, demo left out.

-- ================================================================== A. snapshots are not data
create or replace function private.tenant_has_rows(p_tenant_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $$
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
      and not (n.nspname = 'private' and c.relname = 'tenant_usage_daily')  -- nightly snapshots (spec 009 amendment 3)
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

-- ================================================================== B. the snapshot table
create table private.tenant_usage_daily (
  tenant_id uuid not null,  -- no foreign key on purpose: the history outlives the restaurant
  day date not null,
  slug text not null,
  name text not null,
  plan_code text not null,
  active boolean not null,
  complimentary boolean not null,
  is_demo boolean not null,
  orders integer not null check (orders >= 0),
  revenue jsonb not null default '{}'::jsonb check (jsonb_typeof(revenue) = 'object'),
  reservations integer not null check (reservations >= 0),
  queue_joins integer not null check (queue_joins >= 0),
  outbox_messages integer not null check (outbox_messages >= 0),
  outbox_by_status jsonb not null default '{}'::jsonb check (jsonb_typeof(outbox_by_status) = 'object'),
  active_staff integer not null check (active_staff >= 0),
  menu_items integer not null check (menu_items >= 0),
  tables integer not null check (tables >= 0),
  taken_at timestamptz not null default now(),
  primary key (tenant_id, day)
);
alter table private.tenant_usage_daily enable row level security;  -- no policy: no role but the owner reads or writes it
revoke all on table private.tenant_usage_daily from public, anon, authenticated, service_role;
create index tenant_usage_daily_day_idx on private.tenant_usage_daily (day);

-- ================================================================== C. the counts
-- p_from..p_to are local service days (inclusive) in the tenant's time zone. Revenue is {"<currency>": minor}, never
-- summed across currencies, tips excluded (as in the stats). One row; no row for an unknown tenant.
create function private.usage_counts(p_tenant_id uuid, p_from date, p_to date)
returns table (orders integer, revenue jsonb, reservations integer, queue_joins integer, outbox_messages integer, outbox_by_status jsonb)
language sql stable security definer set search_path = ''
as $$
  with w as (
    select t.id, (p_from::timestamp at time zone t.timezone) as lo, ((p_to + 1)::timestamp at time zone t.timezone) as hi
    from public.tenants t where t.id = p_tenant_id)
  select
    (select count(*)::int from private.stats_orders(w.id, p_from, p_to)),
    (select coalesce(jsonb_object_agg(s.currency, s.total), '{}'::jsonb)
       from (select o.currency, sum(o.revenue)::bigint as total from private.stats_orders(w.id, p_from, p_to) o group by o.currency) s),
    (select count(*)::int from public.reservations r where r.tenant_id = w.id and r.created_at >= w.lo and r.created_at < w.hi),
    (select count(*)::int from public.queue_entries e where e.tenant_id = w.id and e.joined_at >= w.lo and e.joined_at < w.hi),
    (select count(*)::int from public.notifications n where n.tenant_id = w.id and n.created_at >= w.lo and n.created_at < w.hi),
    (select coalesce(jsonb_object_agg(s.status, s.n), '{}'::jsonb)
       from (select n.status, count(*)::int as n from public.notifications n
             where n.tenant_id = w.id and n.created_at >= w.lo and n.created_at < w.hi group by n.status) s)
  from w;
$$;
revoke all on function private.usage_counts(uuid, date, date) from public, anon, authenticated, service_role;

-- ================================================================== D. live usage
-- One row per tenant (or the one in p_tenant_id; an unknown id is not_found). The window is the p_days service days
-- ending today in the tenant's time zone. last_activity_at is the latest of a member's last_seen_at, a log row, a
-- reservation created and a queue entry joined (null when none).
create function public.admin_usage(p_admin_user_id uuid, p_days integer, p_tenant_id uuid default null)
returns table (
  tenant_id uuid, slug text, name text, created_at timestamptz, plan_code text, is_demo boolean, active boolean,
  complimentary boolean, billing_state text,
  orders integer, revenue jsonb, reservations integer, queue_joins integer, outbox_messages integer, outbox_by_status jsonb,
  active_staff integer, max_staff integer, menu_items integer, tables integer, last_activity_at timestamptz)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not private.is_platform_admin(p_admin_user_id) then perform private.admin_raise('forbidden'); end if;
  if p_days is null or p_days not in (7, 30, 90) then perform private.admin_raise('invalid_input', 'days'); end if;
  if p_tenant_id is not null and not exists (select 1 from public.tenants x where x.id = p_tenant_id) then
    perform private.admin_raise('not_found');
  end if;
  return query
    select t.id, t.slug, t.name, t.created_at, t.plan_code::text, t.is_demo, t.deactivated_at is null,
           t.complimentary, b.state,
           u.orders, u.revenue, u.reservations, u.queue_joins, u.outbox_messages, u.outbox_by_status,
           -- the same count as admin_plan_usage: active members, owners included
           (select count(*)::int from public.tenant_members m where m.tenant_id = t.id and m.active),
           (select case when count(*) = 0 then 0 when bool_or(f.max_staff is null) then null else max(f.max_staff) end
              from public.plan_features f where f.plan_code = t.plan_code),
           (select count(*)::int from public.menu_items i where i.tenant_id = t.id and i.archived_at is null),
           (select count(*)::int from public.dining_tables d where d.tenant_id = t.id and d.archived_at is null),
           greatest(
             (select max(m.last_seen_at) from public.tenant_members m where m.tenant_id = t.id),
             (select max(a.occurred_at) from public.tenant_activity a where a.tenant_id = t.id),
             (select max(r.created_at) from public.reservations r where r.tenant_id = t.id),
             (select max(e.joined_at) from public.queue_entries e where e.tenant_id = t.id))
    from public.tenants t
    cross join lateral private.billing_state((now() at time zone t.timezone)::date, t.complimentary, t.next_billing_on) b
    cross join lateral private.usage_counts(t.id, (now() at time zone t.timezone)::date - (p_days - 1), (now() at time zone t.timezone)::date) u
    where p_tenant_id is null or t.id = p_tenant_id
    order by t.created_at, t.id;
end $$;

-- ================================================================== E. the nightly snapshot
-- For every tenant: upsert the row of p_day, or of the tenant's local yesterday when p_day is null. Returns the number
-- of rows written. A second run of the same day overwrites with the same values. Not reachable through the API (the
-- private schema is not exposed): phase 11 runs `select private.snapshot_tenant_usage();` with psql as the owner.
create function private.snapshot_tenant_usage(p_day date default null) returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  r public.tenants;
  v_day date;
  v_n integer := 0;
begin
  for r in select * from public.tenants t order by t.created_at, t.id loop
    v_day := coalesce(p_day, (now() at time zone r.timezone)::date - 1);
    insert into private.tenant_usage_daily as d (
      tenant_id, day, slug, name, plan_code, active, complimentary, is_demo,
      orders, revenue, reservations, queue_joins, outbox_messages, outbox_by_status, active_staff, menu_items, tables, taken_at)
    select r.id, v_day, r.slug, r.name, r.plan_code, r.deactivated_at is null, r.complimentary, r.is_demo,
           u.orders, u.revenue, u.reservations, u.queue_joins, u.outbox_messages, u.outbox_by_status,
           (select count(*)::int from public.tenant_members m where m.tenant_id = r.id and m.active),
           (select count(*)::int from public.menu_items i where i.tenant_id = r.id and i.archived_at is null),
           (select count(*)::int from public.dining_tables x where x.tenant_id = r.id and x.archived_at is null),
           now()
    from private.usage_counts(r.id, v_day, v_day) u
    on conflict (tenant_id, day) do update set
      slug = excluded.slug, name = excluded.name, plan_code = excluded.plan_code, active = excluded.active,
      complimentary = excluded.complimentary, is_demo = excluded.is_demo, orders = excluded.orders,
      revenue = excluded.revenue, reservations = excluded.reservations, queue_joins = excluded.queue_joins,
      outbox_messages = excluded.outbox_messages, outbox_by_status = excluded.outbox_by_status,
      active_staff = excluded.active_staff, menu_items = excluded.menu_items, tables = excluded.tables,
      taken_at = excluded.taken_at;
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;
revoke all on function private.snapshot_tenant_usage(date) from public, anon, authenticated;
grant execute on function private.snapshot_tenant_usage(date) to service_role;

-- ================================================================== F. history
-- Monthly totals of the last p_months months (1 to 24, the current month included) from the snapshots, newest first.
-- Deleted restaurants are included (no join to tenants); demo rows are left out (the nightly reset fills the demo with
-- fake activity). revenue is {"<currency>": minor}, summed per currency only.
create function public.admin_usage_history(p_admin_user_id uuid, p_months integer)
returns table (month date, restaurants integer, orders bigint, reservations bigint, queue_joins bigint, outbox_messages bigint, revenue jsonb)
language plpgsql stable security definer set search_path = ''
as $$
declare v_from date;
begin
  if not private.is_platform_admin(p_admin_user_id) then perform private.admin_raise('forbidden'); end if;
  if p_months is null or p_months not between 1 and 24 then perform private.admin_raise('invalid_input', 'months'); end if;
  v_from := (date_trunc('month', (now() at time zone 'UTC')) - make_interval(months => p_months - 1))::date;
  return query
    with d as (
      select date_trunc('month', s.day::timestamp)::date as mon, s.*
      from private.tenant_usage_daily s
      where not s.is_demo and s.day >= v_from),
    rev as (
      select d.mon, e.key as currency, sum(e.value::bigint) as total
      from d cross join lateral jsonb_each_text(d.revenue) e
      group by d.mon, e.key)
    select d.mon, count(distinct d.tenant_id)::int, sum(d.orders)::bigint, sum(d.reservations)::bigint,
           sum(d.queue_joins)::bigint, sum(d.outbox_messages)::bigint,
           coalesce((select jsonb_object_agg(rev.currency, rev.total) from rev where rev.mon = d.mon), '{}'::jsonb)
    from d
    group by d.mon
    order by d.mon desc;
end $$;

revoke all on function public.admin_usage(uuid, integer, uuid) from public, anon, authenticated;
revoke all on function public.admin_usage_history(uuid, integer) from public, anon, authenticated;
grant execute on function public.admin_usage(uuid, integer, uuid) to service_role;
grant execute on function public.admin_usage_history(uuid, integer) to service_role;
