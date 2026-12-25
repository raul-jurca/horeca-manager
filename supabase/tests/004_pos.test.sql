begin;
select plan(271);

-- ================================================================== fixtures
-- Runs as postgres (bypasses RLS). Tenant A has an owner, manager, waiter and host; tenant B a manager and a waiter.
insert into auth.users (id, instance_id, aud, role, email) values
  ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'owner-a@test.local'),
  ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'mgr-a@test.local'),
  ('00000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'waiter-a@test.local'),
  ('00000000-0000-0000-0000-0000000000a3', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'host-a@test.local'),
  ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'mgr-b@test.local'),
  ('00000000-0000-0000-0000-0000000000b2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'waiter-b@test.local');
-- Both tenants are on the Full plan: the POS functions and read policies check the plan (spec 013).
insert into public.tenants (id, slug, name, plan_code) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'tenant-a', 'Tenant A', 'full'),
  ('bbbbbbbb-0000-0000-0000-000000000001', 'tenant-b', 'Tenant B', 'full');
insert into public.tenant_members (tenant_id, user_id, role) values
  ('aaaaaaaa-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000c1', 'owner'),
  ('aaaaaaaa-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1', 'manager'),
  ('aaaaaaaa-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a2', 'waiter'),
  ('aaaaaaaa-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a3', 'host'),
  ('bbbbbbbb-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000b1', 'manager'),
  ('bbbbbbbb-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000b2', 'waiter');
insert into public.areas (id, tenant_id, name) values
  ('aaaaaaaa-0000-0000-0000-0000000000a1', 'aaaaaaaa-0000-0000-0000-000000000001', 'Hall A'),
  ('bbbbbbbb-0000-0000-0000-0000000000a1', 'bbbbbbbb-0000-0000-0000-000000000001', 'Hall B');
insert into public.dining_tables (id, tenant_id, area_id, label, seats) values
  ('aaaaaaaa-0000-0000-0000-0000000000d1', 'aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000a1', 'T1', 4),
  ('aaaaaaaa-0000-0000-0000-0000000000d2', 'aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000a1', 'T2', 6),
  ('aaaaaaaa-0000-0000-0000-0000000000d3', 'aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000a1', 'T3', 2),
  ('bbbbbbbb-0000-0000-0000-0000000000d1', 'bbbbbbbb-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-0000000000a1', 'T1', 4);
insert into public.menu_categories (id, tenant_id, name, station) values
  ('aaaaaaaa-0000-0000-0000-0000000000c1', 'aaaaaaaa-0000-0000-0000-000000000001', 'Mains A', 'kitchen'),
  ('aaaaaaaa-0000-0000-0000-0000000000c2', 'aaaaaaaa-0000-0000-0000-000000000001', 'Drinks A', 'bar'),
  ('bbbbbbbb-0000-0000-0000-0000000000c1', 'bbbbbbbb-0000-0000-0000-000000000001', 'Mains B', 'kitchen');
insert into public.menu_items (id, tenant_id, category_id, name, price_minor, available) values
  ('aaaaaaaa-0000-0000-0000-0000000000e1', 'aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000c1', 'Schnitzel', 4500, true),
  ('aaaaaaaa-0000-0000-0000-0000000000e2', 'aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000c2', 'Beer', 1000, true),
  ('aaaaaaaa-0000-0000-0000-0000000000e3', 'aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000c1', 'Sold out dish', 500, false),
  ('aaaaaaaa-0000-0000-0000-0000000000e4', 'aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000c1', 'Doomed dish', 700, true),
  ('bbbbbbbb-0000-0000-0000-0000000000e1', 'bbbbbbbb-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-0000000000c1', 'Goulash', 3900, true);

-- Direct fixtures (bypassing the functions): an order on A's T3 with a sent line and a payment,
-- and an order on B's T1.
insert into public.orders (id, tenant_id, table_id, guest_count, opened_by) values
  ('aaaaaaaa-0000-0000-0000-0000000000f1', 'aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000d3', 2, '00000000-0000-0000-0000-0000000000a2'),
  ('bbbbbbbb-0000-0000-0000-0000000000f1', 'bbbbbbbb-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-0000000000d1', 2, '00000000-0000-0000-0000-0000000000b2');
insert into public.order_lines (id, tenant_id, order_id, menu_item_id, name, unit_price_minor, currency, station, quantity, status, send_batch, client_key, sent_at) values
  ('aaaaaaaa-0000-0000-0000-0000000000f2', 'aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000f1', 'aaaaaaaa-0000-0000-0000-0000000000e1', 'Schnitzel', 4500, 'RON', 'kitchen', 2, 'sent', 1, 'aaaaaaaa-0000-0000-0000-0000000000f9', now());
insert into public.payments (id, tenant_id, order_id, amount_minor, method, client_key, created_by) values
  ('aaaaaaaa-0000-0000-0000-0000000000f3', 'aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000f1', 3000, 'cash', 'aaaaaaaa-0000-0000-0000-0000000000f8', '00000000-0000-0000-0000-0000000000a2');

-- Every write function with plausible arguments for tenant A (used to prove that roles are enforced).
select set_config('t.calls', array_to_string(array[
  $$select public.pos_open_order('aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000d1')$$,
  $$select public.pos_set_guest_count('aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000f1', 3, 1)$$,
  $$select public.pos_set_bill_requested('aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000f1', true, 1)$$,
  $$select public.pos_cancel_order('aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000f1', 1)$$,
  $$select public.pos_close_order('aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000f1', 1)$$,
  $$select public.pos_add_line('aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000f1', 'aaaaaaaa-0000-0000-0000-0000000000e1', 1, null, gen_random_uuid())$$,
  $$select public.pos_edit_line('aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000f2', 1, null)$$,
  $$select public.pos_remove_line('aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000f2')$$,
  $$select public.pos_send_order('aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000f1', 1)$$,
  $$select public.pos_set_line_status('aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000f2', 'preparing')$$,
  $$select public.pos_set_line_status('aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000f2', 'served')$$,
  $$select * from public.pos_set_ticket_status('aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000f1', 1, 'kitchen', 'preparing')$$,
  $$select * from public.pos_bump_ticket('aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000f1', 1, 'kitchen')$$,
  $$select * from public.pos_unbump_ticket('aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000f1', 1, 'kitchen')$$,
  $$select public.pos_void_line('aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000f2', 'because')$$,
  $$select public.pos_record_payment('aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000f1', 'amount', 'cash', 0, gen_random_uuid(), null, null, null, 100)$$,
  $$select public.pos_set_split('aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000f1', 2, 1)$$,
  $$select public.pos_clear_split('aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000f1', 1)$$,
  $$select public.pos_void_payment('aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000f3', 'because')$$,
  $$select public.set_menu_item_available('aaaaaaaa-0000-0000-0000-0000000000e1', false)$$
], '~~'), false);

