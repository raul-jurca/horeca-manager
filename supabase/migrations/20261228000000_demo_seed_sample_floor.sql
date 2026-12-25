-- Spec 013 AC 6 and AC 23 (P4, #69): the sample floor and the demo tenant's data in the database.
--
--   A. private.seed_demo_orders(tenant_id): the fixed set of sample orders (about 4 open orders), times relative
--      to now(), numbers from the counter, no guest personal data. Idempotent. Refuses a tenant that is not
--      the demo. private.reset_demo_tenant calls it at the end; supabase/seed.sql calls it for bistro.
--   B. private.seed_demo_tenant(): the demo restaurant (bistro): tenant, staff accounts, rooms, tables, menu,
--      public page. Idempotent (on conflict do nothing). It lives in a function because a production
--      `db push` runs no seed (spec AC 23): the demo tenant reaches production through
--      private.ensure_demo_tenant(), which the server-only reset entry point calls once after deploy and nightly.
--   C. private.ensure_demo_tenant(): "create or reset". Creates the demo tenant when it is missing, then resets it.
--      Refuses to touch a slug that exists but is not a demo tenant.
--
-- Later phases that add demo data extend seed_demo_tenant (data) and reset_demo_tenant (reset) in a new migration.
-- The data in B is the former supabase/seed.sql content for bistro; barul-vechi and the e2e tenants moved to
-- supabase/seed-fixtures.sql (local and CI only).

-- ============================================================ helper
-- Fixed ids for sample rows, so two runs give the same rows. md5 of tenant and a key, as a uuid.
create function private.demo_id(p_tenant_id uuid, p_key text) returns uuid
language sql immutable set search_path = '' as $$
  select md5(p_tenant_id::text || ':' || p_key)::uuid
$$;
revoke all on function private.demo_id(uuid, text) from public, anon, authenticated;

-- ============================================================ A. sample orders
-- Tables are found by label, items by their demo ids; a missing table or item just leaves that order or line
-- out. The bar-stool order is created only when the stool's area has a bar element (spec AC 6).
create function private.seed_demo_orders(p_tenant_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_waiter uuid;
  v_manager uuid;
begin
  if p_tenant_id is null or not exists (select 1 from public.tenants where id = p_tenant_id and is_demo) then
    perform private.plan_raise('not_demo_tenant');
  end if;

  -- Already seeded (a second call, or the seed after a reset): do nothing, and take no order number.
  if exists (select 1 from public.orders where tenant_id = p_tenant_id and id = private.demo_id(p_tenant_id, 'order:seated')) then
    return;
  end if;

  select user_id into v_waiter from public.tenant_members
  where tenant_id = p_tenant_id and role = 'waiter' order by user_id limit 1;
  select user_id into v_manager from public.tenant_members
  where tenant_id = p_tenant_id and role in ('owner', 'manager') order by user_id limit 1;
  if v_waiter is null then
    return;  -- nobody to open orders: a demo tenant without staff gets no sample floor
  end if;

  -- Orders. ord decides the order number (the counter is handed out in insert order).
  -- seated: just sent; attention: a ready line and a late ticket; bill: bill requested, part paid; stool: one guest at the bar.
  insert into public.orders (id, tenant_id, table_id, status, guest_count, bill_requested_at, opened_by, opened_at)
  select private.demo_id(p_tenant_id, 'order:' || v.key), p_tenant_id, t.id, 'open', v.guests,
    case when v.bill_min is not null then now() - make_interval(mins => v.bill_min) end,
    v_waiter, now() - make_interval(mins => v.opened_min)
  from (values
    (1, 'seated', 'S2', 2, null::int, 14),
    (2, 'attention', 'S4', 4, null, 50),
    (3, 'bill', 'T2', 3, 5, 75),
    (4, 'stool', 'B3', 1, null, 9)
  ) as v(ord, key, label, guests, bill_min, opened_min)
  join public.dining_tables t on t.tenant_id = p_tenant_id and t.label = v.label
  where v.key <> 'stool' or exists (
    select 1 from public.map_elements m where m.tenant_id = p_tenant_id and m.area_id = t.area_id and m.kind = 'bar')
  order by v.ord;

  -- Lines take name, price, currency and station from the menu, like pos_add_line does.
  -- The minutes are "minutes ago".
  insert into public.order_lines (id, tenant_id, order_id, menu_item_id, name, unit_price_minor, currency, station,
    quantity, note, status, send_batch, client_key, sent_at, ready_at, served_at, voided_by, void_reason, voided_at)
  select private.demo_id(p_tenant_id, 'line:' || v.key), p_tenant_id, private.demo_id(p_tenant_id, 'order:' || v.order_key),
    i.id, i.name, i.price_minor, i.currency, c.station, v.qty, v.note, v.status, v.batch,
    private.demo_id(p_tenant_id, 'line-key:' || v.key),
    now() - make_interval(mins => v.sent_min), now() - make_interval(mins => v.ready_min), now() - make_interval(mins => v.served_min),
    case when v.status = 'voided' then coalesce(v_manager, v_waiter) end,
    v.void_reason,
    case when v.status = 'voided' then now() - interval '20 minutes' end
  from (values
    -- seated (S2): first batch sent 12 minutes ago, one draft on the screen
    ('seated-1', 'seated', 'e0000000-0000-0000-0001-000000000001', 1, null, 'preparing', 1, 12, null::int, null::int, null),
    ('seated-2', 'seated', 'e0000000-0000-0000-0001-000000000002', 1, null, 'sent', 1, 12, null, null, null),
    ('seated-3', 'seated', 'e0000000-0000-0000-0001-000000000023', 2, null, 'sent', 1, 12, null, null, null),
    ('seated-4', 'seated', 'e0000000-0000-0000-0001-000000000021', 1, null, 'draft', null, null, null, null, null),
    -- attention (S4): ready lines, a late kitchen ticket, a served and a voided line
    ('attention-1', 'attention', 'e0000000-0000-0000-0001-000000000007', 1, null, 'ready', 1, 25, 3, null, null),
    ('attention-2', 'attention', 'e0000000-0000-0000-0001-000000000008', 2, 'fără muștar', 'preparing', 1, 25, null, null, null),
    ('attention-3', 'attention', 'e0000000-0000-0000-0001-000000000026', 2, null, 'ready', 1, 25, 20, null, null),
    ('attention-4', 'attention', 'e0000000-0000-0000-0001-000000000014', 1, null, 'served', 1, 25, 18, 12, null),
    ('attention-5', 'attention', 'e0000000-0000-0000-0001-000000000009', 1, null, 'voided', 1, 25, null, null, 'Clientul s-a răzgândit'),
    -- bill (T2): bill requested, everything served, part of it paid (see the payment below)
    ('bill-1', 'bill', 'e0000000-0000-0000-0001-000000000012', 2, null, 'served', 1, 60, 50, 45, null),
    ('bill-2', 'bill', 'e0000000-0000-0000-0001-000000000025', 2, null, 'served', 2, 20, 16, 14, null),
    ('bill-3', 'bill', 'e0000000-0000-0000-0001-000000000017', 1, 'fără afine', 'served', 2, 20, 12, 10, null),
    -- stool (B3): one guest at the bar
    ('stool-1', 'stool', 'e0000000-0000-0000-0001-000000000024', 1, null, 'served', 1, 8, 6, 5, null),
    ('stool-2', 'stool', 'e0000000-0000-0000-0001-000000000026', 1, null, 'sent', 2, 2, null, null, null)
  ) as v(key, order_key, item_id, qty, note, status, batch, sent_min, ready_min, served_min, void_reason)
  join public.orders o on o.tenant_id = p_tenant_id and o.id = private.demo_id(p_tenant_id, 'order:' || v.order_key)
  join public.menu_items i on i.tenant_id = p_tenant_id and i.id = v.item_id::uuid
  join public.menu_categories c on c.tenant_id = i.tenant_id and c.id = i.category_id
  on conflict do nothing;

  -- Bill (T2): one guest paid for what they had (2 cappuccino + the papanasi), cash, with a tip. The amount is
  -- the unit prices times the units, like pos_pay computes it; the rest of the bill is open.
  with covered as (
    select l.id as line_id, l.order_id, l.unit_price_minor, v.qty
    from (values ('bill-2', 2), ('bill-3', 1)) as v(key, qty)
    join public.order_lines l on l.tenant_id = p_tenant_id and l.id = private.demo_id(p_tenant_id, 'line:' || v.key)
  ), pay as (
    insert into public.payments (id, tenant_id, order_id, amount_minor, tip_minor, kind, method, client_key, created_by, created_at)
    select private.demo_id(p_tenant_id, 'payment:bill-1'), p_tenant_id, (array_agg(order_id))[1], sum(unit_price_minor * qty), 500,
      'items', 'cash', private.demo_id(p_tenant_id, 'payment-key:bill-1'), v_waiter, now() - interval '3 minutes'
    from covered
    having count(*) > 0
    on conflict do nothing
    returning id
  )
  insert into public.payment_lines (tenant_id, payment_id, order_line_id, quantity)
  select p_tenant_id, pay.id, covered.line_id, covered.qty from pay cross join covered;
end $$;
revoke all on function private.seed_demo_orders(uuid) from public, anon, authenticated;
grant execute on function private.seed_demo_orders(uuid) to service_role;

-- ============================================================ B. the demo restaurant
-- Accounts (password 'Password@123!'): manager@bistro.demo, waiter@bistro.demo, kitchen@bistro.demo (a waiter) and
-- host@bistro.demo. They are the one-click roles (DEMO_ROLES in packages/shared); a test keeps the two in step.
create function private.seed_demo_tenant() returns void
language plpgsql security definer set search_path = '' as $$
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
    ('00000000-0000-0000-0000-000000000000', '11111111-0000-0000-0000-000000000001', 'authenticated', 'authenticated', 'manager@bistro.demo', extensions.crypt('Password@123!', extensions.gen_salt('bf')), now(),
     '{"provider":"email","providers":["email"]}', '{}', now(), now(), '', '', '', '', '', '', '', ''),
    ('00000000-0000-0000-0000-000000000000', '11111111-0000-0000-0000-000000000002', 'authenticated', 'authenticated', 'waiter@bistro.demo', extensions.crypt('Password@123!', extensions.gen_salt('bf')), now(),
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
    ('00000000-0000-0000-0000-000000000000', '11111111-0000-0000-0000-000000000006', 'authenticated', 'authenticated', 'kitchen@bistro.demo', extensions.crypt('Password@123!', extensions.gen_salt('bf')), now(),
     '{"provider":"email","providers":["email"]}', '{}', now(), now(), '', '', '', '', '', '', '', '')
  on conflict (id) do nothing;


  insert into auth.identities (id, user_id, provider, provider_id, identity_data, last_sign_in_at, created_at, updated_at) values
    ('11111111-0000-0000-0000-000000000006', '11111111-0000-0000-0000-000000000006', 'email', '11111111-0000-0000-0000-000000000006', jsonb_build_object('sub', '11111111-0000-0000-0000-000000000006', 'email', 'kitchen@bistro.demo', 'email_verified', true, 'phone_verified', false), now(), now(), now())
  on conflict do nothing;


  insert into public.tenant_members (tenant_id, user_id, role, display_name) values
    ('10000000-0000-0000-0000-000000000001', '11111111-0000-0000-0000-000000000006', 'waiter', 'Vlad Constantin')
  on conflict do nothing;


  -- Read-only demo users (role host) so /pos read-only behaviour is provable (spec 003 AC 2, AC 35).
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
    confirmation_token, recovery_token, email_change, email_change_token_new, email_change_token_current, phone_change, phone_change_token, reauthentication_token) values
    ('00000000-0000-0000-0000-000000000000', '11111111-0000-0000-0000-000000000008', 'authenticated', 'authenticated', 'host@bistro.demo', extensions.crypt('Password@123!', extensions.gen_salt('bf')), now(),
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

end $$;
revoke all on function private.seed_demo_tenant() from public, anon, authenticated;
grant execute on function private.seed_demo_tenant() to service_role;

-- ============================================================ C. create or reset
-- The only way the demo tenant reaches a database that has no seed. Idempotent: run it once by hand after a
-- deploy, then nightly. Returns the demo tenant's id. A slug taken by a tenant that is not a demo is refused.
-- There is one demo tenant, slug 'bistro'. A second is_demo tenant under another slug is not supported here
-- (the landing page picks the first by slug).
create function private.ensure_demo_tenant() returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
  v_demo boolean;
begin
  select id, is_demo into v_id, v_demo from public.tenants where slug = 'bistro';
  if found and not v_demo then
    perform private.plan_raise('not_demo_tenant');
  end if;
  if not found then
    perform private.seed_demo_tenant();
    select id into v_id from public.tenants where slug = 'bistro' and is_demo;
  end if;
  perform private.reset_demo_tenant(v_id);
  return v_id;
end $$;
revoke all on function private.ensure_demo_tenant() from public, anon, authenticated;
grant execute on function private.ensure_demo_tenant() to service_role;

-- The server entry point's door. PostgREST exposes only the public schema, so the server-only module
-- (apps/web/lib/demo/reset.ts) calls this wrapper with the service role. No client role can execute it.
create function public.demo_create_or_reset() returns uuid
language sql security definer set search_path = '' as $$
  select private.ensure_demo_tenant()
$$;
revoke all on function public.demo_create_or_reset() from public, anon, authenticated;
grant execute on function public.demo_create_or_reset() to service_role;

-- ============================================================ reset_demo_tenant
-- Same function as in 20261227000000, plus the full restore (spec 013 AC 6, "Full restore") and the sample floor.
-- The demo restaurant (private.seed_demo_tenant, id ...0001) is deleted and re-inserted with its seeded ids:
-- menu, tables, areas, map elements, hours and profile. Orders go first (order_lines.menu_item_id is set null
-- and orders.table_id is restrict). Nothing else references these tables: there is no menu QR table (the QR
-- encodes the public URL) and Realtime only broadcasts the delete and insert events. Other is_demo tenants
-- (pgTAP fixtures) keep the lighter reset: they have no seeded data set to restore.
create or replace function private.reset_demo_tenant(p_tenant_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_tenant_id is null or not exists (select 1 from public.tenants where id = p_tenant_id and is_demo) then
    perform private.plan_raise('not_demo_tenant');
  end if;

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

  -- The sample floor (spec AC 6): last, because it needs the restored counter, plan and menu.
  perform private.seed_demo_orders(p_tenant_id);
end $$;
revoke all on function private.reset_demo_tenant(uuid) from public, anon, authenticated;
grant execute on function private.reset_demo_tenant(uuid) to service_role;
