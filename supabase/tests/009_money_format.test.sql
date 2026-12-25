begin;
select plan(87);

-- ================================================================== fixtures
-- Tenant A has an owner, manager, waiter and host; tenant B a manager. Runs as postgres.
insert into auth.users (id, instance_id, aud, role, email) values
  ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'owner-a@test.local'),
  ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'mgr-a@test.local'),
  ('00000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'waiter-a@test.local'),
  ('00000000-0000-0000-0000-0000000000a3', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'host-a@test.local'),
  ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'mgr-b@test.local');
insert into public.tenants (id, slug, name, plan_code) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'tenant-a', 'Tenant A', 'full'),
  ('bbbbbbbb-0000-0000-0000-000000000001', 'tenant-b', 'Tenant B', 'full');
insert into public.tenant_members (tenant_id, user_id, role) values
  ('aaaaaaaa-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000c1', 'owner'),
  ('aaaaaaaa-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1', 'manager'),
  ('aaaaaaaa-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a2', 'waiter'),
  ('aaaaaaaa-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a3', 'host'),
  ('bbbbbbbb-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000b1', 'manager');
insert into public.areas (id, tenant_id, name) values
  ('aaaaaaaa-0000-0000-0000-0000000000a1', 'aaaaaaaa-0000-0000-0000-000000000001', 'Hall A');
insert into public.dining_tables (id, tenant_id, area_id, label, seats) values
  ('aaaaaaaa-0000-0000-0000-0000000000d1', 'aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000a1', 'T1', 4);
insert into public.menu_categories (id, tenant_id, name) values
  ('aaaaaaaa-0000-0000-0000-0000000000c1', 'aaaaaaaa-0000-0000-0000-000000000001', 'Mains A'),
  ('bbbbbbbb-0000-0000-0000-0000000000c1', 'bbbbbbbb-0000-0000-0000-000000000001', 'Mains B');
insert into public.menu_items (id, tenant_id, category_id, name, price_minor) values
  ('aaaaaaaa-0000-0000-0000-0000000000e1', 'aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000c1', 'Schnitzel', 4500),
  ('aaaaaaaa-0000-0000-0000-0000000000e2', 'aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000c1', 'Soup', 1500);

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

-- ============================================================ defaults
select results_eq($$select currency, currency_symbol, symbol_position, symbol_space, decimal_separator, thousands_separator from public.tenants where id = 'aaaaaaaa-0000-0000-0000-000000000001'$$,
  $$values ('RON', 'lei', 'suffix', true, ',', '.')$$, 'a new tenant has the Romanian money format');