-- Act as a signed-in user (call after `reset role`).
-- a live manage session (issue #167): one fixed JWT session id per user, opened in every tenant the user belongs to
create function pg_temp.sid(p_user uuid) returns uuid language sql immutable as $$ select md5(p_user::text)::uuid $$;
create function pg_temp.open_manage_session(p_user uuid) returns uuid language sql security definer as $$
  insert into auth.sessions (id, user_id) values (pg_temp.sid(p_user), p_user) on conflict (id) do nothing;
  insert into private.manage_sessions (user_id, tenant_id, session_id)
  select m.user_id, m.tenant_id, pg_temp.sid(p_user) from public.tenant_members m where m.user_id = p_user
  on conflict (user_id, tenant_id, session_id) do update set issued_at = now(), last_seen_at = now(), revoked_at = null;
  select pg_temp.sid(p_user);
$$;
create function pg_temp.act(p_uid uuid) returns void language plpgsql as $$
begin
  perform pg_temp.open_manage_session(p_uid);
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated', 'session_id', pg_temp.sid(p_uid))::text, true);
  perform set_config('role', 'authenticated', true);
end $$;

-- ============================================================ structure
select is((select count(*)::int from pg_class where oid in ('public.orders'::regclass, 'public.order_lines'::regclass, 'public.payments'::regclass) and relrowsecurity), 3, 'RLS is enabled on orders, order_lines and payments');
select is((select station from public.menu_categories where id = 'aaaaaaaa-0000-0000-0000-0000000000c1'), 'kitchen', 'a category station is kitchen by default (fixture set explicitly)');
select is((select data_type || ':' || column_default from information_schema.columns where table_name = 'menu_categories' and column_name = 'station'), 'text:''kitchen''::text', 'station column defaults to kitchen');
select throws_ok($$update public.menu_categories set station = 'patio'$$, '23514', null, 'an unknown station is rejected');
select throws_ok($$insert into public.orders (tenant_id, table_id, guest_count, opened_by) values ('aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000d3', 2, '00000000-0000-0000-0000-0000000000a2')$$, '23505', null, 'a second open order on the same table is rejected');
select lives_ok($$insert into public.orders (tenant_id, table_id, status, guest_count, opened_by, closed_at) values ('aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000d3', 'closed', 2, '00000000-0000-0000-0000-0000000000a2', now())$$, 'a closed order does not block the table');
select throws_ok($$insert into public.orders (tenant_id, table_id, status, guest_count, opened_by) values ('aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000d2', 'cancelled', 2, '00000000-0000-0000-0000-0000000000a2')$$, '23514', null, 'a cancelled order needs closed_at');
select throws_ok($$insert into public.orders (tenant_id, table_id, guest_count, opened_by) values ('aaaaaaaa-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-0000000000d1', 2, '00000000-0000-0000-0000-0000000000a2')$$, '23503', null, 'an order cannot point at another tenant''s table');
select throws_ok($$insert into public.order_lines (tenant_id, order_id, name, unit_price_minor, currency, station, quantity, client_key) values ('aaaaaaaa-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-0000000000f1', 'x', 1, 'RON', 'bar', 1, gen_random_uuid())$$, '23503', null, 'a line cannot point at another tenant''s order');
select throws_ok($$insert into public.order_lines (tenant_id, order_id, menu_item_id, name, unit_price_minor, currency, station, quantity, client_key) values ('aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000f1', 'bbbbbbbb-0000-0000-0000-0000000000e1', 'x', 1, 'RON', 'bar', 1, gen_random_uuid())$$, '23503', null, 'a line cannot point at another tenant''s menu item');
select throws_ok($$insert into public.payments (tenant_id, order_id, amount_minor, method, client_key, created_by) values ('aaaaaaaa-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-0000000000f1', 100, 'cash', gen_random_uuid(), '00000000-0000-0000-0000-0000000000a2')$$, '23503', null, 'a payment cannot point at another tenant''s order');
select throws_ok($$insert into public.payments (tenant_id, order_id, amount_minor, method, client_key, created_by) values ('aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000f1', 0, 'cash', gen_random_uuid(), '00000000-0000-0000-0000-0000000000a2')$$, '23514', null, 'payments.amount_minor must be > 0');
select throws_ok($$insert into public.payments (tenant_id, order_id, amount_minor, method, client_key, created_by) values ('aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000f1', 100, 'bitcoin', gen_random_uuid(), '00000000-0000-0000-0000-0000000000a2')$$, '23514', null, 'an unknown payment method is rejected');
select throws_ok($$insert into public.payments (tenant_id, order_id, amount_minor, method, client_key, created_by) values ('aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000f1', 100, 'cash', 'aaaaaaaa-0000-0000-0000-0000000000f8', '00000000-0000-0000-0000-0000000000a2')$$, '23505', null, 'payments (tenant_id, client_key) is unique');
select throws_ok($$insert into public.order_lines (tenant_id, order_id, name, unit_price_minor, currency, station, quantity, client_key) values ('aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000f1', 'x', 1, 'RON', 'bar', 1, 'aaaaaaaa-0000-0000-0000-0000000000f9')$$, '23505', null, 'order_lines (tenant_id, client_key) is unique');
select throws_ok($$insert into public.order_lines (tenant_id, order_id, name, unit_price_minor, currency, station, quantity, client_key) values ('aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000f1', 'x', 1, 'RON', 'bar', 100, gen_random_uuid())$$, '23514', null, 'line quantity above 99 is rejected');
select throws_ok($$insert into public.order_lines (tenant_id, order_id, name, unit_price_minor, currency, station, quantity, note, client_key) values ('aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000f1', 'x', 1, 'RON', 'bar', 1, repeat('n', 141), gen_random_uuid())$$, '23514', null, 'a note over 140 characters is rejected');
select throws_ok($$insert into public.order_lines (tenant_id, order_id, name, unit_price_minor, currency, station, quantity, status, client_key) values ('aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000f1', 'x', 1, 'RON', 'bar', 1, 'sent', gen_random_uuid())$$, '23514', null, 'a sent line needs send_batch and sent_at');
select throws_ok($$insert into public.order_lines (tenant_id, order_id, name, unit_price_minor, currency, station, quantity, status, client_key) values ('aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000f1', 'x', 1, 'RON', 'bar', 1, 'voided', gen_random_uuid())$$, '23514', null, 'a voided line needs its void fields');
select throws_ok($$delete from public.dining_tables where id = 'aaaaaaaa-0000-0000-0000-0000000000d3'$$, '23503', null, 'a table with orders cannot be deleted (restrict)');
select throws_ok($$delete from public.orders where id = 'aaaaaaaa-0000-0000-0000-0000000000f1'$$, '23503', null, 'an order with lines cannot be deleted (restrict)');
select throws_ok($$delete from public.tenants where id = 'aaaaaaaa-0000-0000-0000-000000000001'$$, '23503', null, 'a tenant with orders cannot be deleted (no cascade)');
insert into public.order_lines (id, tenant_id, order_id, menu_item_id, name, unit_price_minor, currency, station, quantity, client_key) values
  ('aaaaaaaa-0000-0000-0000-0000000000f4', 'aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000f1', 'aaaaaaaa-0000-0000-0000-0000000000e4', 'Doomed dish', 700, 'RON', 'kitchen', 1, gen_random_uuid());
delete from public.menu_items where id = 'aaaaaaaa-0000-0000-0000-0000000000e4';
select results_eq($$select menu_item_id is null, tenant_id from public.order_lines where id = 'aaaaaaaa-0000-0000-0000-0000000000f4'$$,
  $$values (true, 'aaaaaaaa-0000-0000-0000-000000000001'::uuid)$$, 'deleting a menu item nulls only menu_item_id on its lines');
select is((select count(*)::int from pg_indexes where indexdef ilike '%unique%' and indexname = 'orders_one_open_per_table_idx' and indexdef ilike '%(tenant_id, table_id)%where%open%'), 1, 'unique partial index on open orders per table exists');
select is((select count(*)::int from pg_indexes where indexname = 'order_lines_station_idx' and indexdef ilike '%(tenant_id, station, status, sent_at)%'), 1, 'station index (tenant_id, station, status, sent_at) exists');

-- ============================================================= privileges
select is((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace and (p.proname like 'pos\_%' or p.proname = 'set_menu_item_available') and has_function_privilege('anon', p.oid, 'execute')), 0, 'anon can execute no POS function');
select is((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace and (p.proname like 'pos\_%' or p.proname = 'set_menu_item_available') and has_function_privilege('public', p.oid, 'execute')), 0, 'public can execute no POS function');
select is((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace and (p.proname like 'pos\_%' or p.proname = 'set_menu_item_available') and has_function_privilege('authenticated', p.oid, 'execute')), 19, 'authenticated can execute the 19 POS functions');
select is((select count(*)::int from pg_proc p where p.pronamespace = 'private'::regnamespace and p.proname like 'pos\_%' and has_function_privilege('authenticated', p.oid, 'execute')), 0, 'private POS helpers and trigger are not executable by clients');
select is((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace and (p.proname like 'pos\_%' or p.proname = 'set_menu_item_available') and not p.prosecdef), 0, 'every POS function is security definer');
select is((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace and (p.proname like 'pos\_%' or p.proname = 'set_menu_item_available') and not (p.proconfig @> array['search_path=""'])), 0, 'every POS function pins search_path to empty');

-- ======================================================== anonymous
set local role anon;
select throws_ok($$select * from public.orders$$, '42501', null, 'anon cannot read orders');
select throws_ok($$select * from public.order_lines$$, '42501', null, 'anon cannot read order_lines');
select throws_ok($$select * from public.payments$$, '42501', null, 'anon cannot read payments');
select throws_ok($$insert into public.orders (tenant_id, table_id, guest_count, opened_by) values ('aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000d1', 2, '00000000-0000-0000-0000-0000000000a2')$$, '42501', null, 'anon cannot insert orders');
select throws_ok($$select public.pos_open_order('aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000d1')$$, '42501', null, 'anon cannot call pos_open_order');
select throws_ok($$select public.set_menu_item_available('aaaaaaaa-0000-0000-0000-0000000000e1', false)$$, '42501', null, 'anon cannot call set_menu_item_available');
select is((select station from public.menu_categories where id = 'aaaaaaaa-0000-0000-0000-0000000000c2'), 'bar', 'anon can read menu_categories.station');
reset role;

-- ======================================= host: read only, every function refused
reset role; select pg_temp.act('00000000-0000-0000-0000-0000000000a3');
select is((select count(*)::int from public.orders where tenant_id = 'aaaaaaaa-0000-0000-0000-000000000001'), 2, 'host reads the tenant''s orders');
select is((select count(*)::int from public.order_lines where tenant_id = 'aaaaaaaa-0000-0000-0000-000000000001'), 2, 'host reads the tenant''s order lines');
select is((select count(*)::int from public.payments where tenant_id = 'aaaaaaaa-0000-0000-0000-000000000001'), 1, 'host reads the tenant''s payments');
select throws_ok(c, '42501', 'forbidden', 'host cannot call ' || substring(c from 'public\.(\w+)'))
  from unnest(string_to_array(current_setting('t.calls'), '~~')) as c
  where c not like '%set_menu_item_available%';
-- spec 006 Q-X: the sold-out switch is also the host's (migration 20270106000100)
select is((public.set_menu_item_available('aaaaaaaa-0000-0000-0000-0000000000e1', true)).available, true, 'host can call set_menu_item_available (spec 006 Q-X)');
reset role;

-- ================================ tenant B: no reads, no writes, no function calls
reset role; select pg_temp.act('00000000-0000-0000-0000-0000000000b1');
select is((select count(*)::int from public.orders where tenant_id = 'aaaaaaaa-0000-0000-0000-000000000001'), 0, 'B manager cannot read A orders');
select is((select count(*)::int from public.order_lines where tenant_id = 'aaaaaaaa-0000-0000-0000-000000000001'), 0, 'B manager cannot read A order lines');
select is((select count(*)::int from public.payments where tenant_id = 'aaaaaaaa-0000-0000-0000-000000000001'), 0, 'B manager cannot read A payments');
select is((select count(*)::int from public.orders), 1, 'B manager sees only B orders');
select throws_ok($$insert into public.orders (tenant_id, table_id, guest_count, opened_by) values ('aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000d1', 2, '00000000-0000-0000-0000-0000000000b1')$$, '42501', null, 'B manager cannot insert an order for A');
select throws_ok($$update public.orders set guest_count = 9$$, '42501', null, 'B manager has no direct update on orders');
select throws_ok(c, '42501', 'forbidden', 'B manager cannot call ' || substring(c from 'public\.(\w+)') || ' on tenant A')
  from unnest(string_to_array(current_setting('t.calls'), '~~')) as c;
-- B passes its own tenant id with A's row ids: the row is simply not found
select throws_ok($$select public.pos_send_order('bbbbbbbb-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000f1', 1)$$, 'POS10', 'not_found', 'B cannot send A''s order through its own tenant id');
select throws_ok($$select public.pos_void_line('bbbbbbbb-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000f2', 'x')$$, 'POS10', 'not_found', 'B cannot void A''s line through its own tenant id');
select throws_ok($$select public.pos_void_payment('bbbbbbbb-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000f3', 'x')$$, 'POS10', 'not_found', 'B cannot void A''s payment through its own tenant id');
select throws_ok($$select public.pos_record_payment('bbbbbbbb-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000f1', 'amount', 'cash', 0, gen_random_uuid(), null, null, null, 100)$$, 'POS10', 'not_found', 'B cannot pay A''s order through its own tenant id');
select throws_ok($$select public.pos_open_order('bbbbbbbb-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000d1')$$, 'POS10', 'not_found', 'B cannot open an order on A''s table');
select throws_ok($$select public.pos_add_line('bbbbbbbb-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-0000000000f1', 'aaaaaaaa-0000-0000-0000-0000000000e1', 1, null, gen_random_uuid())$$, 'POS10', 'not_found', 'B cannot add A''s menu item to its own order');
select throws_ok($$select public.set_menu_item_available('aaaaaaaa-0000-0000-0000-0000000000e1', false)$$, '42501', 'forbidden', 'B manager cannot flip A''s item');
reset role;

-- ====================================================== waiter A: the main flow
reset role; select pg_temp.act('00000000-0000-0000-0000-0000000000a2');

-- open (idempotent)
select set_config('t.o1', (public.pos_open_order('aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000d1')).id::text, false);
select is((select guest_count from public.orders where id = current_setting('t.o1')::uuid), 4, 'a new order defaults its guest count to the table seats');
select is((select count(*)::int from public.orders where table_id = 'aaaaaaaa-0000-0000-0000-0000000000d1' and status = 'open'), 1, 'one open order on the table');
select is((public.pos_open_order('aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000d1', 9)).id, current_setting('t.o1')::uuid, 'opening again returns the existing open order');
select is((select count(*)::int from public.orders where table_id = 'aaaaaaaa-0000-0000-0000-0000000000d1'), 1, 'still a single order for the table');
select is((select opened_by from public.orders where id = current_setting('t.o1')::uuid), '00000000-0000-0000-0000-0000000000a2'::uuid, 'opened_by is the caller');
select throws_ok($$select public.pos_open_order('aaaaaaaa-0000-0000-0000-000000000001', gen_random_uuid())$$, 'POS10', 'not_found', 'an unknown table is not found');
select throws_ok($$select public.pos_open_order('bbbbbbbb-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-0000000000d1')$$, '42501', 'forbidden', 'a waiter of A cannot open an order on B''s table');
select throws_ok($$select public.pos_open_order('aaaaaaaa-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-0000000000d1')$$, 'POS10', 'not_found', 'B''s table id with A''s tenant id is not found');

-- add draft lines
select set_config('t.k1', gen_random_uuid()::text, false);
select set_config('t.l1', (public.pos_add_line('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.o1')::uuid, 'aaaaaaaa-0000-0000-0000-0000000000e1', 2, 'no salt', current_setting('t.k1')::uuid)).id::text, false);
select results_eq($$select name, unit_price_minor, currency, station, quantity, note, status, send_batch from public.order_lines where id = current_setting('t.l1')::uuid$$,
  $$values ('Schnitzel', 4500, 'RON', 'kitchen', 2, 'no salt', 'draft', null::int)$$, 'the line snapshots name, price, currency and station from the menu');
