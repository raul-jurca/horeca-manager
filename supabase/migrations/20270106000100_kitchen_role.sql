-- Spec 006 (manage), part 006k, task K1 of plan 006: the `kitchen` role, step 2 of 2 (the enum value is added by
-- 20270106000000_kitchen_role_enum.sql).
--
-- What `kitchen` is: a member of a tenant who works a station display (/pos/kitchen, /pos/bar; feature `kds`). It may
-- read orders and order lines (the KDS needs them) and move tickets and lines through the station states. Nothing else.
--
-- ROLE LISTS (the review this migration is the result of; every writer names its roles explicitly)
--   * Accept kitchen (owner, manager, waiter, kitchen), station transitions only:
--       pos_set_ticket_status, pos_bump_ticket, pos_unbump_ticket (feature kds), and pos_set_line_status when
--       p_status is 'preparing' or 'ready' (kds). Its other transition, 'served', stays owner, manager, waiter (pos).
--   * Refuse kitchen (42501), unchanged lists: every other pos_* writer (open order, add/edit/remove line, send,
--     cancel, close, bill requested, guest count, split, payment, void), set_menu_item_available (owner, manager,
--     host, waiter; host added here per spec 006 Q-X), the reservation_* and queue_* staff functions (owner, manager, host, waiter or owner, manager),
--     every manage_* function (owner, manager) and the demo plan switch (changed below: it was is_member).
--   * Reads: orders, order_lines and the :orders topic stay membership-based (the KDS). payments and payment_lines
--     now exclude kitchen (a tip is not the kitchen's business); host keeps its spec 003 access. Reservation, queue
--     and notification reads, and the :reservations and :queue topics, already list owner, manager, host, waiter.
--   * Staff rules: kitchen is a staff role (is_staff_role), may be invited, assigned and removed by owner and manager
--     (Q-Z), and needs feature `kds` (Service and Full; Menu refuses with PL001).
--   * The demo: kitchen@bistro.demo and kitchen@barul-vechi.demo are kitchen members; the demo reset restores it.
--   * Admin: a turned-off owner is not an owner (owner_state) and a turned-off member is not a staff account
--     (admin_plan_usage.staff_count), like max_staff.
-- supabase/tests/018_kitchen_role.test.sql proves all of this, with a catalog test that calls every staff writer
-- and reader of POS, reservations and the queue as a kitchen member.

-- ============================================================ staff roles (replaces the 006a versions)
create or replace function private.is_staff_role(p_role text) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(p_role in ('owner', 'manager', 'host', 'waiter', 'kitchen'), false);
$$;

create or replace function private.role_plan_feature(p_role text) returns text
language sql immutable set search_path = '' as $$
  select case p_role
    when 'manager' then 'menu_admin'
    when 'host' then 'pos'
    when 'waiter' then 'pos'
    when 'kitchen' then 'kds'
  end;
$$;

create or replace function private.invitable_roles() returns text[]
language sql immutable set search_path = '' as $$
  select array['manager', 'host', 'waiter', 'kitchen'];
$$;

create or replace function private.staff_can_manage(p_actor public.tenant_role, p_target text) returns boolean
language sql immutable set search_path = '' as $$
  select case p_actor::text
    when 'owner' then private.is_staff_role(p_target)
    when 'manager' then p_target in ('host', 'waiter', 'kitchen')
    else false
  end;
$$;

-- ============================================================ station functions
CREATE OR REPLACE FUNCTION public.pos_set_ticket_status(p_tenant_id uuid, p_order_id uuid, p_send_batch integer, p_station text, p_status text)
 RETURNS SETOF order_lines
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_count int;
  v_from text[];
begin
  perform private.pos_require_role(p_tenant_id, array['owner','manager','waiter','kitchen']::public.tenant_role[], 'kds');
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
end $function$

;
CREATE OR REPLACE FUNCTION public.pos_bump_ticket(p_tenant_id uuid, p_order_id uuid, p_send_batch integer, p_station text)
 RETURNS SETOF order_lines
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  perform private.pos_require_role(p_tenant_id, array['owner','manager','waiter','kitchen']::public.tenant_role[], 'kds');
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
end $function$

;
CREATE OR REPLACE FUNCTION public.pos_unbump_ticket(p_tenant_id uuid, p_order_id uuid, p_send_batch integer, p_station text)
 RETURNS SETOF order_lines
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  perform private.pos_require_role(p_tenant_id, array['owner','manager','waiter','kitchen']::public.tenant_role[], 'kds');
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
end $function$

;

-- pos_set_line_status: 'preparing' and 'ready' are station transitions (kitchen allowed, feature kds); 'served' is the
-- waiter's and stays without kitchen (feature pos).
CREATE OR REPLACE FUNCTION public.pos_set_line_status(p_tenant_id uuid, p_line_id uuid, p_status text)
 RETURNS order_lines
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_order_id uuid;
  v_line public.order_lines;
begin
  perform private.pos_require_role(
    p_tenant_id,
    case when p_status in ('preparing', 'ready') then array['owner','manager','waiter','kitchen']
         else array['owner','manager','waiter'] end::public.tenant_role[],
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
end $function$

;

-- ============================================================ payments and payment_lines: not for kitchen
drop policy payment_lines_select on public.payment_lines;
create policy payment_lines_select on public.payment_lines for select to authenticated
using (
  private.has_role(tenant_id, array['owner','manager','host','waiter']::public.tenant_role[])
  and (select private.tenant_has_feature(tenant_id, 'pos'))
  and (
    private.has_role(tenant_id, array['owner','manager']::public.tenant_role[])
    or private.order_is_open(tenant_id, (select p.order_id from public.payments p where p.tenant_id = payment_lines.tenant_id and p.id = payment_lines.payment_id))
  )
);

drop policy payments_select on public.payments;
create policy payments_select on public.payments for select to authenticated
using (
  private.has_role(tenant_id, array['owner','manager','host','waiter']::public.tenant_role[])
  and (select private.tenant_has_feature(tenant_id, 'pos'))
  and (
    private.has_role(tenant_id, array['owner','manager']::public.tenant_role[])
    or private.order_is_open(tenant_id, order_id)
  )
);

-- ============================================================ the demo plan switch was is_member: not kitchen
CREATE OR REPLACE FUNCTION public.set_demo_plan(p_tenant_id uuid, p_plan_code text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_slot uuid;
begin
  if p_tenant_id is null or not private.has_role(p_tenant_id, array['owner','manager','host','waiter']::public.tenant_role[]) then perform private.plan_raise('forbidden'); end if;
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
end $function$

;
CREATE OR REPLACE FUNCTION public.notify_demo_plan(p_tenant_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if p_tenant_id is null or not private.has_role(p_tenant_id, array['owner','manager','host','waiter']::public.tenant_role[]) then perform private.plan_raise('forbidden'); end if;
  if not exists (select 1 from public.tenants where id = p_tenant_id and is_demo) then
    perform private.plan_raise('not_demo_tenant');
  end if;
  update private.demo_plan_changes set notified_at = now()
  where tenant_id = p_tenant_id and notified_at is null and changed_at > now() - interval '10 seconds';
  if not found then perform private.plan_raise('demo_plan_rate_limited'); end if;
  perform private.notify_plan(p_tenant_id);
end $function$

;

-- ============================================================ admin: active owners and members only
CREATE OR REPLACE FUNCTION public.admin_list_tenants(p_admin_user_id uuid, p_search text DEFAULT NULL::text, p_limit integer DEFAULT 50, p_offset integer DEFAULT 0)
 RETURNS TABLE(id uuid, name text, slug text, timezone text, plan_code text, is_demo boolean, currency text, currency_symbol text, symbol_position text, symbol_space boolean, decimal_separator text, thousands_separator text, created_at timestamp with time zone, owner_state text, total_count bigint)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_like text;
begin
  if not private.is_platform_admin(p_admin_user_id) then perform private.admin_raise('forbidden'); end if;
  if p_limit is null or p_limit not between 1 and 200 then perform private.admin_raise('invalid_input', 'limit'); end if;
  if p_offset is null or p_offset < 0 then perform private.admin_raise('invalid_input', 'offset'); end if;
  v_like := case when nullif(btrim(p_search), '') is null then null
    else '%' || replace(replace(replace(btrim(p_search), '\', '\\'), '%', '\%'), '_', '\_') || '%' end;
  return query
    select t.id, t.name, t.slug, t.timezone, t.plan_code::text, t.is_demo,
           t.currency, t.currency_symbol, t.symbol_position, t.symbol_space,
           t.decimal_separator, t.thousands_separator, t.created_at,
           -- an ACTIVE owner row in tenant_members, never accepted_at (spec 010 AC 10)
           case
             when exists (select 1 from public.tenant_members m where m.tenant_id = t.id and m.role = 'owner' and m.active) then 'has_owner'
             when exists (select 1 from public.tenant_invites i
                          where i.tenant_id = t.id and i.accepted_at is null and i.revoked_at is null
                            and (i.expires_at is null or i.expires_at >= now())) then 'invite_open'
             else 'no_owner' end,
           count(*) over ()
    from public.tenants t
    where v_like is null or t.name ilike v_like or t.slug ilike v_like
    order by t.created_at, t.id
    limit p_limit offset p_offset;
end $function$

;
CREATE OR REPLACE FUNCTION public.admin_plan_usage(p_admin_user_id uuid, p_tenant_id uuid)
 RETURNS TABLE(plan_code text, plan_name text, sort_order integer, max_staff integer, max_areas integer, staff_count bigint, area_count bigint, is_current boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_current text;
  v_staff bigint;
  v_areas bigint;
begin
  if not private.is_platform_admin(p_admin_user_id) then perform private.admin_raise('forbidden'); end if;
  if p_tenant_id is null then perform private.admin_raise('invalid_input', 'tenant_id'); end if;
  select t.plan_code into v_current from public.tenants t where t.id = p_tenant_id;
  if not found then perform private.admin_raise('not_found'); end if;
  -- turned-off members do not count toward max_staff (spec 006 AC 26)
  select count(*) into v_staff from public.tenant_members m where m.tenant_id = p_tenant_id and m.active;
  select count(*) into v_areas from public.areas a where a.tenant_id = p_tenant_id;
  return query
    select p.code, p.name, p.sort_order,
      (select case when count(*) = 0 then 0 when bool_or(f.max_staff is null) then null else max(f.max_staff) end
         from public.plan_features f where f.plan_code = p.code),
      (select case when count(*) = 0 then 0 when bool_or(f.max_areas is null) then null else max(f.max_areas) end
         from public.plan_features f where f.plan_code = p.code),
      v_staff, v_areas, p.code = v_current
    from public.plans p
    order by p.sort_order;
end $function$

;

-- ============================================================ demo: kitchen@<tenant>.demo is a kitchen member
CREATE OR REPLACE FUNCTION private.seed_demo_tenant()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  -- ONE hash for every demo user (cost 10, see above), kept in private.demo_password_hashes for the reset
  v_hash text := extensions.crypt('Password@123!', extensions.gen_salt('bf', 10));
begin
  -- Never write demo data into a tenant that is not the demo.
  if exists (select 1 from public.tenants where slug = 'bistro' and not is_demo) then
    perform private.plan_raise('not_demo_tenant');
  end if;

  -- bistro is the demo tenant (is_demo), on the Full plan.
  insert into public.tenants (id, slug, name, timezone, is_demo, plan_code) values
    ('10000000-0000-0000-0000-000000000001', 'bistro', 'Bistro Central', 'Europe/Bucharest', true, 'full')
  on conflict (id) do update set name = excluded.name, timezone = excluded.timezone, og_image_url = null
  where public.tenants.slug = 'bistro' and public.tenants.is_demo;  -- the reset restores the profile
  if not exists (select 1 from public.tenants where id = '10000000-0000-0000-0000-000000000001' and slug = 'bistro' and is_demo) then
    perform private.plan_raise('not_demo_tenant');  -- the id is taken by another tenant
  end if;


  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
    confirmation_token, recovery_token, email_change, email_change_token_new, email_change_token_current, phone_change, phone_change_token, reauthentication_token) values
    ('00000000-0000-0000-0000-000000000000', '11111111-0000-0000-0000-000000000001', 'authenticated', 'authenticated', 'manager@bistro.demo', v_hash, now(),
     '{"provider":"email","providers":["email"]}', '{}', now(), now(), '', '', '', '', '', '', '', ''),
    ('00000000-0000-0000-0000-000000000000', '11111111-0000-0000-0000-000000000002', 'authenticated', 'authenticated', 'waiter@bistro.demo', v_hash, now(),
     '{"provider":"email","providers":["email"]}', '{}', now(), now(), '', '', '', '', '', '', '', '')
  on conflict (id) do nothing;


  insert into auth.identities (id, user_id, provider, provider_id, identity_data, last_sign_in_at, created_at, updated_at) values
    ('11111111-0000-0000-0000-000000000001', '11111111-0000-0000-0000-000000000001', 'email', '11111111-0000-0000-0000-000000000001', jsonb_build_object('sub', '11111111-0000-0000-0000-000000000001', 'email', 'manager@bistro.demo', 'email_verified', true, 'phone_verified', false), now(), now(), now()),
    ('11111111-0000-0000-0000-000000000002', '11111111-0000-0000-0000-000000000002', 'email', '11111111-0000-0000-0000-000000000002', jsonb_build_object('sub', '11111111-0000-0000-0000-000000000002', 'email', 'waiter@bistro.demo', 'email_verified', true, 'phone_verified', false), now(), now(), now())
  on conflict do nothing;


  insert into public.tenant_members (tenant_id, user_id, role, display_name) values
    ('10000000-0000-0000-0000-000000000001', '11111111-0000-0000-0000-000000000001', 'manager', 'Andrei Popa'),
    ('10000000-0000-0000-0000-000000000001', '11111111-0000-0000-0000-000000000002', 'waiter', 'Ioana Marin')
  on conflict do nothing;


  insert into public.areas (id, tenant_id, name, sort_order, grid_width, grid_height) values
    ('a0000000-0000-0000-0001-000000000001', '10000000-0000-0000-0000-000000000001', 'Salon', 1, 20, 13),
    ('a0000000-0000-0000-0001-000000000002', '10000000-0000-0000-0000-000000000001', 'Terasă', 2, 12, 8)
  on conflict do nothing;


  -- Grid units: pos_x / pos_y is the top-left corner, width / height the size (spec 003 amendment 3).
  -- Rooms are drawn to fit the POS map viewport at 44 px per unit (at most 20x13 units); no overlaps.
  insert into public.dining_tables (id, tenant_id, area_id, label, seats, shape, width, height, pos_x, pos_y) values
    ('d0000000-0000-0000-0001-000000000001', '10000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0001-000000000001', 'S1', 2, 'square', 2, 2, 2, 2),
    ('d0000000-0000-0000-0001-000000000002', '10000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0001-000000000001', 'S2', 2, 'square', 2, 2, 5, 2),
    ('d0000000-0000-0000-0001-000000000003', '10000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0001-000000000001', 'S3', 4, 'square', 2, 2, 8, 2),
    ('d0000000-0000-0000-0001-000000000004', '10000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0001-000000000001', 'S4', 4, 'square', 2, 2, 11, 2),
    ('d0000000-0000-0000-0001-000000000005', '10000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0001-000000000001', 'S5', 6, 'rectangle', 3, 2, 2, 6),
    ('d0000000-0000-0000-0001-000000000006', '10000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0001-000000000001', 'S6', 8, 'rectangle', 4, 2, 6, 6),
    ('d0000000-0000-0000-0001-000000000007', '10000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0001-000000000002', 'T1', 2, 'square', 2, 2, 1, 1),
    ('d0000000-0000-0000-0001-000000000008', '10000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0001-000000000002', 'T2', 4, 'square', 2, 2, 4, 1),
    ('d0000000-0000-0000-0001-000000000009', '10000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0001-000000000002', 'T3', 4, 'square', 2, 2, 7, 1),
    ('d0000000-0000-0000-0001-000000000010', '10000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0001-000000000002', 'T4', 6, 'rectangle', 4, 2, 2, 4)
  on conflict do nothing;


  -- Prices in bani (RON minor units).
  insert into public.menu_categories (id, tenant_id, name, sort_order) values
    ('c0000000-0000-0000-0001-000000000001', '10000000-0000-0000-0000-000000000001', 'Ciorbe și supe', 1),
    ('c0000000-0000-0000-0001-000000000002', '10000000-0000-0000-0000-000000000001', 'Feluri principale', 2),
    ('c0000000-0000-0000-0001-000000000003', '10000000-0000-0000-0000-000000000001', 'Salate', 3),
    ('c0000000-0000-0000-0001-000000000004', '10000000-0000-0000-0000-000000000001', 'Desert', 4),
    ('c0000000-0000-0000-0001-000000000005', '10000000-0000-0000-0000-000000000001', 'Băuturi', 5)
  on conflict do nothing;


  insert into public.menu_items (id, tenant_id, category_id, name, description, price_minor, currency, available, sort_order) values
    ('e0000000-0000-0000-0001-000000000001', '10000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0001-000000000001', 'Ciorbă de burtă', 'Ciorbă tradițională cu smântână și ardei iute', 2800, 'RON', true, 1),
    ('e0000000-0000-0000-0001-000000000002', '10000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0001-000000000001', 'Ciorbă de perișoare', 'Cu legume și tarhon', 2200, 'RON', true, 2),
    ('e0000000-0000-0000-0001-000000000003', '10000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0001-000000000001', 'Supă cremă de ciuperci', 'Cu crutoane de usturoi', 2000, 'RON', true, 3),
    ('e0000000-0000-0000-0001-000000000004', '10000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0001-000000000001', 'Ciorbă de legume', 'Ciorbă de post, cu legume de sezon', 1800, 'RON', true, 4),
    ('e0000000-0000-0000-0001-000000000005', '10000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0001-000000000001', 'Supă de pui cu tăiței', 'Rețeta casei', 1900, 'RON', true, 5),
    ('e0000000-0000-0000-0001-000000000006', '10000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0001-000000000002', 'Șnițel de pui', 'Cu piure de cartofi și salată de varză', 3800, 'RON', true, 1),
    ('e0000000-0000-0000-0001-000000000007', '10000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0001-000000000002', 'Sarmale cu mămăligă', 'Trei sarmale în foi de varză, smântână', 3600, 'RON', true, 2),
    ('e0000000-0000-0000-0001-000000000008', '10000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0001-000000000002', 'Mici cu muștar', 'Cinci mici la grătar, cartofi prăjiți', 3200, 'RON', true, 3),
    ('e0000000-0000-0000-0001-000000000009', '10000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0001-000000000002', 'Cotlet de porc la grătar', 'Cu legume la grătar', 4200, 'RON', true, 4),
    ('e0000000-0000-0000-0001-000000000010', '10000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0001-000000000002', 'Papanași cu smântână', 'Papanași prăjiți cu dulceață de vișine', 2800, 'RON', false, 5),
    ('e0000000-0000-0000-0001-000000000011', '10000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0001-000000000002', 'Păstrăv la grătar', 'Cu cartofi natur și lămâie', 4600, 'RON', true, 6),
    ('e0000000-0000-0000-0001-000000000012', '10000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0001-000000000002', 'Paste carbonara', 'Cu guanciale și parmezan', 3400, 'RON', true, 7),
    ('e0000000-0000-0000-0001-000000000013', '10000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0001-000000000003', 'Salată de vinete', 'Cu ceapă și roșii', 1800, 'RON', true, 1),
    ('e0000000-0000-0000-0001-000000000014', '10000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0001-000000000003', 'Salată caprese', 'Roșii, mozzarella, busuioc', 2400, 'RON', true, 2),
    ('e0000000-0000-0000-0001-000000000015', '10000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0001-000000000003', 'Salată Caesar', 'Cu piept de pui și parmezan', 2800, 'RON', true, 3),
    ('e0000000-0000-0000-0001-000000000016', '10000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0001-000000000003', 'Salată de boeuf', 'Cu maioneză de casă', 2200, 'RON', true, 4),
    ('e0000000-0000-0000-0001-000000000017', '10000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0001-000000000004', 'Papanași', 'Cu smântână și dulceață de afine', 2600, 'RON', true, 1),
    ('e0000000-0000-0000-0001-000000000018', '10000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0001-000000000004', 'Clătite cu dulceață', 'Trei clătite cu dulceață de caise', 1800, 'RON', true, 2),
    ('e0000000-0000-0000-0001-000000000019', '10000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0001-000000000004', 'Tort de ciocolată', 'O felie de tort cu ganache', 2000, 'RON', true, 3),
    ('e0000000-0000-0000-0001-000000000020', '10000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0001-000000000004', 'Cheesecake', 'Cu sos de fructe de pădure', 2200, 'RON', false, 4),
    ('e0000000-0000-0000-0001-000000000021', '10000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0001-000000000005', 'Apă plată 0.5L', null, 600, 'RON', true, 1),
    ('e0000000-0000-0000-0001-000000000022', '10000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0001-000000000005', 'Apă minerală 0.5L', null, 600, 'RON', true, 2),
    ('e0000000-0000-0000-0001-000000000023', '10000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0001-000000000005', 'Limonadă de casă', 'Cu mentă și lămâie', 1400, 'RON', true, 3),
    ('e0000000-0000-0000-0001-000000000024', '10000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0001-000000000005', 'Cafea espresso', null, 900, 'RON', true, 4),
    ('e0000000-0000-0000-0001-000000000025', '10000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0001-000000000005', 'Cappuccino', null, 1200, 'RON', true, 5),
    ('e0000000-0000-0000-0001-000000000026', '10000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0001-000000000005', 'Bere Ursus 0.5L', 'Bere la sticlă', 1100, 'RON', true, 6),
    ('e0000000-0000-0000-0001-000000000027', '10000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0001-000000000005', 'Vin roșu casa 150ml', 'Fetească neagră', 1500, 'RON', true, 7),
    ('e0000000-0000-0000-0001-000000000028', '10000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0001-000000000005', 'Suc natural de portocale', null, 1600, 'RON', true, 8)
  on conflict do nothing;


  -- ---------------------------------------------------------------- public page (spec 002)
  update public.tenants set
    description = 'Bucătărie românească modernă în inima orașului, cu ingrediente de la producători locali.',
    address = 'Strada Lipscani 12, București',
    phone = '+40 21 555 0101'
  where slug = 'bistro' and is_demo;


  -- weekday: 0 = Monday. closes_at <= opens_at means the period ends after midnight.
  insert into public.opening_hours (id, tenant_id, weekday, opens_at, closes_at) values
    ('f0000000-0000-0000-0001-000000000001', '10000000-0000-0000-0000-000000000001', 0, '11:00', '23:00'),
    ('f0000000-0000-0000-0001-000000000002', '10000000-0000-0000-0000-000000000001', 1, '11:00', '23:00'),
    ('f0000000-0000-0000-0001-000000000003', '10000000-0000-0000-0000-000000000001', 2, '11:00', '23:00'),
    ('f0000000-0000-0000-0001-000000000004', '10000000-0000-0000-0000-000000000001', 3, '11:00', '23:00'),
    ('f0000000-0000-0000-0001-000000000005', '10000000-0000-0000-0000-000000000001', 4, '12:00', '01:00'),
    ('f0000000-0000-0000-0001-000000000006', '10000000-0000-0000-0000-000000000001', 5, '12:00', '01:00'),
    ('f0000000-0000-0000-0001-000000000007', '10000000-0000-0000-0000-000000000001', 6, '12:00', '22:00')
  on conflict do nothing;


  -- Allergen and dietary labels (items not listed have none).
  update public.menu_items m set allergens = v.allergens::text[], dietary = v.dietary::text[]
  from (values
    ('e0000000-0000-0000-0001-000000000001', '{milk}', '{spicy}'),
    ('e0000000-0000-0000-0001-000000000002', '{gluten,eggs,celery}', '{}'),
    ('e0000000-0000-0000-0001-000000000003', '{gluten,milk}', '{vegetarian}'),
    ('e0000000-0000-0000-0001-000000000004', '{celery}', '{vegetarian,vegan}'),
    ('e0000000-0000-0000-0001-000000000005', '{gluten,eggs,celery}', '{}'),
    ('e0000000-0000-0000-0001-000000000006', '{gluten,eggs}', '{}'),
    ('e0000000-0000-0000-0001-000000000007', '{milk}', '{}'),
    ('e0000000-0000-0000-0001-000000000008', '{mustard}', '{spicy}'),
    ('e0000000-0000-0000-0001-000000000010', '{gluten,eggs,milk}', '{vegetarian}'),
    ('e0000000-0000-0000-0001-000000000011', '{fish}', '{}'),
    ('e0000000-0000-0000-0001-000000000012', '{gluten,eggs,milk}', '{}'),
    ('e0000000-0000-0000-0001-000000000013', '{}', '{vegetarian,vegan}'),
    ('e0000000-0000-0000-0001-000000000014', '{milk}', '{vegetarian}'),
    ('e0000000-0000-0000-0001-000000000015', '{gluten,eggs,fish,milk,mustard}', '{}'),
    ('e0000000-0000-0000-0001-000000000016', '{eggs,mustard,celery}', '{}'),
    ('e0000000-0000-0000-0001-000000000017', '{gluten,eggs,milk}', '{vegetarian}'),
    ('e0000000-0000-0000-0001-000000000018', '{gluten,eggs,milk}', '{vegetarian}'),
    ('e0000000-0000-0000-0001-000000000019', '{gluten,eggs,milk,soybeans}', '{vegetarian}'),
    ('e0000000-0000-0000-0001-000000000020', '{gluten,eggs,milk}', '{vegetarian}'),
    ('e0000000-0000-0000-0001-000000000021', '{}', '{vegetarian,vegan}'),
    ('e0000000-0000-0000-0001-000000000022', '{}', '{vegetarian,vegan}'),
    ('e0000000-0000-0000-0001-000000000023', '{}', '{vegetarian,vegan}'),
    ('e0000000-0000-0000-0001-000000000024', '{}', '{vegetarian,vegan}'),
    ('e0000000-0000-0000-0001-000000000025', '{milk}', '{vegetarian}'),
    ('e0000000-0000-0000-0001-000000000026', '{gluten}', '{vegetarian,vegan}'),
    ('e0000000-0000-0000-0001-000000000027', '{sulphites}', '{vegetarian,vegan}'),
    ('e0000000-0000-0000-0001-000000000028', '{}', '{vegetarian,vegan}')
  ) as v(id, allergens, dietary)
  where m.id = v.id::uuid and m.tenant_id = '10000000-0000-0000-0000-000000000001';


  -- ---------------------------------------------------------------- POS (spec 003)
  -- Drinks go to the bar display, everything else to the kitchen (the column default).
  update public.menu_categories set station = 'bar'
  where tenant_id = '10000000-0000-0000-0000-000000000001' and name = 'Băuturi';


  -- Kitchen tablets log in with a waiter account (spec AC 1). Same password as the other demo users.
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
    confirmation_token, recovery_token, email_change, email_change_token_new, email_change_token_current, phone_change, phone_change_token, reauthentication_token) values
    ('00000000-0000-0000-0000-000000000000', '11111111-0000-0000-0000-000000000006', 'authenticated', 'authenticated', 'kitchen@bistro.demo', v_hash, now(),
     '{"provider":"email","providers":["email"]}', '{}', now(), now(), '', '', '', '', '', '', '', '')
  on conflict (id) do nothing;


  insert into auth.identities (id, user_id, provider, provider_id, identity_data, last_sign_in_at, created_at, updated_at) values
    ('11111111-0000-0000-0000-000000000006', '11111111-0000-0000-0000-000000000006', 'email', '11111111-0000-0000-0000-000000000006', jsonb_build_object('sub', '11111111-0000-0000-0000-000000000006', 'email', 'kitchen@bistro.demo', 'email_verified', true, 'phone_verified', false), now(), now(), now())
  on conflict do nothing;


  insert into public.tenant_members (tenant_id, user_id, role, display_name) values
    ('10000000-0000-0000-0000-000000000001', '11111111-0000-0000-0000-000000000006', 'kitchen', 'Vlad Constantin')
  on conflict do nothing;


  -- Read-only demo users (role host) so /pos read-only behaviour is provable (spec 003 AC 2, AC 35).
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
    confirmation_token, recovery_token, email_change, email_change_token_new, email_change_token_current, phone_change, phone_change_token, reauthentication_token) values
    ('00000000-0000-0000-0000-000000000000', '11111111-0000-0000-0000-000000000008', 'authenticated', 'authenticated', 'host@bistro.demo', v_hash, now(),
     '{"provider":"email","providers":["email"]}', '{}', now(), now(), '', '', '', '', '', '', '', '')
  on conflict (id) do nothing;


  insert into auth.identities (id, user_id, provider, provider_id, identity_data, last_sign_in_at, created_at, updated_at) values
    ('11111111-0000-0000-0000-000000000008', '11111111-0000-0000-0000-000000000008', 'email', '11111111-0000-0000-0000-000000000008', jsonb_build_object('sub', '11111111-0000-0000-0000-000000000008', 'email', 'host@bistro.demo', 'email_verified', true, 'phone_verified', false), now(), now(), now())
  on conflict do nothing;


  insert into public.tenant_members (tenant_id, user_id, role, display_name) values
    ('10000000-0000-0000-0000-000000000001', '11111111-0000-0000-0000-000000000008', 'host', 'Daria Neagu')
  on conflict do nothing;


  -- Bar stools: 1x1 stools beside the bar element, one open order each like any table.
  insert into public.dining_tables (id, tenant_id, area_id, label, seats, shape, width, height, pos_x, pos_y) values
    ('d0000000-0000-0000-0001-000000000021', '10000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0001-000000000001', 'B1', 1, 'stool', 1, 1, 15, 2),
    ('d0000000-0000-0000-0001-000000000022', '10000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0001-000000000001', 'B2', 1, 'stool', 1, 1, 15, 4),
    ('d0000000-0000-0000-0001-000000000023', '10000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0001-000000000001', 'B3', 1, 'stool', 1, 1, 15, 6),
    ('d0000000-0000-0000-0001-000000000024', '10000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0001-000000000001', 'B4', 1, 'stool', 1, 1, 15, 8),
    ('d0000000-0000-0000-0001-000000000025', '10000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0001-000000000001', 'B5', 1, 'stool', 1, 1, 15, 10)
  on conflict do nothing;


  -- Map elements: walls along the room edges, an entrance and the bar counter (drawn under the tables).
  insert into public.map_elements (id, tenant_id, area_id, kind, pos_x, pos_y, width, height, label) values
    ('e0000000-0000-0000-0001-000000000001', '10000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0001-000000000001', 'wall', 0, 0, 20, 1, null),
    ('e0000000-0000-0000-0001-000000000002', '10000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0001-000000000001', 'wall', 0, 1, 1, 12, null),
    ('e0000000-0000-0000-0001-000000000003', '10000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0001-000000000001', 'wall', 19, 1, 1, 12, null),
    ('e0000000-0000-0000-0001-000000000004', '10000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0001-000000000001', 'wall', 1, 12, 8, 1, null),
    ('e0000000-0000-0000-0001-000000000005', '10000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0001-000000000001', 'wall', 12, 12, 7, 1, null),
    ('e0000000-0000-0000-0001-000000000006', '10000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0001-000000000001', 'entrance', 9, 12, 3, 1, 'Entrance'),
    ('e0000000-0000-0000-0001-000000000007', '10000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0001-000000000001', 'bar', 16, 2, 2, 9, 'Bar'),
    ('e0000000-0000-0000-0001-000000000008', '10000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0001-000000000002', 'wall', 0, 0, 12, 1, null),
    ('e0000000-0000-0000-0001-000000000009', '10000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0001-000000000002', 'wall', 0, 7, 12, 1, null),
    ('e0000000-0000-0000-0001-000000000010', '10000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0001-000000000002', 'entrance', 11, 3, 1, 2, 'Entrance')
  on conflict do nothing;

  -- The hash the reset restores. A stored hash is kept (on conflict do nothing); the reset converges every user to it.
  insert into private.demo_password_hashes (user_id, hash)
  select u.id, v_hash from auth.users u
  where u.id in ('11111111-0000-0000-0000-000000000001', '11111111-0000-0000-0000-000000000002',
                 '11111111-0000-0000-0000-000000000006', '11111111-0000-0000-0000-000000000008')
  on conflict (user_id) do nothing;
end $function$

;
CREATE OR REPLACE FUNCTION private.reset_demo_tenant(p_tenant_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if p_tenant_id is null or not exists (select 1 from public.tenants where id = p_tenant_id and is_demo) then
    perform private.plan_raise('not_demo_tenant');
  end if;

  -- Reservations and the queue first: they reference dining_tables (restrict), and the notifications (reservation
  -- and queue rows alike) reference them. The queue's secrets (token hashes, subscriptions) go with its entries.
  delete from public.notifications where tenant_id = p_tenant_id;
  delete from public.queue_events where tenant_id = p_tenant_id;
  delete from public.queue_entry_secrets where tenant_id = p_tenant_id;
  delete from public.queue_entries where tenant_id = p_tenant_id;
  delete from public.queue_settings where tenant_id = p_tenant_id;  -- back to the defaults, re-seeded below
  delete from public.reservation_events where tenant_id = p_tenant_id;
  delete from public.reservations where tenant_id = p_tenant_id;
  delete from public.reservation_settings where tenant_id = p_tenant_id;  -- back to the defaults, re-seeded below

  -- Spec 006 AC 37: staff invites are cleared (invites are off on the demo, so any row is a leftover).
  delete from public.tenant_invites where tenant_id = p_tenant_id;

  delete from public.payment_lines where tenant_id = p_tenant_id;
  delete from public.payments where tenant_id = p_tenant_id;
  delete from public.order_lines where tenant_id = p_tenant_id;
  delete from public.orders where tenant_id = p_tenant_id;
  -- Every order is gone, so order numbers start again at 1 (pos_open_order recreates a missing row).
  update private.order_counters set last_number = 0 where tenant_id = p_tenant_id;
  delete from private.demo_plan_changes where tenant_id = p_tenant_id;

  if p_tenant_id = '10000000-0000-0000-0000-000000000001' then
    -- children before parents; areas last (dining_tables and map_elements cascade from it, but be explicit)
    delete from public.map_elements where tenant_id = p_tenant_id;
    delete from public.dining_tables where tenant_id = p_tenant_id;
    delete from public.areas where tenant_id = p_tenant_id;
    delete from public.menu_items where tenant_id = p_tenant_id;
    delete from public.menu_categories where tenant_id = p_tenant_id;
    delete from public.opening_hours where tenant_id = p_tenant_id;
  end if;

  update public.tenants
  set plan_code = 'full', currency = 'RON', currency_symbol = 'lei', symbol_position = 'suffix',
      symbol_space = true, decimal_separator = ',', thousands_separator = '.'
  where id = p_tenant_id;
  if p_tenant_id = '10000000-0000-0000-0000-000000000001' then
    perform private.seed_demo_tenant();  -- re-inserts the rows deleted above and the profile (name, public fields)
  end if;
  update public.menu_items set currency = 'RON' where tenant_id = p_tenant_id and currency <> 'RON';
  if p_tenant_id <> '10000000-0000-0000-0000-000000000001' then
    -- the demo restaurant keeps its seeded availability (two items are unavailable on purpose)
    update public.menu_items set available = true where tenant_id = p_tenant_id and not available;
  end if;

  -- Members (spec 006 AC 37): role, display name and active back to the seeded values (supabase/seed.sql
  -- and seed-fixtures.sql, keyed by the fixed demo user ids). A deleted membership of the demo restaurant is
  -- re-inserted by seed_demo_tenant above. Same guard as the passwords: a user who also belongs to a real tenant
  -- is left alone.
  update public.tenant_members m
  set display_name = d.display_name, role = d.role::public.tenant_role, active = true
  from (values
    ('11111111-0000-0000-0000-000000000001'::uuid, 'Andrei Popa', 'manager'),
    ('11111111-0000-0000-0000-000000000002'::uuid, 'Ioana Marin', 'waiter'),
    ('11111111-0000-0000-0000-000000000003'::uuid, 'Elena Dumitrescu', 'manager'),
    ('11111111-0000-0000-0000-000000000004'::uuid, 'Mihai Stan', 'waiter'),
    ('11111111-0000-0000-0000-000000000005'::uuid, 'Corina Radu', 'host'),
    ('11111111-0000-0000-0000-000000000006'::uuid, 'Vlad Constantin', 'kitchen'),
    ('11111111-0000-0000-0000-000000000007'::uuid, 'Radu Ionescu', 'kitchen'),
    ('11111111-0000-0000-0000-000000000008'::uuid, 'Daria Neagu', 'host'),
    ('11111111-0000-0000-0000-000000000009'::uuid, 'Sorin Matei', 'host')
  ) as d(user_id, display_name, role)
  where m.tenant_id = p_tenant_id and m.user_id = d.user_id
    and (m.display_name <> d.display_name or m.role::text <> d.role or not m.active)
    and not exists (
      select 1 from public.tenant_members m2
      join public.tenants t2 on t2.id = m2.tenant_id
      where m2.user_id = m.user_id and not t2.is_demo);

  perform private.demo_last_seen(p_tenant_id);  -- "Last active" back to the seeded, staggered values

  -- Demo accounts' passwords: the demo seed password (see supabase/seed.sql), for the fixed seeded demo
  -- accounts only. Never add a real person to a demo tenant; the real-tenant guard below is a second safeguard.
  -- The stored hash (private.demo_password_hashes) is copied, never re-hashed. The transaction-local flag lets
  -- private.guard_demo_password allow this one update; it is switched off again right after.
  perform set_config('app.demo_reset', 'on', true);
  update auth.users u
  set encrypted_password = h.hash
  from private.demo_password_hashes h
  where h.user_id = u.id and u.encrypted_password is distinct from h.hash
    and u.id in (select m.user_id from public.tenant_members m where m.tenant_id = p_tenant_id)
    -- only the fixed seeded demo accounts (supabase/seed.sql): never a member added later
    -- (seeding a new demo user: its id must match this pattern, or its password is not restored)
    and u.id::text ~ '^11111111-0000-0000-0000-0000000000[0-9a-f]{2}$'
    -- never touch a user who also belongs to a real tenant (their password is not a demo password)
    and not exists (
      select 1 from public.tenant_members m2
      join public.tenants t2 on t2.id = m2.tenant_id
      where m2.user_id = u.id and not t2.is_demo);
  perform set_config('app.demo_reset', 'off', true);

  -- The sample floor (spec AC 6): last, because it needs the restored counter, plan and menu.
  perform private.seed_demo_orders(p_tenant_id);
  -- Spec 004 AC 16: settings, bookings, events and held messages.
  perform private.seed_demo_reservations(p_tenant_id);
  -- Spec 005 AC 13: settings and a realistic queue.
  perform private.seed_demo_queue(p_tenant_id);
end $function$

;

-- Existing demo databases: move the two kitchen accounts now instead of waiting for the nightly reset.
update public.tenant_members m set role = 'kitchen'
from public.tenants t
where t.id = m.tenant_id and t.is_demo and m.role = 'waiter'
  and m.user_id in ('11111111-0000-0000-0000-000000000006', '11111111-0000-0000-0000-000000000007');

-- ============================================================ the sold-out switch: host too (spec 006 Q-X), never kitchen
create or replace function public.set_menu_item_available(p_item_id uuid, p_available boolean)
returns public.menu_items
language plpgsql security definer set search_path = '' as $$
declare
  v_tenant_id uuid;
  v_item public.menu_items;
begin
  select tenant_id into v_tenant_id from public.menu_items where id = p_item_id;
  -- an unknown item is answered like a foreign one (forbidden), so the id cannot be probed
  if not found then perform private.pos_raise('forbidden'); end if;
  perform private.pos_require_role(v_tenant_id, array['owner','manager','host','waiter']::public.tenant_role[]);
  if p_available is null then perform private.pos_raise('invalid_input', 'available'); end if;
  update public.menu_items set available = p_available where id = p_item_id and tenant_id = v_tenant_id
  returning * into v_item;
  return v_item;
end $$;