-- ============================================================ checks
select throws_ok($$update public.tenants set currency = 'ron' where slug = 'tenant-b'$$, '23514', null, 'a lower-case currency is rejected');
select throws_ok($$update public.tenants set currency = 'RO' where slug = 'tenant-b'$$, '23514', null, 'a 2-letter currency is rejected');
select throws_ok($$update public.tenants set currency = 'ROMA' where slug = 'tenant-b'$$, '23514', null, 'a 4-letter currency is rejected');
select lives_ok($$update public.tenants set currency = 'EUR' where slug = 'tenant-b'$$, 'an ISO code is accepted');
select throws_ok($$update public.tenants set currency_symbol = '' where slug = 'tenant-b'$$, '23514', null, 'an empty symbol is rejected');
select throws_ok($$update public.tenants set currency_symbol = '   ' where slug = 'tenant-b'$$, '23514', null, 'a blank symbol is rejected');
select throws_ok($$update public.tenants set currency_symbol = 'lei lei lei' where slug = 'tenant-b'$$, '23514', null, 'a symbol over 8 characters is rejected');
select lives_ok($$update public.tenants set currency_symbol = 'lei lei!' where slug = 'tenant-b'$$, 'a symbol of exactly 8 characters is accepted');
select lives_ok($$update public.tenants set currency_symbol = '€' where slug = 'tenant-b'$$, 'a symbol of 1 character is accepted');
select throws_ok($$update public.tenants set symbol_position = 'middle' where slug = 'tenant-b'$$, '23514', null, 'an unknown symbol position is rejected');
select lives_ok($$update public.tenants set symbol_position = 'prefix' where slug = 'tenant-b'$$, 'prefix is accepted');
select throws_ok($$update public.tenants set symbol_space = null where slug = 'tenant-b'$$, '23502', null, 'symbol_space cannot be null');
select throws_ok($$update public.tenants set decimal_separator = ';' where slug = 'tenant-b'$$, '23514', null, 'a decimal separator other than , or . is rejected');
select throws_ok($$update public.tenants set decimal_separator = '' where slug = 'tenant-b'$$, '23514', null, 'an empty decimal separator is rejected');
select throws_ok($$update public.tenants set thousands_separator = 'x' where slug = 'tenant-b'$$, '23514', null, 'an unknown thousands separator is rejected');
select throws_ok($$update public.tenants set thousands_separator = '..' where slug = 'tenant-b'$$, '23514', null, 'a thousands separator of two characters is rejected');
select throws_ok($$update public.tenants set thousands_separator = ' ' where slug = 'tenant-b'$$, '23514', null, 'a normal space is not accepted (only the non-breaking space)');
select throws_ok($$update public.tenants set thousands_separator = ',' where slug = 'tenant-b'$$, '23514', null, 'the separators must differ (both ,)');
select throws_ok($$update public.tenants set decimal_separator = '.' where slug = 'tenant-b'$$, '23514', null, 'the separators must differ (both .)');
select lives_ok($$update public.tenants set decimal_separator = '.', thousands_separator = ',' where slug = 'tenant-b'$$, 'dot and comma swapped is accepted');
select lives_ok($$update public.tenants set decimal_separator = ',', thousands_separator = E'\u00a0' where slug = 'tenant-b'$$, 'a non-breaking space as thousands separator is accepted');
select lives_ok($$update public.tenants set decimal_separator = '.', thousands_separator = '' where slug = 'tenant-b'$$, 'no thousands separator is accepted');
select lives_ok($$update public.tenants set decimal_separator = ',', thousands_separator = '.', currency = 'RON', currency_symbol = 'lei', symbol_position = 'suffix' where slug = 'tenant-b'$$, 'and back to the defaults');

-- ============================================================ column privileges
select is((select count(*)::int from information_schema.column_privileges where grantee = 'anon' and table_name = 'tenants' and privilege_type = 'SELECT' and column_name in ('currency', 'currency_symbol', 'symbol_position', 'symbol_space', 'decimal_separator', 'thousands_separator')), 6, 'anon can select the six format columns');
select is((select count(*)::int from information_schema.column_privileges where grantee = 'authenticated' and table_name = 'tenants' and privilege_type = 'SELECT' and column_name in ('currency', 'currency_symbol', 'symbol_position', 'symbol_space', 'decimal_separator', 'thousands_separator')), 6, 'authenticated can select the six format columns');
select is((select count(*)::int from information_schema.column_privileges where grantee in ('anon', 'authenticated') and table_name = 'tenants' and privilege_type in ('UPDATE', 'INSERT') and column_name in ('currency', 'currency_symbol', 'symbol_position', 'symbol_space', 'decimal_separator', 'thousands_separator')), 0, 'no client has an update or insert grant on the format columns');
select is(has_column_privilege('authenticated', 'public.menu_items', 'currency', 'update'), false, 'managers no longer have update (currency) on menu_items');
select is(has_column_privilege('authenticated', 'public.menu_items', 'price_minor', 'update'), false, 'nor price_minor: spec 006 Q-X moved every menu write to manage_upsert_item');
select is(has_table_privilege('authenticated', 'public.menu_items', 'update'), false, 'and there is no table-level update either');