select is((public.pos_add_line('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.o1')::uuid, 'aaaaaaaa-0000-0000-0000-0000000000e1', 2, 'no salt', current_setting('t.k1')::uuid)).id, current_setting('t.l1')::uuid, 'the same client_key and payload returns the original line');
select is((select count(*)::int from public.order_lines where order_id = current_setting('t.o1')::uuid), 1, 'the replay created no second line');
select throws_ok($$select public.pos_add_line('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.o1')::uuid, 'aaaaaaaa-0000-0000-0000-0000000000e1', 3, 'no salt', current_setting('t.k1')::uuid)$$, 'POS07', 'idempotency_conflict', 'the same client_key with another quantity is rejected');
select throws_ok($$select public.pos_add_line('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.o1')::uuid, 'aaaaaaaa-0000-0000-0000-0000000000e1', 2, 'salt', current_setting('t.k1')::uuid)$$, 'POS07', 'idempotency_conflict', 'the same client_key with another note is rejected');
select throws_ok($$select public.pos_add_line('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.o1')::uuid, 'aaaaaaaa-0000-0000-0000-0000000000e2', 2, 'no salt', current_setting('t.k1')::uuid)$$, 'POS07', 'idempotency_conflict', 'the same client_key with another item is rejected');
select set_config('t.l2', (public.pos_add_line('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.o1')::uuid, 'aaaaaaaa-0000-0000-0000-0000000000e2', 1, '   ', gen_random_uuid())).id::text, false);
select results_eq($$select station, note from public.order_lines where id = current_setting('t.l2')::uuid$$, $$values ('bar', null::text)$$, 'a drink goes to the bar station and a blank note becomes null');
select throws_ok($$select public.pos_add_line('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.o1')::uuid, 'aaaaaaaa-0000-0000-0000-0000000000e3', 1, null, gen_random_uuid())$$, 'POS08', 'unavailable_item', 'an unavailable item is rejected');
select throws_ok($$select public.pos_add_line('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.o1')::uuid, 'bbbbbbbb-0000-0000-0000-0000000000e1', 1, null, gen_random_uuid())$$, 'POS10', 'not_found', 'another tenant''s item is rejected');
select throws_ok($$select public.pos_add_line('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.o1')::uuid, 'aaaaaaaa-0000-0000-0000-0000000000e1', 0, null, gen_random_uuid())$$, '22023', 'invalid_input', 'quantity 0 is rejected');
select throws_ok($$select public.pos_add_line('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.o1')::uuid, 'aaaaaaaa-0000-0000-0000-0000000000e1', 100, null, gen_random_uuid())$$, '22023', 'invalid_input', 'quantity 100 is rejected');
select throws_ok($$select public.pos_add_line('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.o1')::uuid, 'aaaaaaaa-0000-0000-0000-0000000000e1', 1, repeat('n', 141), gen_random_uuid())$$, '22023', 'invalid_input', 'a 141-character note is rejected');
select is((select version from public.orders where id = current_setting('t.o1')::uuid), 3, 'two added lines bumped the version from 1 to 3');

