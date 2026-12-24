-- Spec 013 (product tenancy, the demo tenant, subscription plans), part 013a / P1.
--
-- * plans and plan_features: reference data (the tiers of spec AC 8), readable by everyone, no client writes.
-- * tenants.is_demo and tenants.plan_code. Existing tenants move to 'full' so a database that already has
--   data does not lock its POS; new tenants start on 'menu'.
-- * private.tenant_has_feature / private.tenant_limit, and public.member_context (the gate's one RPC).
-- * Guards: private.pos_require_role checks the role, then the plan feature. RLS read policies and the
--   realtime channel policy check the feature too.
-- * public.set_demo_plan / public.notify_demo_plan (the demo plan dropdown) and private.reset_demo_tenant.
-- * set_menu_item_available now checks the role and plan before looking up the item, so an unknown id answers forbidden, not not_found.
--
-- ERROR CODES added (raised with `raise exception '<code>'`, stable message, SQLSTATE and hint):
--
--   message                 SQLSTATE  meaning
--   feature_not_in_plan     PL001     the tenant's plan lacks the feature (detail: the feature key)
--   limit_reached           PL002     reserved for phases 5 and 9 (adding staff or areas past the plan limit)
--   demo_plan_rate_limited  PL003     set_demo_plan called again within 5 seconds
--   not_demo_tenant         PL004     a demo-only function was called for a tenant with is_demo = false

-- ------------------------------------------------------------------- plans
create table public.plans (
  code text primary key check (code ~ '^[a-z][a-z0-9_]*$'),
  name text not null check (length(btrim(name)) between 1 and 60),
  sort_order int not null unique
);

-- One row per (plan, feature). The limits are plan-wide and stored identically on every row of a plan
-- (null = unlimited); private.tenant_limit reads them from there.
create table public.plan_features (
  plan_code text not null references public.plans(code) on update cascade on delete cascade,
  feature text not null check (feature in (
    'public_page', 'menu_admin', 'pos', 'kds', 'tables_admin', 'stats_basic', 'pos_extras',
    'reservations', 'queue', 'guest_requests', 'stats_full', 'floor_extras')),
  max_staff int check (max_staff > 0),
  max_areas int check (max_areas > 0),
  primary key (plan_code, feature)
);

insert into public.plans (code, name, sort_order) values
  ('menu', 'Menu', 1),
  ('service', 'Service', 2),
  ('full', 'Full', 3);

insert into public.plan_features (plan_code, feature, max_staff, max_areas)
select p.code, f.feature,
  case p.code when 'menu' then 3 when 'service' then 15 end,
  case p.code when 'menu' then 1 when 'service' then 3 end
from public.plans p
join (values
  ('public_page', 'menu'), ('menu_admin', 'menu'),
  ('pos', 'service'), ('kds', 'service'), ('tables_admin', 'service'), ('stats_basic', 'service'), ('pos_extras', 'service'),
  ('reservations', 'full'), ('queue', 'full'), ('guest_requests', 'full'), ('stats_full', 'full'), ('floor_extras', 'full')
) as f(feature, lowest_plan) on (
  case p.code
    when 'menu' then f.lowest_plan = 'menu'
    when 'service' then f.lowest_plan in ('menu', 'service')
    else true
  end);

-- Reference data: world-readable (deliberate), no client writes (no grants, no write policies).
revoke all on public.plans, public.plan_features from anon, authenticated;
grant select on public.plans, public.plan_features to anon, authenticated;
alter table public.plans enable row level security;
alter table public.plan_features enable row level security;
create policy plans_select_public on public.plans for select to anon, authenticated using (true);
create policy plan_features_select_public on public.plan_features for select to anon, authenticated using (true);

-- ----------------------------------------------------------------- tenants
alter table public.tenants
  add column is_demo boolean not null default false,
  add column plan_code text not null default 'menu' references public.plans(code) on update cascade;
create index tenants_plan_code_idx on public.tenants (plan_code);

-- Existing tenants keep what they have today.
update public.tenants set plan_code = 'full';

-- Readable by anon and authenticated; no update grant: only migrations, the seed and set_demo_plan write them.
grant select (is_demo, plan_code) on public.tenants to anon, authenticated;

-- ------------------------------------------------------------- error helper
-- Not reachable by clients. Same shape as private.pos_raise.
create function private.plan_raise(p_code text, p_detail text default null) returns void
language plpgsql set search_path = '' as $$
begin
  raise exception '%', p_code
    using errcode = case p_code
        when 'forbidden' then '42501'
        when 'invalid_input' then '22023'
        when 'feature_not_in_plan' then 'PL001'
        when 'limit_reached' then 'PL002'
        when 'demo_plan_rate_limited' then 'PL003'
        when 'not_demo_tenant' then 'PL004'
        else 'PL099' end,
      hint = case p_code
        when 'feature_not_in_plan' then 'Not in your plan'
        when 'demo_plan_rate_limited' then 'Wait a moment before switching again'
        when 'forbidden' then 'Not allowed for your role'
        else replace(p_code, '_', ' ') end,
      detail = coalesce(p_detail, '');
end $$;
revoke all on function private.plan_raise(text, text) from public, anon, authenticated;

-- ---------------------------------------------------------- plan lookups
create function private.tenant_has_feature(p_tenant_id uuid, p_feature text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.tenants t
    join public.plan_features f on f.plan_code = t.plan_code
    where t.id = p_tenant_id and f.feature = p_feature
  );
$$;

-- null = unlimited. An unknown limit name raises (never "unlimited"); a plan without feature rows is 0.
create function private.tenant_limit(p_tenant_id uuid, p_limit_name text) returns int
language plpgsql stable security definer set search_path = '' as $$
declare v_limit int;
begin
  if p_limit_name is null or p_limit_name not in ('max_staff', 'max_areas') then
    perform private.plan_raise('invalid_input', 'limit_name');
  end if;
  select case
           when count(*) = 0 then 0
           when p_limit_name = 'max_staff' then case when bool_or(f.max_staff is null) then null else max(f.max_staff) end
           else case when bool_or(f.max_areas is null) then null else max(f.max_areas) end
         end
  into v_limit
  from public.tenants t
  join public.plan_features f on f.plan_code = t.plan_code
  where t.id = p_tenant_id;
  return v_limit;
end $$;

revoke all on function private.tenant_has_feature(uuid, text) from public;
revoke all on function private.tenant_limit(uuid, text) from public, anon, authenticated;
-- Policies and the Realtime policy run as the caller, so authenticated needs execute (like is_member).
-- tenant_limit is for definer functions only (phases 5 and 9), so clients get no grant.
grant execute on function private.tenant_has_feature(uuid, text) to authenticated;

-- The gate's one call per request (proxy and requireMember): the caller's role on the tenant plus the
-- tenant's plan and feature keys. Zero rows when the caller is anonymous or not a member. Never cache it.
-- display_name is the member's display name (spec 003 amendment 1).
create function public.member_context(p_tenant_id uuid)
returns table (role public.tenant_role, display_name text, plan_code text, features text[])
language sql stable security definer set search_path = '' as $$
  select m.role, m.display_name, t.plan_code,
    coalesce((select array_agg(f.feature order by f.feature) from public.plan_features f where f.plan_code = t.plan_code),
             '{}'::text[])
  from public.tenant_members m
  join public.tenants t on t.id = m.tenant_id
  where m.tenant_id = p_tenant_id and m.user_id = (select auth.uid());
$$;
revoke all on function public.member_context(uuid) from public, anon;
grant execute on function public.member_context(uuid) to authenticated;

-- ------------------------------------------------------------- the guard (L1)
-- Role first (a non-member never learns anything about the plan), then the feature.
drop function private.pos_require_role(uuid, public.tenant_role[]);
create function private.pos_require_role(p_tenant_id uuid, p_roles public.tenant_role[], p_feature text default 'pos')
returns void language plpgsql set search_path = '' as $$
begin
  if p_tenant_id is null or not private.has_role(p_tenant_id, p_roles) then
    perform private.pos_raise('forbidden');
  end if;
  if not private.tenant_has_feature(p_tenant_id, p_feature) then
    perform private.plan_raise('feature_not_in_plan', p_feature);
  end if;
end $$;
revoke all on function private.pos_require_role(uuid, public.tenant_role[], text) from public, anon, authenticated;

-- Station functions: the feature is 'kds'. Every function below still calls the guard first.
create or replace function public.pos_set_ticket_status(
  p_tenant_id uuid, p_order_id uuid, p_send_batch int, p_station text, p_status text)
returns setof public.order_lines language plpgsql security definer set search_path = '' as $$
declare
  v_count int;
  v_from text[];
begin
  perform private.pos_require_role(p_tenant_id, array['owner','manager','waiter']::public.tenant_role[], 'kds');
  if p_status not in ('preparing', 'ready') then perform private.pos_raise('invalid_transition', coalesce(p_status, 'null')); end if;
  perform private.pos_lock_open_order(p_tenant_id, p_order_id);
  if not exists (select 1 from public.order_lines
                 where order_id = p_order_id and tenant_id = p_tenant_id and send_batch = p_send_batch and station = p_station) then
    perform private.pos_raise('not_found');
  end if;

  v_from := case p_status when 'preparing' then array['sent'] else array['sent', 'preparing'] end;
  update public.order_lines
  set status = p_status, ready_at = case when p_status = 'ready' then now() else ready_at end
  where order_id = p_order_id and tenant_id = p_tenant_id and send_batch = p_send_batch and station = p_station
    and status = any (v_from);
  get diagnostics v_count = row_count;
  if v_count = 0 then perform private.pos_raise('invalid_transition', 'nothing_to_move'); end if;

  return query select * from public.order_lines
    where order_id = p_order_id and tenant_id = p_tenant_id and send_batch = p_send_batch and station = p_station
    order by created_at, id;
end $$;

create or replace function public.pos_bump_ticket(p_tenant_id uuid, p_order_id uuid, p_send_batch int, p_station text)
returns setof public.order_lines language plpgsql security definer set search_path = '' as $$
begin
  perform private.pos_require_role(p_tenant_id, array['owner','manager','waiter']::public.tenant_role[], 'kds');
  perform private.pos_lock_order(p_tenant_id, p_order_id);
  if not exists (select 1 from public.order_lines
                 where order_id = p_order_id and tenant_id = p_tenant_id and send_batch = p_send_batch and station = p_station) then
    perform private.pos_raise('not_found');
  end if;
  if exists (select 1 from public.order_lines
             where order_id = p_order_id and tenant_id = p_tenant_id and send_batch = p_send_batch and station = p_station
               and status not in ('ready', 'served', 'voided')) then
    perform private.pos_raise('invalid_transition', 'ticket_not_ready');
  end if;

  update public.order_lines set bumped_at = now()
  where order_id = p_order_id and tenant_id = p_tenant_id and send_batch = p_send_batch and station = p_station
    and bumped_at is null;

  return query select * from public.order_lines
    where order_id = p_order_id and tenant_id = p_tenant_id and send_batch = p_send_batch and station = p_station
    order by created_at, id;
end $$;

create or replace function public.pos_unbump_ticket(p_tenant_id uuid, p_order_id uuid, p_send_batch int, p_station text)
returns setof public.order_lines language plpgsql security definer set search_path = '' as $$
begin
  perform private.pos_require_role(p_tenant_id, array['owner','manager','waiter']::public.tenant_role[], 'kds');
  perform private.pos_lock_order(p_tenant_id, p_order_id);
  if not exists (select 1 from public.order_lines
                 where order_id = p_order_id and tenant_id = p_tenant_id and send_batch = p_send_batch and station = p_station) then
    perform private.pos_raise('not_found');
  end if;

  update public.order_lines set bumped_at = null
  where order_id = p_order_id and tenant_id = p_tenant_id and send_batch = p_send_batch and station = p_station
    and bumped_at is not null;

  return query select * from public.order_lines
    where order_id = p_order_id and tenant_id = p_tenant_id and send_batch = p_send_batch and station = p_station
    order by created_at, id;
end $$;

-- One line. 'preparing' and 'ready' are the stations' transitions (feature kds); 'served' is the
-- waiter's (feature pos). Any other status needs pos and then fails as invalid_transition.
create or replace function public.pos_set_line_status(p_tenant_id uuid, p_line_id uuid, p_status text)
returns public.order_lines language plpgsql security definer set search_path = '' as $$
declare
  v_order_id uuid;
  v_line public.order_lines;
begin
  perform private.pos_require_role(
    p_tenant_id, array['owner','manager','waiter']::public.tenant_role[],
    case when p_status in ('preparing', 'ready') then 'kds' else 'pos' end);
  select order_id into v_order_id from public.order_lines where id = p_line_id and tenant_id = p_tenant_id;
  if not found then perform private.pos_raise('not_found'); end if;
  perform private.pos_lock_open_order(p_tenant_id, v_order_id);
  select * into v_line from public.order_lines where id = p_line_id and tenant_id = p_tenant_id for update;
  if not found then perform private.pos_raise('not_found'); end if;

  if not (
    (p_status = 'preparing' and v_line.status = 'sent')
    or (p_status = 'ready' and v_line.status in ('sent', 'preparing'))
    or (p_status = 'served' and v_line.status in ('sent', 'preparing', 'ready'))
  ) then
    perform private.pos_raise('invalid_transition', v_line.status || '->' || coalesce(p_status, 'null'));
  end if;

  update public.order_lines
  set status = p_status,
      ready_at = case when p_status = 'ready' then now() else ready_at end,
      served_at = case when p_status = 'served' then now() else served_at end
  where id = v_line.id
  returning * into v_line;
  return v_line;
end $$;

-- Reordered: the guard runs before input validation. The tenant has to come from the item, so the item's
-- tenant is looked up first (this is the one lookup that precedes the guard) and the guard follows at once.
create or replace function public.set_menu_item_available(p_item_id uuid, p_available boolean)
returns public.menu_items language plpgsql security definer set search_path = '' as $$
declare
  v_tenant_id uuid;
  v_item public.menu_items;
begin
  select tenant_id into v_tenant_id from public.menu_items where id = p_item_id;
  -- an unknown item is answered like a foreign one (forbidden), so the id cannot be probed
  if not found then perform private.pos_raise('forbidden'); end if;
  perform private.pos_require_role(v_tenant_id, array['owner','manager','waiter']::public.tenant_role[]);
  if p_available is null then perform private.pos_raise('invalid_input', 'available'); end if;
  update public.menu_items set available = p_available where id = p_item_id and tenant_id = v_tenant_id
  returning * into v_item;
  return v_item;
end $$;

-- ------------------------------------------------------- read policies
-- The feature check is wrapped in select as the spec asks (it keeps the planner from re-inlining the
-- function); it still depends on the row's tenant_id, so it runs per distinct row lookup, not once per query.
-- orders / order_lines: pos or kds (a plan with only kds still shows tickets). payments: pos only.
drop policy orders_select on public.orders;
drop policy order_lines_select on public.order_lines;
drop policy payments_select on public.payments;

create policy orders_select on public.orders for select to authenticated
using (private.is_member(tenant_id)
  and ((select private.tenant_has_feature(tenant_id, 'pos')) or (select private.tenant_has_feature(tenant_id, 'kds'))));
create policy order_lines_select on public.order_lines for select to authenticated
using (private.is_member(tenant_id)
  and ((select private.tenant_has_feature(tenant_id, 'pos')) or (select private.tenant_has_feature(tenant_id, 'kds'))));
create policy payments_select on public.payments for select to authenticated
using (private.is_member(tenant_id) and (select private.tenant_has_feature(tenant_id, 'pos')));
-- payment_lines (003c) must get the same pos-only policy in the migration that creates it.

-- ---------------------------------------------------------------- Realtime
-- :orders needs pos or kds; :plan is for every member. The topic is matched with a regex before it
-- is cast to uuid (CASE guarantees the order). Still no insert policy: clients cannot publish.
drop policy tenant_orders_channel_read on realtime.messages;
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
    else false
  end
);