-- ============================================================ anon: reads, never writes
set local role anon;
select results_eq($$select currency, currency_symbol, symbol_position, symbol_space, decimal_separator, thousands_separator from public.tenants where slug = 'tenant-a'$$, $$values ('RON', 'lei', 'suffix', true, ',', '.')$$, 'anon reads the money format');
select throws_ok($$update public.tenants set currency = 'EUR'$$, '42501', null, 'anon: update currency');
select throws_ok($$update public.tenants set currency_symbol = 'x'$$, '42501', null, 'anon: update currency_symbol');
select throws_ok($$update public.tenants set symbol_position = 'prefix'$$, '42501', null, 'anon: update symbol_position');
select throws_ok($$update public.tenants set symbol_space = false$$, '42501', null, 'anon: update symbol_space');
select throws_ok($$update public.tenants set decimal_separator = '.'$$, '42501', null, 'anon: update decimal_separator');
select throws_ok($$update public.tenants set thousands_separator = ','$$, '42501', null, 'anon: update thousands_separator');
reset role;

-- ============================================================ every role: reads, never writes
-- owner (who may update name and timezone), manager, waiter, host of A; manager of B (other tenant)
reset role; select pg_temp.act('00000000-0000-0000-0000-0000000000c1');
select is((select currency from public.tenants where slug = 'tenant-a'), 'RON', 'owner reads the currency');
select throws_ok($$update public.tenants set currency = 'EUR' where slug = 'tenant-a'$$, '42501', null, 'owner: update currency');
select throws_ok($$update public.tenants set currency_symbol = 'x' where slug = 'tenant-a'$$, '42501', null, 'owner: update currency_symbol');
select throws_ok($$update public.tenants set symbol_position = 'prefix' where slug = 'tenant-a'$$, '42501', null, 'owner: update symbol_position');
select throws_ok($$update public.tenants set symbol_space = false where slug = 'tenant-a'$$, '42501', null, 'owner: update symbol_space');
select throws_ok($$update public.tenants set decimal_separator = '.' where slug = 'tenant-a'$$, '42501', null, 'owner: update decimal_separator');
select throws_ok($$update public.tenants set thousands_separator = ',' where slug = 'tenant-a'$$, '42501', null, 'owner: update thousands_separator');
select throws_ok($$update public.tenants set name = 'Tenant A renamed' where slug = 'tenant-a'$$, '42501', null, 'the owner can no longer rename the tenant directly (manage_update_profile does it, spec 006)');
select throws_ok($$insert into public.tenants (slug, name, currency) values ('new-t', 'New', 'EUR')$$, '42501', null, 'owner: insert a tenant');
reset role; select pg_temp.act('00000000-0000-0000-0000-0000000000a1');
select throws_ok($$update public.tenants set currency = 'EUR' where slug = 'tenant-a'$$, '42501', null, 'manager: update currency');
select throws_ok($$update public.tenants set currency_symbol = 'x' where slug = 'tenant-a'$$, '42501', null, 'manager: update currency_symbol');
select throws_ok($$update public.tenants set symbol_position = 'prefix' where slug = 'tenant-a'$$, '42501', null, 'manager: update symbol_position');
select throws_ok($$update public.tenants set symbol_space = false where slug = 'tenant-a'$$, '42501', null, 'manager: update symbol_space');
select throws_ok($$update public.tenants set decimal_separator = '.' where slug = 'tenant-a'$$, '42501', null, 'manager: update decimal_separator');
select throws_ok($$update public.tenants set thousands_separator = ',' where slug = 'tenant-a'$$, '42501', null, 'manager: update thousands_separator');
reset role; select pg_temp.act('00000000-0000-0000-0000-0000000000a2');
select throws_ok($$update public.tenants set currency = 'EUR' where slug = 'tenant-a'$$, '42501', null, 'waiter: update currency');
select throws_ok($$update public.tenants set currency_symbol = 'x' where slug = 'tenant-a'$$, '42501', null, 'waiter: update currency_symbol');
select throws_ok($$update public.tenants set symbol_position = 'prefix' where slug = 'tenant-a'$$, '42501', null, 'waiter: update symbol_position');
select throws_ok($$update public.tenants set symbol_space = false where slug = 'tenant-a'$$, '42501', null, 'waiter: update symbol_space');
select throws_ok($$update public.tenants set decimal_separator = '.' where slug = 'tenant-a'$$, '42501', null, 'waiter: update decimal_separator');
select throws_ok($$update public.tenants set thousands_separator = ',' where slug = 'tenant-a'$$, '42501', null, 'waiter: update thousands_separator');
reset role; select pg_temp.act('00000000-0000-0000-0000-0000000000a3');
select throws_ok($$update public.tenants set currency = 'EUR' where slug = 'tenant-a'$$, '42501', null, 'host: update currency');
select throws_ok($$update public.tenants set currency_symbol = 'x' where slug = 'tenant-a'$$, '42501', null, 'host: update currency_symbol');
select throws_ok($$update public.tenants set symbol_position = 'prefix' where slug = 'tenant-a'$$, '42501', null, 'host: update symbol_position');
select throws_ok($$update public.tenants set symbol_space = false where slug = 'tenant-a'$$, '42501', null, 'host: update symbol_space');
select throws_ok($$update public.tenants set decimal_separator = '.' where slug = 'tenant-a'$$, '42501', null, 'host: update decimal_separator');
select throws_ok($$update public.tenants set thousands_separator = ',' where slug = 'tenant-a'$$, '42501', null, 'host: update thousands_separator');
reset role; select pg_temp.act('00000000-0000-0000-0000-0000000000b1');
select throws_ok($$update public.tenants set currency = 'EUR' where slug = 'tenant-a'$$, '42501', null, 'tenant B''s manager: update A''s currency');
select is((select currency from public.tenants where slug = 'tenant-a'), 'RON', 'tenant B''s manager reads A''s currency (public data)');
reset role;
select is((select currency from public.tenants where slug = 'tenant-a'), 'RON', 'nobody changed tenant A''s currency');