-- edit and remove drafts
select is((public.pos_edit_line('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.l1')::uuid, 3, 'extra crispy')).quantity, 3, 'a draft line can be edited');
select is((select note from public.order_lines where id = current_setting('t.l1')::uuid), 'extra crispy', 'the note changed');
select throws_ok($$select public.pos_edit_line('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.l1')::uuid, 100, null)$$, '22023', 'invalid_input', 'editing to quantity 100 is rejected');
select is((public.pos_remove_line('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.l2')::uuid)).id, current_setting('t.l2')::uuid, 'a draft line can be removed');
select is((select count(*)::int from public.order_lines where id = current_setting('t.l2')::uuid), 0, 'the removed line is gone');
select is((select version from public.orders where id = current_setting('t.o1')::uuid), 5, 'edit and remove bumped the version');

-- guest count and bill requested (versioned)
select throws_ok($$select public.pos_set_guest_count('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.o1')::uuid, 3, 1)$$, 'POS01', 'stale_version', 'guest count with a stale version is rejected');
select is((public.pos_set_guest_count('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.o1')::uuid, 3, 5)).version, 6, 'guest count with the current version bumps it');
select throws_ok($$select public.pos_set_guest_count('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.o1')::uuid, 0, 6)$$, '22023', 'invalid_input', 'guest count 0 is rejected');
select throws_ok($$select public.pos_set_bill_requested('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.o1')::uuid, true, 5)$$, 'POS01', 'stale_version', 'bill requested with a stale version is rejected');
select isnt((public.pos_set_bill_requested('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.o1')::uuid, true, 6)).bill_requested_at, null, 'bill requested sets the timestamp');
select is((public.pos_set_bill_requested('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.o1')::uuid, false, 7)).bill_requested_at, null, 'the undo clears it');

-- send
select throws_ok($$select public.pos_send_order('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.o1')::uuid, 7)$$, 'POS01', 'stale_version', 'send with a stale version is rejected');
select is((public.pos_send_order('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.o1')::uuid, 8)).version, 9, 'send bumps the version');
select results_eq($$select status, send_batch, sent_at is not null from public.order_lines where id = current_setting('t.l1')::uuid$$, $$values ('sent', 1, true)$$, 'send moves the draft to sent with batch 1');
select throws_ok($$select public.pos_send_order('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.o1')::uuid, 9)$$, 'POS02', 'invalid_transition', 'sending with no drafts is rejected');
select throws_ok($$select public.pos_edit_line('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.l1')::uuid, 1, null)$$, 'POS02', 'invalid_transition', 'a sent line cannot be edited');
select throws_ok($$select public.pos_remove_line('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.l1')::uuid)$$, 'POS02', 'invalid_transition', 'a sent line cannot be removed');
select throws_ok($$select public.pos_cancel_order('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.o1')::uuid, 9)$$, 'POS06', 'cannot_cancel', 'an order with sent lines cannot be cancelled');

