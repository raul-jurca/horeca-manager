-- Spec 009 (platform admin) + amendment 1: set_tenant_currency, admin_list_tenants, is_platform_admin, the
-- audit log, and proof that the platform admin has no access to tenant operational data.
begin;
select no_plan();

-- ================================================================== fixtures
-- Tenant A (owner, manager, waiter) has a closed RON order with a payment, items and tables. Tenant B has
-- a manager. The platform admin and an unrelated user are members of nothing. Runs as postgres.
insert into auth.users (id, instance_id, aud, role, email) values
  ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'owner-a@test.local'),
  ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'mgr-a@test.local'),
  ('00000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'waiter-a@test.local'),
  ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'mgr-b@test.local'),
  ('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'admin@test.local'),
  ('00000000-0000-0000-0000-0000000000f2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'nobody@test.local');
insert into private.platform_admins (user_id) values ('00000000-0000-0000-0000-0000000000f1');
insert into public.tenants (id, slug, name, plan_code) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'tenant-a', 'Tenant A', 'full'),
  ('bbbbbbbb-0000-0000-0000-000000000001', 'tenant-b', 'Tenant B', 'full');
insert into public.tenant_members (tenant_id, user_id, role) values
  ('aaaaaaaa-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000c1', 'owner'),
  ('aaaaaaaa-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1', 'manager'),
  ('aaaaaaaa-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a2', 'waiter'),
  ('bbbbbbbb-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000b1', 'manager');
insert into public.areas (id, tenant_id, name) values
  ('aaaaaaaa-0000-0000-0000-0000000000a1', 'aaaaaaaa-0000-0000-0000-000000000001', 'Hall A'),
  ('bbbbbbbb-0000-0000-0000-0000000000a1', 'bbbbbbbb-0000-0000-0000-000000000001', 'Hall B');
insert into public.dining_tables (id, tenant_id, area_id, label, seats) values
  ('aaaaaaaa-0000-0000-0000-0000000000d1', 'aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000a1', 'T1', 4),
  ('aaaaaaaa-0000-0000-0000-0000000000d2', 'aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000a1', 'T2', 4),
  ('bbbbbbbb-0000-0000-0000-0000000000d1', 'bbbbbbbb-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-0000000000a1', 'T1', 4);
insert into public.menu_categories (id, tenant_id, name) values
  ('aaaaaaaa-0000-0000-0000-0000000000c1', 'aaaaaaaa-0000-0000-0000-000000000001', 'Mains A'),
  ('bbbbbbbb-0000-0000-0000-0000000000c1', 'bbbbbbbb-0000-0000-0000-000000000001', 'Mains B');
insert into public.menu_items (id, tenant_id, category_id, name, price_minor) values
  ('aaaaaaaa-0000-0000-0000-0000000000e1', 'aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000c1', 'Schnitzel', 123450),
  ('aaaaaaaa-0000-0000-0000-0000000000e2', 'aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000c1', 'Soup', 1500),
  ('bbbbbbbb-0000-0000-0000-0000000000e1', 'bbbbbbbb-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-0000000000c1', 'Pasta B', 2000);
-- a closed RON order of tenant A: one line, one payment, one payment line
insert into public.orders (id, tenant_id, table_id, status, guest_count, opened_by, closed_at) values
  ('aaaaaaaa-0000-0000-0000-0000000000f1', 'aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000d1', 'closed', 2, '00000000-0000-0000-0000-0000000000a2', now());
insert into public.order_lines (id, tenant_id, order_id, menu_item_id, name, unit_price_minor, currency, station, quantity, status, send_batch, client_key, sent_at) values
  ('aaaaaaaa-0000-0000-0000-0000000000b1', 'aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000f1', 'aaaaaaaa-0000-0000-0000-0000000000e1', 'Schnitzel', 123450, 'RON', 'kitchen', 1, 'served', 1, gen_random_uuid(), now());
insert into public.payments (id, tenant_id, order_id, amount_minor, method, client_key, created_by) values
  ('aaaaaaaa-0000-0000-0000-0000000000b2', 'aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000f1', 123450, 'cash', gen_random_uuid(), '00000000-0000-0000-0000-0000000000a2');
insert into public.payment_lines (tenant_id, payment_id, order_line_id, quantity) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000b2', 'aaaaaaaa-0000-0000-0000-0000000000b1', 1);

-- act_auth: a signed-in user (RLS applies). act: the server-only service client (spec 010 AC 11): the admin
-- functions are callable by service_role only, and take the admin's user id. who() is the id of the last persona.
create function pg_temp.act_auth(p_uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true),
         set_config('test.who', p_uid::text, true),
         set_config('role', 'authenticated', true);
$$;
create function pg_temp.act(p_uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true),
         set_config('test.who', p_uid::text, true),
         set_config('role', 'service_role', true);
$$;
create function pg_temp.who() returns uuid language sql as $$ select current_setting('test.who')::uuid $$;
-- the manager of A picks a symbol, position and no space, to prove the currency change keeps them
update public.tenants set symbol_position = 'prefix', symbol_space = false where id = 'aaaaaaaa-0000-0000-0000-000000000001';

-- ============================================================ is_platform_admin
select pg_temp.act_auth('00000000-0000-0000-0000-0000000000f1');
select is(public.is_platform_admin(), true, 'the platform admin is recognised');
reset role; select pg_temp.act_auth('00000000-0000-0000-0000-0000000000c1');
select is(public.is_platform_admin(), false, 'a tenant owner is not a platform admin');
reset role; select pg_temp.act_auth('00000000-0000-0000-0000-0000000000f2');
select is(public.is_platform_admin(), false, 'a user in no list is not a platform admin');
reset role; set local role anon;
select throws_ok($$select public.is_platform_admin()$$, '42501', null, 'anon cannot call is_platform_admin');
select throws_ok($$select private.is_platform_admin()$$, '42501', null, 'anon cannot call the private function');
reset role; select pg_temp.act_auth('00000000-0000-0000-0000-0000000000f1');
select throws_ok($$select private.is_platform_admin()$$, '42501', null, 'even the admin cannot call the private function directly');

-- ============================================================ admin_list_tenants
reset role; select pg_temp.act('00000000-0000-0000-0000-0000000000f1');
select ok((select count(*) from public.admin_list_tenants(pg_temp.who())) >= 2, 'the admin lists the tenants');
select results_eq($$select slug, name, plan_code, is_demo, currency, currency_symbol, symbol_position, symbol_space, decimal_separator, thousands_separator, timezone from public.admin_list_tenants(pg_temp.who()) where slug = 'tenant-a'$$,
  $$values ('tenant-a', 'Tenant A', 'full', false, 'RON', 'lei', 'prefix', false, ',', '.', 'Europe/Bucharest')$$, 'the list carries the plan and the whole money format');
select is((select array_agg(slug order by created_at, id) from public.admin_list_tenants(pg_temp.who()) where slug in ('tenant-a', 'tenant-b')), array['tenant-a', 'tenant-b'], 'the list is ordered by created_at (then id)');
reset role; select pg_temp.act('00000000-0000-0000-0000-0000000000c1');
select throws_ok($$select * from public.admin_list_tenants(pg_temp.who())$$, '42501', 'forbidden', 'owner: admin_list_tenants is forbidden');
reset role; select pg_temp.act('00000000-0000-0000-0000-0000000000a1');
select throws_ok($$select * from public.admin_list_tenants(pg_temp.who())$$, '42501', 'forbidden', 'manager: admin_list_tenants is forbidden');
reset role; select pg_temp.act('00000000-0000-0000-0000-0000000000a2');
select throws_ok($$select * from public.admin_list_tenants(pg_temp.who())$$, '42501', 'forbidden', 'waiter: admin_list_tenants is forbidden');
reset role; select pg_temp.act('00000000-0000-0000-0000-0000000000f2');
select throws_ok($$select * from public.admin_list_tenants(pg_temp.who())$$, '42501', 'forbidden', 'a user with no tenant: admin_list_tenants is forbidden');
reset role; set local role anon;
select throws_ok($$select * from public.admin_list_tenants(pg_temp.who())$$, '42501', null, 'anon: admin_list_tenants is forbidden');

-- ============================================================ set_tenant_currency: who
reset role; select pg_temp.act('00000000-0000-0000-0000-0000000000c1');
select throws_ok($$select * from public.set_tenant_currency(pg_temp.who(), 'aaaaaaaa-0000-0000-0000-000000000001', 'EUR')$$, '42501', 'forbidden', 'owner of the tenant: forbidden');
reset role; select pg_temp.act('00000000-0000-0000-0000-0000000000a1');
select throws_ok($$select * from public.set_tenant_currency(pg_temp.who(), 'aaaaaaaa-0000-0000-0000-000000000001', 'EUR')$$, '42501', 'forbidden', 'manager of the tenant: forbidden');
reset role; select pg_temp.act('00000000-0000-0000-0000-0000000000a2');
select throws_ok($$select * from public.set_tenant_currency(pg_temp.who(), 'aaaaaaaa-0000-0000-0000-000000000001', 'EUR')$$, '42501', 'forbidden', 'waiter of the tenant: forbidden');
reset role; select pg_temp.act('00000000-0000-0000-0000-0000000000b1');
select throws_ok($$select * from public.set_tenant_currency(pg_temp.who(), 'aaaaaaaa-0000-0000-0000-000000000001', 'EUR')$$, '42501', 'forbidden', 'manager of another tenant: forbidden');
reset role; select pg_temp.act('00000000-0000-0000-0000-0000000000f2');
select throws_ok($$select * from public.set_tenant_currency(pg_temp.who(), 'aaaaaaaa-0000-0000-0000-000000000001', 'EUR')$$, '42501', 'forbidden', 'a user with no tenant: forbidden');
reset role; set local role anon;
select throws_ok($$select * from public.set_tenant_currency(pg_temp.who(), 'aaaaaaaa-0000-0000-0000-000000000001', 'EUR')$$, '42501', null, 'anon: forbidden');
reset role;
select is((select currency from public.tenants where slug = 'tenant-a'), 'RON', 'nothing changed after the refused calls');
select is((select count(*)::int from private.admin_audit), 0, 'and nothing was audited');

-- ============================================================ set_tenant_currency: input
select pg_temp.act('00000000-0000-0000-0000-0000000000f1');
select throws_ok($$select * from public.set_tenant_currency(pg_temp.who(), 'aaaaaaaa-0000-0000-0000-000000000001', 'eur')$$, '22023', 'invalid_input', 'lower case is rejected');
select throws_ok($$select * from public.set_tenant_currency(pg_temp.who(), 'aaaaaaaa-0000-0000-0000-000000000001', 'EU')$$, '22023', 'invalid_input', 'two letters are rejected');
select throws_ok($$select * from public.set_tenant_currency(pg_temp.who(), 'aaaaaaaa-0000-0000-0000-000000000001', 'EURO')$$, '22023', 'invalid_input', 'four letters are rejected');
select throws_ok($$select * from public.set_tenant_currency(pg_temp.who(), 'aaaaaaaa-0000-0000-0000-000000000001', 'ZZZ')$$, '22023', 'invalid_input', 'a well-formed code that is not ISO 4217 is rejected');
select throws_ok($$select * from public.set_tenant_currency(pg_temp.who(), 'aaaaaaaa-0000-0000-0000-000000000001', 'XAU')$$, '22023', 'invalid_input', 'a metal code is rejected');
select throws_ok($$select * from public.set_tenant_currency(pg_temp.who(), 'aaaaaaaa-0000-0000-0000-000000000001', null)$$, '22023', 'invalid_input', 'a null currency is rejected');
select throws_ok($$select * from public.set_tenant_currency(pg_temp.who(), null, 'EUR')$$, '22023', 'invalid_input', 'a null tenant is rejected');
select throws_ok($$select * from public.set_tenant_currency(pg_temp.who(), 'cccccccc-0000-0000-0000-000000000001', 'EUR')$$, 'AD001', 'not_found', 'an unknown tenant is not_found');

-- ============================================================ set_tenant_currency: the change
create temp table changed as select * from public.set_tenant_currency(pg_temp.who(), 'aaaaaaaa-0000-0000-0000-000000000001', 'EUR');
grant select on changed to public;
select results_eq($$select currency, currency_symbol, symbol_position, symbol_space, decimal_separator, thousands_separator from changed$$,
  $$values ('EUR', 'EUR', 'prefix', false, ',', '.')$$, 'it returns the new format: currency and symbol are EUR, the other display fields are kept');
reset role;
select results_eq($$select currency, currency_symbol, symbol_position, symbol_space from public.tenants where slug = 'tenant-a'$$,
  $$values ('EUR', 'EUR', 'prefix', false)$$, 'tenants.currency changed and the symbol was reset to the ISO code');
select results_eq($$select name, price_minor, currency from public.menu_items where tenant_id = 'aaaaaaaa-0000-0000-0000-000000000001' order by name$$,
  $$values ('Schnitzel', 123450, 'EUR'), ('Soup', 1500, 'EUR')$$, 'the items are relabelled and their prices are unchanged');
select results_eq($$select currency, unit_price_minor from public.order_lines where tenant_id = 'aaaaaaaa-0000-0000-0000-000000000001'$$,
  $$values ('RON', 123450)$$, 'the closed order line keeps RON and its price');
select is((select amount_minor from public.payments where id = 'aaaaaaaa-0000-0000-0000-0000000000b2'), 123450, 'the payment is untouched');
select is((select currency from public.tenants where slug = 'tenant-b'), 'RON', 'another tenant is untouched');
select is((select currency from public.menu_items where id = 'bbbbbbbb-0000-0000-0000-0000000000e1'), 'RON', 'another tenant''s items are untouched');
select results_eq($$select admin_user_id, action, tenant_id, details->>'from', details->>'to', details->>'previous_symbol' from private.admin_audit$$,
  $$values ('00000000-0000-0000-0000-0000000000f1'::uuid, 'set_tenant_currency', 'aaaaaaaa-0000-0000-0000-000000000001'::uuid, 'RON', 'EUR', 'lei')$$, 'one audit row with who, what, which tenant and the change');
select cmp_ok((select at from private.admin_audit), '>=', now() - interval '1 minute', 'the audit row is timestamped');
select ok(exists (select 1 from private.order_counters where tenant_id = 'aaaaaaaa-0000-0000-0000-000000000001'), 'the per-tenant lock row exists');

-- The currency trigger still guards the items: a mismatching insert is rejected, a matching one accepted.
select throws_ok($$insert into public.menu_items (tenant_id, category_id, name, price_minor, currency) values ('aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000c1', 'Old currency', 100, 'RON')$$, '23514', 'currency_mismatch', 'a RON item is rejected after the change to EUR');
select lives_ok($$insert into public.menu_items (tenant_id, category_id, name, price_minor, currency) values ('aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000c1', 'New currency', 100, 'EUR')$$, 'an EUR item is accepted');
select lives_ok($$update public.order_lines set status = 'served' where id = 'aaaaaaaa-0000-0000-0000-0000000000b1'$$, 'a status update on the old RON line still works');

-- same currency again: a no-op, the symbol picked by the manager meanwhile is kept, no new audit row
update public.tenants set currency_symbol = '€' where slug = 'tenant-a';
select pg_temp.act('00000000-0000-0000-0000-0000000000f1');
select results_eq($$select currency, currency_symbol from public.set_tenant_currency(pg_temp.who(), 'aaaaaaaa-0000-0000-0000-000000000001', 'EUR')$$, $$values ('EUR', '€')$$, 'the same currency is a no-op and keeps the symbol');
reset role;
select is((select count(*)::int from private.admin_audit), 1, 'a no-op is not audited');

-- ============================================================ open orders
-- Concurrency is simulated sequentially (pgTAP has one session). Both functions take the same row lock,
-- on private.order_counters(tenant_id), first: an opener that arrives first has committed its order by the
-- time the currency change looks for open orders (refused below); one that arrives after the change waits
-- for its lock and then opens the order in the new currency. A real two-session run was done by hand with psql: the opener waited for the currency change to commit.
select pg_temp.act_auth('00000000-0000-0000-0000-0000000000a2');
create temp table opened as select id, version from public.pos_open_order('aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000d2');
grant select on opened to public;
reset role; select pg_temp.act('00000000-0000-0000-0000-0000000000f1');
select lives_ok($$select * from public.set_tenant_currency(pg_temp.who(), 'aaaaaaaa-0000-0000-0000-000000000001', 'EUR')$$, 'the same currency is a no-op even while an order is open');
select throws_ok($$select * from public.set_tenant_currency(pg_temp.who(), 'aaaaaaaa-0000-0000-0000-000000000001', 'USD')$$, 'AD002', 'open_orders', 'refused while an order is open');
reset role;
select is((select currency from public.tenants where slug = 'tenant-a'), 'EUR', 'the refusal changed nothing: tenant');
select is((select count(*)::int from public.menu_items where tenant_id = 'aaaaaaaa-0000-0000-0000-000000000001' and currency = 'EUR'), 3, 'the refusal changed nothing: items');
select is((select count(*)::int from private.admin_audit), 1, 'the refusal is not audited');
select pg_temp.act_auth('00000000-0000-0000-0000-0000000000a2');
select lives_ok($$select public.pos_cancel_order('aaaaaaaa-0000-0000-0000-000000000001', (select id from opened), (select version from opened))$$, 'the waiter cancels the open order');
reset role; select pg_temp.act('00000000-0000-0000-0000-0000000000f1');
select lives_ok($$select * from public.set_tenant_currency(pg_temp.who(), 'aaaaaaaa-0000-0000-0000-000000000001', 'USD')$$, 'allowed once no order is open (a cancelled order does not block)');
reset role;
select results_eq($$select currency, currency_symbol from public.tenants where slug = 'tenant-a'$$, $$values ('USD', 'USD')$$, 'the tenant is on USD with the symbol USD');
select is((select count(*)::int from public.menu_items where tenant_id = 'aaaaaaaa-0000-0000-0000-000000000001' and currency = 'USD'), 3, 'the items follow');
select is((select count(*)::int from private.admin_audit where action = 'set_tenant_currency'), 2, 'the second change is audited');
select pg_temp.act_auth('00000000-0000-0000-0000-0000000000a2');
select lives_ok($$select * from public.pos_open_order('aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000d2')$$, 'an order can be opened after the change');
reset role; select pg_temp.act('00000000-0000-0000-0000-0000000000f1');
select throws_ok($$select * from public.set_tenant_currency(pg_temp.who(), 'aaaaaaaa-0000-0000-0000-000000000001', 'GBP')$$, 'AD002', 'open_orders', 'and the new order blocks the next change');

-- ============================================================ same lock as pos_open_order
select ok(pg_get_functiondef('public.pos_open_order(uuid, uuid, int, uuid)'::regprocedure) like '%private.order_counters%on conflict (tenant_id) do update%', 'pos_open_order takes the order_counters row lock');
select ok(pg_get_functiondef('public.set_tenant_currency(uuid, uuid, text)'::regprocedure) like '%private.order_counters%on conflict (tenant_id) do update%', 'set_tenant_currency takes the same lock');

reset role; select pg_temp.act_auth('00000000-0000-0000-0000-0000000000f1');
-- ============================================================ no access to operational data
-- The platform admin is not a member of any tenant, so no policy lets them in.
select is((select count(*)::int from public.orders), 0, 'the admin reads 0 orders');
select is((select count(*)::int from public.order_lines), 0, 'the admin reads 0 order lines');
select is((select count(*)::int from public.payments), 0, 'the admin reads 0 payments');
select is((select count(*)::int from public.payment_lines), 0, 'the admin reads 0 payment lines');
select is((select count(*)::int from public.dining_tables), 0, 'the admin reads 0 tables');
select is((select count(*)::int from public.areas), 0, 'the admin reads 0 areas');
select is((select count(*)::int from public.tenant_members), 0, 'the admin reads 0 members');
select is((select count(*)::int from public.map_elements), 0, 'the admin reads 0 map elements');
select throws_ok($$insert into public.orders (tenant_id, table_id, guest_count, opened_by) values ('aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000d1', 2, '00000000-0000-0000-0000-0000000000f1')$$, '42501', null, 'the admin cannot insert an order');
select throws_ok($$update public.tenants set currency = 'JPY' where slug = 'tenant-a'$$, '42501', null, 'the admin cannot write tenants.currency directly');
select throws_ok($$update public.menu_items set currency = 'JPY'$$, '42501', null, 'the admin cannot write menu_items.currency directly');
select throws_ok($$select public.pos_open_order('aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000d1')$$, '42501', 'forbidden', 'the admin cannot use the POS functions');

-- ============================================================ private tables
select throws_ok($$select * from private.platform_admins$$, '42501', null, 'authenticated (the admin too) cannot read platform_admins');
select throws_ok($$insert into private.platform_admins (user_id) values ('00000000-0000-0000-0000-0000000000f2')$$, '42501', null, 'authenticated cannot add an admin');
select throws_ok($$select * from private.admin_audit$$, '42501', null, 'authenticated cannot read admin_audit');
select throws_ok($$delete from private.admin_audit$$, '42501', null, 'authenticated cannot delete audit rows');
select throws_ok($$select * from private.iso_currencies$$, '42501', null, 'authenticated cannot read the currency list');
reset role; select pg_temp.act_auth('00000000-0000-0000-0000-0000000000c1');
select throws_ok($$select * from private.platform_admins$$, '42501', null, 'a tenant owner cannot read platform_admins');
select throws_ok($$insert into private.platform_admins (user_id) values ('00000000-0000-0000-0000-0000000000c1')$$, '42501', null, 'a tenant owner cannot make themselves an admin');
select throws_ok($$select * from private.admin_audit$$, '42501', null, 'a tenant owner cannot read admin_audit');
reset role; set local role anon;
select throws_ok($$select * from private.platform_admins$$, '42501', null, 'anon cannot read platform_admins');
select throws_ok($$select * from private.admin_audit$$, '42501', null, 'anon cannot read admin_audit');
reset role;
select is((select relrowsecurity from pg_class where oid = 'private.platform_admins'::regclass), true, 'RLS is on for platform_admins');
select is((select relrowsecurity from pg_class where oid = 'private.admin_audit'::regclass), true, 'RLS is on for admin_audit');
select is((select count(*)::int from pg_policies where schemaname = 'private' and tablename in ('platform_admins', 'admin_audit', 'iso_currencies')), 0, 'and neither has a policy');

-- deleting the auth user removes the admin row
delete from auth.users where id = '00000000-0000-0000-0000-0000000000f1';
select is((select count(*)::int from private.platform_admins where user_id = '00000000-0000-0000-0000-0000000000f1'), 0, 'deleting the user removes the admin row (cascade)');
select is((select count(*)::int from private.admin_audit where admin_user_id = '00000000-0000-0000-0000-0000000000f1'), 2, 'the audit rows outlive the user');

select * from finish();
rollback;