-- ============================================================ the currency trigger: menu items
reset role; select pg_temp.act('00000000-0000-0000-0000-0000000000a1');
select throws_ok($$insert into public.menu_items (tenant_id, category_id, name, price_minor, currency) values ('aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000c1', 'Euro item', 100, 'EUR')$$, '42501', null, 'a manager cannot insert an item directly, in any currency (spec 006 Q-X)');
select lives_ok($$select public.manage_upsert_item('aaaaaaaa-0000-0000-0000-000000000001', null, 'aaaaaaaa-0000-0000-0000-0000000000c1', 'Default item', null, 100, null, null, null, null)$$, 'manage_upsert_item takes no currency: the item gets the tenant''s');
select is((select currency from public.menu_items where tenant_id = 'aaaaaaaa-0000-0000-0000-000000000001' and name = 'Default item'), 'RON', 'which is RON (the tenant''s currency)');
select throws_ok($$update public.menu_items set currency = 'RON' where id = 'aaaaaaaa-0000-0000-0000-0000000000e1'$$, '42501', null, 'a manager cannot update currency, even to the same value (revoked grant)');
select throws_ok($$update public.menu_items set currency = 'EUR' where id = 'aaaaaaaa-0000-0000-0000-0000000000e1'$$, '42501', null, 'nor to another currency');
select lives_ok($$select public.manage_upsert_item('aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000e1', 'aaaaaaaa-0000-0000-0000-0000000000c1', 'Schnitzel', null, 4600, null, null, null, null)$$, 'a manager still changes the price, through manage_upsert_item');
reset role;
select throws_ok($$update public.menu_items set currency = 'EUR' where id = 'aaaaaaaa-0000-0000-0000-0000000000e1'$$, '23514', 'currency_mismatch', 'even the table owner cannot put an item in another currency than the tenant''s');
select lives_ok($$insert into public.menu_items (tenant_id, category_id, name, price_minor, currency) values ('bbbbbbbb-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-0000000000c1', 'Ron item in B', 100, 'RON')$$, 'the trigger reads the row''s own tenant: a RON item in B is fine while B uses RON');
update public.tenants set currency = 'EUR' where slug = 'tenant-b';
select throws_ok($$insert into public.menu_items (tenant_id, category_id, name, price_minor, currency) values ('bbbbbbbb-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-0000000000c1', 'Ron item in a EUR tenant', 100, 'RON')$$, '23514', null, 'a RON item in a tenant that uses EUR is rejected');
select lives_ok($$insert into public.menu_items (tenant_id, category_id, name, price_minor, currency) values ('bbbbbbbb-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-0000000000c1', 'Euro item', 100, 'EUR')$$, 'and a EUR item is accepted');
select lives_ok($$insert into public.menu_items (tenant_id, category_id, name, price_minor, currency) values ('aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000c1', 'Still RON in A', 100, 'RON')$$, 'tenant A, still on RON, is not affected by B''s change');
update public.tenants set currency = 'RON' where slug = 'tenant-b';