-- a second batch: a drink and a dish
select set_config('t.l3', (public.pos_add_line('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.o1')::uuid, 'aaaaaaaa-0000-0000-0000-0000000000e2', 2, null, gen_random_uuid())).id::text, false);
select set_config('t.l4', (public.pos_add_line('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.o1')::uuid, 'aaaaaaaa-0000-0000-0000-0000000000e1', 1, null, gen_random_uuid())).id::text, false);
select is((public.pos_send_order('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.o1')::uuid, 11)).version, 12, 'second send bumps the version');
select is((select send_batch from public.order_lines where id = current_setting('t.l3')::uuid), 2, 'the second send uses batch 2');
-- a third batch for the payment rules
select set_config('t.l5', (public.pos_add_line('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.o1')::uuid, 'aaaaaaaa-0000-0000-0000-0000000000e1', 1, null, gen_random_uuid())).id::text, false);
select is((public.pos_send_order('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.o1')::uuid, 13)).version, 14, 'third send (batch 3)');

-- station transitions (no version bump)
select is((public.pos_set_line_status('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.l1')::uuid, 'ready')).status, 'ready', 'sent -> ready is allowed');
select isnt((select ready_at from public.order_lines where id = current_setting('t.l1')::uuid), null, 'ready sets ready_at');
select is((select version from public.orders where id = current_setting('t.o1')::uuid), 14, 'a station transition does not bump the order version');
select throws_ok($$select public.pos_set_line_status('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.l1')::uuid, 'preparing')$$, 'POS02', 'invalid_transition', 'ready -> preparing is rejected');
select throws_ok($$select public.pos_set_line_status('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.l4')::uuid, 'sent')$$, 'POS02', 'invalid_transition', 'a transition to sent is rejected');
select throws_ok($$select public.pos_set_line_status('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.l4')::uuid, 'voided')$$, 'POS02', 'invalid_transition', 'a transition to voided through the status function is rejected');
select is((public.pos_set_line_status('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.l1')::uuid, 'served')).status, 'served', 'ready -> served is allowed');
select throws_ok($$select public.pos_set_line_status('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.l1')::uuid, 'served')$$, 'POS02', 'invalid_transition', 'served -> served is rejected');
select is((public.pos_set_line_status('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.l3')::uuid, 'preparing')).status, 'preparing', 'sent -> preparing is allowed');
select throws_ok($$select public.pos_set_line_status('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.l3')::uuid, 'preparing')$$, 'POS02', 'invalid_transition', 'preparing -> preparing is rejected');
select is((public.pos_set_line_status('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.l5')::uuid, 'served')).status, 'served', 'sent -> served is allowed');
select throws_ok($$select public.pos_set_line_status('aaaaaaaa-0000-0000-0000-000000000001', gen_random_uuid(), 'ready')$$, 'POS10', 'not_found', 'an unknown line is not found');
-- l5 was served by mistake for this flow; keep it (it is part of the total)

-- tickets: batch 2 kitchen holds l4, batch 2 bar holds l3
select is((select count(*)::int from public.pos_set_ticket_status('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.o1')::uuid, 2, 'kitchen', 'preparing') where status = 'preparing'), 1, 'a ticket moves to preparing');
select throws_ok($$select * from public.pos_set_ticket_status('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.o1')::uuid, 2, 'kitchen', 'preparing')$$, 'POS02', 'invalid_transition', 'moving a ticket that has nothing to move is rejected');
select throws_ok($$select * from public.pos_set_ticket_status('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.o1')::uuid, 9, 'kitchen', 'preparing')$$, 'POS10', 'not_found', 'an unknown ticket is not found');
select throws_ok($$select * from public.pos_bump_ticket('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.o1')::uuid, 2, 'kitchen')$$, 'POS02', 'invalid_transition', 'bump is refused while a line is not ready');
select is((select count(*)::int from public.pos_set_ticket_status('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.o1')::uuid, 2, 'kitchen', 'ready') where status = 'ready'), 1, 'a ticket moves to ready');
select is((select count(*)::int from public.pos_bump_ticket('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.o1')::uuid, 2, 'kitchen') where bumped_at is not null), 1, 'bump stores bumped_at on the ticket''s lines');
select is((select count(*)::int from public.pos_bump_ticket('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.o1')::uuid, 2, 'kitchen') where bumped_at is not null), 1, 'bump is idempotent');
select is((select status from public.order_lines where id = current_setting('t.l4')::uuid), 'ready', 'bump does not mark the line served');
select is((select count(*)::int from public.pos_unbump_ticket('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.o1')::uuid, 2, 'kitchen') where bumped_at is null), 1, 'un-bump clears bumped_at');
select is((select version from public.orders where id = current_setting('t.o1')::uuid), 14, 'tickets do not bump the order version');

-- waiter cannot void
select throws_ok($$select public.pos_void_line('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.l3')::uuid, 'spilled')$$, '42501', 'forbidden', 'a waiter cannot void a line');
select throws_ok($$select public.pos_void_payment('aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000f3', 'wrong')$$, '42501', 'forbidden', 'a waiter cannot void a payment');
reset role;

-- manager A voids the drink; waiter keeps going
reset role; select pg_temp.act('00000000-0000-0000-0000-0000000000a1');
select throws_ok($$select public.pos_void_line('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.l3')::uuid, '  ')$$, '22023', 'invalid_input', 'a void needs a reason');
select throws_ok($$select public.pos_void_line('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.l3')::uuid, repeat('r', 201))$$, '22023', 'invalid_input', 'a void reason over 200 characters is rejected');
select results_eq($$select status, void_reason, voided_by, voided_at is not null from public.pos_void_line('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.l3')::uuid, 'spilled')$$,
  $$values ('voided', 'spilled', '00000000-0000-0000-0000-0000000000a1'::uuid, true)$$, 'a manager voids a preparing line with a reason');
select is((select version from public.orders where id = current_setting('t.o1')::uuid), 15, 'a void bumps the order version');
select throws_ok($$select public.pos_void_line('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.l3')::uuid, 'again')$$, 'POS02', 'invalid_transition', 'a voided line cannot be voided again');
select throws_ok($$select public.pos_void_line('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.l1')::uuid, 'late')$$, 'POS02', 'invalid_transition', 'a served line cannot be voided');
select throws_ok($$select public.pos_void_line('aaaaaaaa-0000-0000-0000-000000000001', gen_random_uuid(), 'x')$$, 'POS10', 'not_found', 'voiding an unknown line is not found');
reset role;

-- totals so far: l1 served 3 x 4500, l4 ready 1 x 4500, l5 served 1 x 4500 = 22500; the drink is voided.
reset role; select pg_temp.act('00000000-0000-0000-0000-0000000000a2');
select throws_ok($$select public.pos_close_order('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.o1')::uuid, 15)$$, 'POS05', 'cannot_close', 'close with a balance and an unserved line is rejected');
do $$ declare d text; begin
  perform public.pos_close_order('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.o1')::uuid, 15);
exception when others then
  get stacked diagnostics d = pg_exception_detail;
  perform set_config('t.detail', d, false);
end $$;
select is(current_setting('t.detail'), 'unserved_lines,balance', 'cannot_close lists its reasons in the detail');
select throws_ok($$select public.pos_record_payment('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.o1')::uuid, 'amount', 'cash', 0, gen_random_uuid(), null, null, null, 22501)$$, 'POS04', 'overpayment', 'an overpayment is rejected');
do $$ declare d text; begin
  perform public.pos_record_payment('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.o1')::uuid, 'amount', 'cash', 0, gen_random_uuid(), null, null, null, 22501);
exception when others then
  get stacked diagnostics d = pg_exception_detail;
  perform set_config('t.detail', d, false);