-- ------------------------------------------------------------- demo plan switch
create table private.demo_plan_changes (
  tenant_id uuid primary key references public.tenants(id) on delete cascade,
  changed_at timestamptz not null default now(),
  notified_at timestamptz  -- the broadcast for the change at changed_at; null until sent
);
revoke all on private.demo_plan_changes from public, anon, authenticated;
alter table private.demo_plan_changes enable row level security; -- no policies: definer functions only

-- Members of a demo tenant switch its plan. At most one change per 5 seconds per tenant, atomically:
-- the upsert only updates (and so only returns a row) when the last change is older than 5 seconds.
create function public.set_demo_plan(p_tenant_id uuid, p_plan_code text) returns text
language plpgsql security definer set search_path = '' as $$
declare v_slot uuid;
begin
  if p_tenant_id is null or not private.is_member(p_tenant_id) then perform private.plan_raise('forbidden'); end if;
  if not exists (select 1 from public.tenants where id = p_tenant_id and is_demo) then
    perform private.plan_raise('not_demo_tenant');
  end if;
  if p_plan_code is null or not exists (select 1 from public.plans where code = p_plan_code) then
    perform private.plan_raise('invalid_input', 'plan_code');
  end if;

  insert into private.demo_plan_changes as d (tenant_id, changed_at) values (p_tenant_id, now())
  on conflict (tenant_id) do update set changed_at = now(), notified_at = null
    where d.changed_at < now() - interval '5 seconds'
  returning d.tenant_id into v_slot;
  if v_slot is null then perform private.plan_raise('demo_plan_rate_limited'); end if;

  update public.tenants set plan_code = p_plan_code where id = p_tenant_id and is_demo;
  return p_plan_code;