-- ============================================================ the currency trigger: order lines
reset role; select pg_temp.act('00000000-0000-0000-0000-0000000000a2');
select set_config('t.o1', (public.pos_open_order('aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000d1')).id::text, false);
select set_config('t.l1', (public.pos_add_line('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.o1')::uuid, 'aaaaaaaa-0000-0000-0000-0000000000e1', 1, null, gen_random_uuid())).id::text, false);
select lives_ok($$select public.pos_send_order('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.o1')::uuid, (select version from public.orders where id = current_setting('t.o1')::uuid))$$, 'a RON line is sent');
reset role;
select throws_ok($$insert into public.order_lines (tenant_id, order_id, name, unit_price_minor, currency, station, quantity, client_key) values ('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.o1')::uuid, 'x', 1, 'EUR', 'bar', 1, gen_random_uuid())$$, '23514', 'currency_mismatch', 'a line in another currency than the tenant''s is rejected');
select lives_ok($$insert into public.order_lines (tenant_id, order_id, name, unit_price_minor, currency, station, quantity, client_key) values ('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.o1')::uuid, 'x', 1, 'RON', 'bar', 1, gen_random_uuid())$$, 'a line in the tenant''s currency is accepted');
select throws_ok($$update public.order_lines set currency = 'EUR' where id = current_setting('t.l1')::uuid$$, '23514', null, 'a line''s currency cannot be changed to another one');

-- the tenant moves to EUR (what the platform admin function will do: tenant first, then the menu)
update public.tenants set currency = 'EUR' where slug = 'tenant-a';
update public.menu_items set currency = 'EUR' where tenant_id = 'aaaaaaaa-0000-0000-0000-000000000001';
select is((select currency from public.order_lines where id = current_setting('t.l1')::uuid), 'RON', 'the old line keeps its own currency');
select lives_ok($$update public.order_lines set bumped_at = now() where id = current_setting('t.l1')::uuid$$, 'a bump on an old line in another currency still works');
reset role; select pg_temp.act('00000000-0000-0000-0000-0000000000a2');
select is((public.pos_set_line_status('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.l1')::uuid, 'served')).status, 'served', 'a status update through the function on an old RON line still works');
select is((select count(*)::int from public.pos_bump_ticket('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.o1')::uuid, 1, 'kitchen') where bumped_at is not null), 1, 'pos_bump_ticket still works on old lines in another currency');
select is((public.pos_add_line('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.o1')::uuid, 'aaaaaaaa-0000-0000-0000-0000000000e2', 1, null, gen_random_uuid())).currency, 'EUR', 'a new line copies the menu item''s (now EUR) currency');
reset role;

select * from finish();
rollback;