end $$;
select is(current_setting('t.detail'), 'remaining_minor=22500', 'overpayment reports the remaining balance in the detail');
select throws_ok($$select public.pos_record_payment('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.o1')::uuid, 'amount', 'cash', 0, gen_random_uuid(), null, null, null, 0)$$, '22023', 'invalid_input', 'a zero payment is rejected');
select throws_ok($$select public.pos_record_payment('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.o1')::uuid, 'amount', 'barter', 0, gen_random_uuid(), null, null, null, 100)$$, '22023', 'invalid_input', 'an unknown method is rejected');
select set_config('t.pk1', gen_random_uuid()::text, false);
-- the guest at the corner pays for what they had: 3 x l1 and the one l5 (4 x 4500 = 18000)
select set_config('t.lines1', jsonb_build_array(jsonb_build_object('order_line_id', current_setting('t.l1'), 'quantity', 3), jsonb_build_object('order_line_id', current_setting('t.l5'), 'quantity', 1))::text, false);
select set_config('t.p1', (public.pos_record_payment('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.o1')::uuid, 'items', 'cash', 0, current_setting('t.pk1')::uuid, current_setting('t.lines1')::jsonb)).id::text, false);
select is((select amount_minor from public.payments where id = current_setting('t.p1')::uuid), 18000, 'an item payment stores the amount the server computed');
select is((select version from public.orders where id = current_setting('t.o1')::uuid), 16, 'a payment bumps the order version');
select is((public.pos_record_payment('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.o1')::uuid, 'items', 'cash', 0, current_setting('t.pk1')::uuid, current_setting('t.lines1')::jsonb)).id, current_setting('t.p1')::uuid, 'a repeated payment key returns the original payment');
select is((select count(*)::int from public.payments where order_id = current_setting('t.o1')::uuid), 1, 'the replay recorded nothing new');
select throws_ok($$select public.pos_record_payment('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.o1')::uuid, 'amount', 'cash', 0, current_setting('t.pk1')::uuid, null, null, null, 4500)$$, 'POS07', 'idempotency_conflict', 'the same payment key with another kind is rejected');
select throws_ok($$select public.pos_record_payment('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.o1')::uuid, 'items', 'card', 0, current_setting('t.pk1')::uuid, current_setting('t.lines1')::jsonb)$$, 'POS07', 'idempotency_conflict', 'the same payment key with another method is rejected');
select throws_ok($$select public.pos_record_payment('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.o1')::uuid, 'items', 'cash', 100, current_setting('t.pk1')::uuid, current_setting('t.lines1')::jsonb)$$, 'POS07', 'idempotency_conflict', 'the same payment key with another tip is rejected');
select throws_ok($$select public.pos_record_payment('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.o1')::uuid, 'items', 'cash', 0, current_setting('t.pk1')::uuid, jsonb_build_array(jsonb_build_object('order_line_id', current_setting('t.l1'), 'quantity', 3)))$$, 'POS07', 'idempotency_conflict', 'the same payment key with another line set is rejected');
select throws_ok($$select public.pos_record_payment('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.o1')::uuid, 'amount', 'cash', 0, gen_random_uuid(), null, null, null, 4501)$$, 'POS04', 'overpayment', 'paying more than what is left (4500) is rejected');
select throws_ok($$select public.pos_record_payment('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.o1')::uuid, 'amount', 'cash', 0, gen_random_uuid(), null, null, null, 2000)$$, 'POS15', 'invalid_amount', 'a partial amount payment is rejected: pay the rest must be the whole balance');
select lives_ok($$select public.pos_record_payment('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.o1')::uuid, 'amount', 'card', 0, gen_random_uuid(), null, null, null, 4500)$$, 'paying exactly the remaining balance works');
select throws_ok($$select public.pos_cancel_order('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.o1')::uuid, 17)$$, 'POS06', 'cannot_cancel', 'an order with payments cannot be cancelled');
reset role;

-- manager: a line with paid units cannot be voided; an unpaid line only while the total stays above the amount paid
reset role; select pg_temp.act('00000000-0000-0000-0000-0000000000a1');
select throws_ok($$select public.pos_void_line('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.l4')::uuid, 'wrong dish')$$, 'POS03', 'void_payment_first', 'a line cannot be voided if the total would drop below the amount paid');
select is((select status from public.order_lines where id = current_setting('t.l4')::uuid), 'ready', 'the refused void left the line ready');
select is((public.pos_void_payment('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.p1')::uuid, 'typo')).voided_by, '00000000-0000-0000-0000-0000000000a1'::uuid, 'a manager voids a payment');
select throws_ok($$select public.pos_void_payment('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.p1')::uuid, 'again')$$, 'POS02', 'invalid_transition', 'a payment cannot be voided twice');
select throws_ok($$select public.pos_void_payment('aaaaaaaa-0000-0000-0000-000000000001', gen_random_uuid(), 'x')$$, 'POS10', 'not_found', 'an unknown payment is not found');
select is((select sum(amount_minor)::int from public.payments where order_id = current_setting('t.o1')::uuid and voided_at is null), 4500, 'a voided payment no longer counts as paid');
select is((public.pos_void_line('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.l4')::uuid, 'wrong dish')).status, 'voided', 'the line can be voided once the total stays above the amount paid');
reset role;

-- waiter: pay the rest, then close
reset role; select pg_temp.act('00000000-0000-0000-0000-0000000000a2');
select lives_ok($$select public.pos_record_payment('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.o1')::uuid, 'amount', 'other', 0, gen_random_uuid(), null, null, null, 13500)$$, 'the rest of the bill is paid (total 18000, paid 18000)');
select set_config('t.l6', (public.pos_add_line('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.o1')::uuid, 'aaaaaaaa-0000-0000-0000-0000000000e2', 1, null, gen_random_uuid())).id::text, false);
select throws_ok($$select public.pos_close_order('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.o1')::uuid, 21)$$, 'POS05', 'cannot_close', 'close with a draft line is rejected');
select is((public.pos_remove_line('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.l6')::uuid)).status, 'draft', 'the draft is removed');
select throws_ok($$select public.pos_close_order('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.o1')::uuid, 20)$$, 'POS01', 'stale_version', 'close with a stale version is rejected');
select results_eq($$select status, closed_at is not null from public.pos_close_order('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.o1')::uuid, 22)$$, $$values ('closed', true)$$, 'close succeeds once drafts, unserved lines and the balance are settled');
select is((public.pos_close_order('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.o1')::uuid, 1)).status, 'closed', 'closing a closed order is idempotent, whatever the version');
select throws_ok($$select public.pos_cancel_order('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.o1')::uuid, 23)$$, 'POS09', 'order_not_open', 'a closed order cannot be cancelled');
select throws_ok($$select public.pos_add_line('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.o1')::uuid, 'aaaaaaaa-0000-0000-0000-0000000000e1', 1, null, gen_random_uuid())$$, 'POS09', 'order_not_open', 'a closed order takes no new lines');
select throws_ok($$select public.pos_set_guest_count('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.o1')::uuid, 2, 23)$$, 'POS09', 'order_not_open', 'a closed order takes no guest count change');
select throws_ok($$select public.pos_record_payment('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.o1')::uuid, 'amount', 'cash', 0, gen_random_uuid(), null, null, null, 100)$$, 'POS09', 'order_not_open', 'a closed order takes no payment');
select throws_ok($$select public.pos_set_line_status('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.l4')::uuid, 'served')$$, 'POS09', 'order_not_open', 'a closed order takes no line transition');
select is((public.pos_add_line('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.o1')::uuid, 'aaaaaaaa-0000-0000-0000-0000000000e1', 3, 'extra crispy', current_setting('t.k1')::uuid)).id, current_setting('t.l1')::uuid, 'a replayed line key still returns the original after close');
select is((public.pos_record_payment('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.o1')::uuid, 'items', 'cash', 0, current_setting('t.pk1')::uuid, current_setting('t.lines1')::jsonb)).id, current_setting('t.p1')::uuid, 'a replayed payment key still returns the original after close');
select isnt((public.pos_open_order('aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000d1')).id, current_setting('t.o1')::uuid, 'the table is free again: opening creates a new order');
select throws_ok($$select * from public.pos_set_ticket_status('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.o1')::uuid, 1, 'kitchen', 'ready')$$, 'POS09', 'order_not_open', 'a closed order takes no ticket transition');
select is((select count(*)::int from public.pos_bump_ticket('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.o1')::uuid, 1, 'kitchen') where bumped_at is not null), 1, 'a ticket of a closed order can still be bumped (close never depends on Bump)');
select is((select count(*)::int from public.pos_unbump_ticket('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.o1')::uuid, 1, 'kitchen') where bumped_at is null), 1, 'and recalled');
select throws_ok($$select * from public.pos_bump_ticket('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.o1')::uuid, 7, 'kitchen')$$, 'POS10', 'not_found', 'bumping an unknown ticket of a closed order is not found');
reset role;