end $$;

-- Broadcasts the tenant's current plan on the private topic tenant:<id>:plan. The Server Action calls it
-- after set_demo_plan and updateTag, so clients never refresh into stale data. realtime.send inserts into
-- realtime.messages, which has no insert policy for clients, hence security definer.
create function public.notify_demo_plan(p_tenant_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_plan text;
begin
  if p_tenant_id is null or not private.is_member(p_tenant_id) then perform private.plan_raise('forbidden'); end if;
  select plan_code into v_plan from public.tenants where id = p_tenant_id and is_demo;
  if not found then perform private.plan_raise('not_demo_tenant'); end if;
  -- One broadcast per plan change, at most 10 seconds after it (stops refresh storms). The update is
  -- atomic: of two concurrent calls only one finds notified_at null and gets a row back.
  update private.demo_plan_changes set notified_at = now()
  where tenant_id = p_tenant_id and notified_at is null and changed_at > now() - interval '10 seconds';
  if not found then perform private.plan_raise('demo_plan_rate_limited'); end if;
  perform realtime.send(jsonb_build_object('plan_code', v_plan), 'plan', 'tenant:' || p_tenant_id || ':plan', true);
end $$;

revoke all on function public.set_demo_plan(uuid, text), public.notify_demo_plan(uuid) from public, anon;
grant execute on function public.set_demo_plan(uuid, text), public.notify_demo_plan(uuid) to authenticated;

-- ------------------------------------------------------------- demo reset
-- Puts a demo tenant back as seeded. Not reachable by any client role: the server entry point (013b, P4)
-- calls it with the service role. Later phases that add tenant data MUST extend it (and its pgTAP):
-- reservations, queue, guest requests, the notification outbox (spec 013 AC 6).
--
-- Password restore (plan L5): the function owner (postgres) updates auth.users directly. If a hosted
-- project refuses that, move the update into the server entry point.
create function private.reset_demo_tenant(p_tenant_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_tenant_id is null or not exists (select 1 from public.tenants where id = p_tenant_id and is_demo) then
    perform private.plan_raise('not_demo_tenant');
  end if;

  -- Tables that arrive in later migrations must be handled here before they are created, so a
  -- reset can never silently leave their rows behind. 003c adds payment_lines (delete it before
  -- payments); extend this function in the same migration that creates it. Until then, fail loudly.
  if to_regclass('public.payment_lines') is not null then
    raise exception 'reset_demo_tenant must be extended for public.payment_lines';
  end if;

  delete from public.payments where tenant_id = p_tenant_id;
  delete from public.order_lines where tenant_id = p_tenant_id;
  delete from public.orders where tenant_id = p_tenant_id;
  -- Every order is gone, so order numbers start again at 1 (pos_open_order recreates a missing row).
  update private.order_counters set last_number = 0 where tenant_id = p_tenant_id;
  delete from private.demo_plan_changes where tenant_id = p_tenant_id;

  update public.tenants set plan_code = 'full' where id = p_tenant_id;
  update public.menu_items set available = true where tenant_id = p_tenant_id and not available;
  -- Money display fields (phase 6, spec 006) do not exist yet: restore them here when they do.

  -- Members' display names: back to the names in supabase/seed.sql (keyed by the fixed demo user ids).
  -- Same guard as the passwords: a user who also belongs to a real tenant is left alone.
  update public.tenant_members m
  set display_name = d.display_name
  from (values
    ('11111111-0000-0000-0000-000000000001'::uuid, 'Andrei Popa'),
    ('11111111-0000-0000-0000-000000000002'::uuid, 'Ioana Marin'),
    ('11111111-0000-0000-0000-000000000003'::uuid, 'Elena Dumitrescu'),
    ('11111111-0000-0000-0000-000000000004'::uuid, 'Mihai Stan'),
    ('11111111-0000-0000-0000-000000000005'::uuid, 'Corina Radu'),
    ('11111111-0000-0000-0000-000000000006'::uuid, 'Vlad Constantin'),
    ('11111111-0000-0000-0000-000000000007'::uuid, 'Radu Ionescu'),
    ('11111111-0000-0000-0000-000000000008'::uuid, 'Daria Neagu'),
    ('11111111-0000-0000-0000-000000000009'::uuid, 'Sorin Matei')
  ) as d(user_id, display_name)
  where m.tenant_id = p_tenant_id and m.user_id = d.user_id and m.display_name <> d.display_name
    and not exists (
      select 1 from public.tenant_members m2
      join public.tenants t2 on t2.id = m2.tenant_id
      where m2.user_id = m.user_id and not t2.is_demo);

  -- Demo accounts' passwords: the demo seed password (see supabase/seed.sql), for the fixed seeded demo
  -- accounts only. Never add a real person to a demo tenant; the real-tenant guard below is a second safeguard.
  update auth.users u
  set encrypted_password = extensions.crypt('Password@123!', extensions.gen_salt('bf'))
  where u.id in (select m.user_id from public.tenant_members m where m.tenant_id = p_tenant_id)
    -- only the fixed seeded demo accounts (supabase/seed.sql): never a member added later
    -- (seeding a new demo user: its id must match this pattern, or its password is not restored)
    and u.id::text ~ '^11111111-0000-0000-0000-0000000000[0-9a-f]{2}$'
    -- never touch a user who also belongs to a real tenant (their password is not a demo password)
    and not exists (
      select 1 from public.tenant_members m2
      join public.tenants t2 on t2.id = m2.tenant_id
      where m2.user_id = u.id and not t2.is_demo);
end $$;
revoke all on function private.reset_demo_tenant(uuid) from public, anon, authenticated;
-- Only the server entry point (service role, in a server-only job) may call it.
grant usage on schema private to service_role;
grant execute on function private.reset_demo_tenant(uuid) to service_role;