-- manager: a void on a closed order is refused
reset role; select pg_temp.act('00000000-0000-0000-0000-0000000000a1');
select throws_ok($$select public.pos_void_payment('aaaaaaaa-0000-0000-0000-000000000001', (select id from public.payments where order_id = current_setting('t.o1')::uuid and voided_at is null limit 1), 'late')$$, 'POS09', 'order_not_open', 'a payment of a closed order cannot be voided');
reset role;

-- ===================================================== cancel flow (waiter A, T2)
reset role; select pg_temp.act('00000000-0000-0000-0000-0000000000a2');
select set_config('t.o2', (public.pos_open_order('aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000d2', 5)).id::text, false);
select is((select guest_count from public.orders where id = current_setting('t.o2')::uuid), 5, 'an explicit guest count is used when opening');
select lives_ok($$select public.pos_add_line('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.o2')::uuid, 'aaaaaaaa-0000-0000-0000-0000000000e1', 1, null, gen_random_uuid())$$, 'a draft line on T2');
select throws_ok($$select public.pos_cancel_order('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.o2')::uuid, 1)$$, 'POS01', 'stale_version', 'cancel with a stale version is rejected');
select results_eq($$select status, closed_at is not null from public.pos_cancel_order('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.o2')::uuid, 2)$$, $$values ('cancelled', true)$$, 'an order with only drafts can be cancelled');
select is((public.pos_cancel_order('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.o2')::uuid, 1)).status, 'cancelled', 'cancelling a cancelled order is idempotent, whatever the version');
select throws_ok($$select public.pos_close_order('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.o2')::uuid, 3)$$, 'POS09', 'order_not_open', 'a cancelled order cannot be closed');
select throws_ok($$select public.pos_send_order('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.o2')::uuid, 3)$$, 'POS09', 'order_not_open', 'a cancelled order cannot be sent');
select isnt((public.pos_open_order('aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000d2')).id, current_setting('t.o2')::uuid, 'cancelling frees the table');
reset role;

-- ====================================== error detail codes (as postgres-visible text)
reset role; select pg_temp.act('00000000-0000-0000-0000-0000000000a2');
select set_config('t.o3', (public.pos_open_order('aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000d3')).id::text, false);
reset role;
select is(current_setting('t.o3')::uuid, 'aaaaaaaa-0000-0000-0000-0000000000f1'::uuid, 'T3 already had an open order (direct fixture): open returns it');

-- ======================================================= sold out switch
select set_config('t.menu_before', (select md5(row(name, description, price_minor, currency, category_id, sort_order, allergens, dietary, tenant_id, id)::text) from public.menu_items where id = 'aaaaaaaa-0000-0000-0000-0000000000e1'), false);
reset role; select pg_temp.act('00000000-0000-0000-0000-0000000000a2');
select is((public.set_menu_item_available('aaaaaaaa-0000-0000-0000-0000000000e1', false)).available, false, 'a waiter marks an item sold out through the function');
reset role;
select is((select md5(row(name, description, price_minor, currency, category_id, sort_order, allergens, dietary, tenant_id, id)::text) from public.menu_items where id = 'aaaaaaaa-0000-0000-0000-0000000000e1'), current_setting('t.menu_before'), 'nothing but `available` changed');
reset role; select pg_temp.act('00000000-0000-0000-0000-0000000000a2');
select throws_ok($$select public.pos_add_line('aaaaaaaa-0000-0000-0000-000000000001', (select id from public.orders where table_id = 'aaaaaaaa-0000-0000-0000-0000000000d2' and status = 'open'), 'aaaaaaaa-0000-0000-0000-0000000000e1', 1, null, gen_random_uuid())$$, 'POS08', 'unavailable_item', 'a sold-out item can no longer be added');
select is((public.set_menu_item_available('aaaaaaaa-0000-0000-0000-0000000000e1', true)).available, true, 'and can be switched back');
select throws_ok($$update public.menu_items set name = 'Hacked' where id = 'aaaaaaaa-0000-0000-0000-0000000000e1' returning 1$$, '42501', null, 'a waiter has no direct update on menu_items');
select throws_ok($$update public.menu_items set available = false returning 1$$, '42501', null, 'not even on `available` (spec 006 Q-X: set_menu_item_available is the only way)');
select throws_ok($$insert into public.menu_items (tenant_id, category_id, name, price_minor) values ('aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000c1', 'X', 1)$$, '42501', null, 'a waiter cannot insert menu items');
select throws_ok($$delete from public.menu_items returning 1$$, '42501', null, 'a waiter cannot delete menu items');
select throws_ok($$select public.set_menu_item_available(gen_random_uuid(), false)$$, '42501', 'forbidden', 'an unknown item is answered like a foreign one');
reset role;

reset role; select pg_temp.act('00000000-0000-0000-0000-0000000000a1');
select throws_ok($$update public.menu_categories set station = 'bar' where id = 'bbbbbbbb-0000-0000-0000-0000000000c1' returning 1$$, '42501', null, 'a manager of A cannot change B''s category station directly (spec 006 Q-X)');
select is((select station from public.manage_upsert_category('aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000c1', 'Mains A', 'bar')), 'bar', 'a manager changes a category station through manage_upsert_category');
select throws_ok($$select public.manage_upsert_category('aaaaaaaa-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-0000000000c1', 'x', 'bar')$$, 'MG010', null, 'and not B''s');
reset role;
reset role; select pg_temp.act('00000000-0000-0000-0000-0000000000a2');
select throws_ok($$update public.menu_categories set station = 'kitchen' returning 1$$, '42501', null, 'a waiter cannot change a category station');
reset role;

-- ================================================ direct writes fail with 42501
reset role; select pg_temp.act('00000000-0000-0000-0000-0000000000a2');
select throws_ok($$insert into public.orders (tenant_id, table_id, guest_count, opened_by) values ('aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000d3', 2, '00000000-0000-0000-0000-0000000000a2')$$, '42501', null, 'waiter: direct insert into orders');
select throws_ok($$update public.orders set guest_count = 1$$, '42501', null, 'waiter: direct update of orders');
select throws_ok($$delete from public.orders$$, '42501', null, 'waiter: direct delete from orders');
select throws_ok($$insert into public.order_lines (tenant_id, order_id, name, unit_price_minor, currency, station, quantity, client_key) values ('aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000f1', 'x', 1, 'RON', 'bar', 1, gen_random_uuid())$$, '42501', null, 'waiter: direct insert into order_lines');
select throws_ok($$update public.order_lines set status = 'served'$$, '42501', null, 'waiter: direct update of order_lines');
select throws_ok($$delete from public.order_lines$$, '42501', null, 'waiter: direct delete from order_lines');
select throws_ok($$insert into public.payments (tenant_id, order_id, amount_minor, method, client_key, created_by) values ('aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000f1', 1, 'cash', gen_random_uuid(), '00000000-0000-0000-0000-0000000000a2')$$, '42501', null, 'waiter: direct insert into payments');
select throws_ok($$update public.payments set amount_minor = 1$$, '42501', null, 'waiter: direct update of payments');
select throws_ok($$delete from public.payments$$, '42501', null, 'waiter: direct delete from payments');
reset role;
reset role; select pg_temp.act('00000000-0000-0000-0000-0000000000c1');
select throws_ok($$update public.orders set guest_count = 1$$, '42501', null, 'owner: direct update of orders');
select throws_ok($$delete from public.order_lines$$, '42501', null, 'owner: direct delete from order_lines');
select throws_ok($$update public.payments set amount_minor = 1$$, '42501', null, 'owner: direct update of payments');
select throws_ok($$truncate public.orders cascade$$, '42501', null, 'owner: truncate orders');
reset role;

-- members read their own tenant's rows
reset role; select pg_temp.act('00000000-0000-0000-0000-0000000000a2');
select cmp_ok((select count(*)::int from public.orders where tenant_id = 'aaaaaaaa-0000-0000-0000-000000000001'), '>=', 3, 'a waiter reads the tenant''s orders');
select cmp_ok((select count(*)::int from public.order_lines where tenant_id = 'aaaaaaaa-0000-0000-0000-000000000001'), '>=', 5, 'a waiter reads the tenant''s lines');
select cmp_ok((select count(*)::int from public.payments where tenant_id = 'aaaaaaaa-0000-0000-0000-000000000001'), '>=', 1, 'a waiter reads the payments of the tenant''s open orders');
select is((select count(*)::int from public.orders where tenant_id = 'bbbbbbbb-0000-0000-0000-000000000001'), 0, 'a waiter of A does not read B''s orders');
reset role;

-- ================================================================ realtime
-- A waiter of B generates a message on B's channel.
reset role; select pg_temp.act('00000000-0000-0000-0000-0000000000b2');
select lives_ok($$select public.pos_add_line('bbbbbbbb-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-0000000000f1', 'bbbbbbbb-0000-0000-0000-0000000000e1', 1, 'private note', gen_random_uuid())$$, 'B waiter adds a line on B''s order');
reset role;

select cmp_ok((select count(*)::int from realtime.messages where topic = 'tenant:aaaaaaaa-0000-0000-0000-000000000001:orders' and event = 'order_lines.update'), '>=', 5, 'line updates are broadcast on tenant A''s topic');
select cmp_ok((select count(*)::int from realtime.messages where topic = 'tenant:bbbbbbbb-0000-0000-0000-000000000001:orders' and event = 'order_lines.insert'), '>=', 1, 'B''s changes go to B''s topic');
select is((select count(*)::int from realtime.messages where event ~ '^(orders|order_lines|payments)\.' and topic !~ '^tenant:[0-9a-f-]{36}:orders$'), 0, 'every POS event uses a tenant:<id>:orders topic');
select is((select count(*)::int from realtime.messages where event ~ '^(orders|order_lines|payments)\.' and private is not true), 0, 'every POS event is private');
select is((select count(*)::int from realtime.messages where payload ?| array['note', 'void_reason', 'name', 'amount_minor', 'client_key', 'voided_by', 'opened_by', 'guest_count']), 0, 'payloads never carry notes, void reasons, amounts, names or people');
select is((select payload->>'status' from realtime.messages where event = 'order_lines.update' and payload->>'id' = current_setting('t.l1') order by inserted_at desc limit 1), 'served', 'a line payload carries its status');
select results_eq($$select (payload->>'send_batch')::int, payload->>'station' from realtime.messages where event = 'order_lines.update' and payload->>'id' = current_setting('t.l3') order by inserted_at desc limit 1$$, $$values (2, 'bar')$$, 'a line payload carries send_batch and station');
select is((select (payload->>'version')::int from realtime.messages where event = 'orders.update' and payload->>'id' = current_setting('t.o1') order by inserted_at desc limit 1), 23, 'an order payload carries the version');
select is((select payload->>'op' from realtime.messages where event = 'order_lines.delete' limit 1), 'delete', 'removing a draft is broadcast as a delete');

-- channel authorization (realtime.messages RLS)
set local role anon;
select set_config('realtime.topic', 'tenant:aaaaaaaa-0000-0000-0000-000000000001:orders', true);
select is((select count(*)::int from realtime.messages), 0, 'anon cannot read the channel');
reset role;

reset role; select pg_temp.act('00000000-0000-0000-0000-0000000000a2');
select set_config('realtime.topic', 'tenant:aaaaaaaa-0000-0000-0000-000000000001:orders', true);
select cmp_ok((select count(*)::int from realtime.messages where extension = 'broadcast'), '>', 0, 'a member of A can read A''s channel');
select set_config('realtime.topic', 'tenant:bbbbbbbb-0000-0000-0000-000000000001:orders', true);
select is((select count(*)::int from realtime.messages), 0, 'a member of A cannot read B''s channel');
select set_config('realtime.topic', 'tenant:not-a-uuid:orders', true);
select is((select count(*)::int from realtime.messages), 0, 'a malformed topic reads nothing and does not error on the uuid cast');
select set_config('realtime.topic', 'tenant:aaaaaaaa-0000-0000-0000-000000000001:orders:extra', true);
select is((select count(*)::int from realtime.messages), 0, 'a topic with a suffix reads nothing');
select set_config('realtime.topic', 'room:aaaaaaaa-0000-0000-0000-000000000001', true);
select is((select count(*)::int from realtime.messages), 0, 'another topic family reads nothing');
select throws_ok($$insert into realtime.messages (topic, extension, payload, event, private) values ('tenant:aaaaaaaa-0000-0000-0000-000000000001:orders', 'broadcast', '{}', 'x', true)$$, '42501', null, 'a member cannot publish to the channel (no insert policy)');
reset role;

reset role; select pg_temp.act('00000000-0000-0000-0000-0000000000a3');
select set_config('realtime.topic', 'tenant:aaaaaaaa-0000-0000-0000-000000000001:orders', true);
select cmp_ok((select count(*)::int from realtime.messages), '>', 0, 'a host (member) can read the channel');
reset role;

reset role; select pg_temp.act('00000000-0000-0000-0000-0000000000b1');
select set_config('realtime.topic', 'tenant:aaaaaaaa-0000-0000-0000-000000000001:orders', true);
select is((select count(*)::int from realtime.messages), 0, 'a member of B cannot read A''s channel');
select set_config('realtime.topic', 'tenant:bbbbbbbb-0000-0000-0000-000000000001:orders', true);
select cmp_ok((select count(*)::int from realtime.messages), '>', 0, 'a member of B can read B''s channel');
reset role;

select * from finish();
rollback;
