begin;
select plan(52);

-- ---------------------------------------------------------------- fixtures
-- Runs as postgres (bypasses RLS). Fixed UUIDs keep assertions readable.
insert into auth.users (id, instance_id, aud, role, email) values
  ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'mgr-a@test.local'),
  ('00000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'waiter-a@test.local'),
  ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'mgr-b@test.local'),
  ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'owner-a@test.local');

insert into public.tenants (id, slug, name) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'tenant-a', 'Tenant A'),
  ('bbbbbbbb-0000-0000-0000-000000000001', 'tenant-b', 'Tenant B');

insert into public.tenant_members (tenant_id, user_id, role) values
  ('aaaaaaaa-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1', 'manager'),
  ('aaaaaaaa-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a2', 'waiter'),
  ('aaaaaaaa-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000c1', 'owner'),
  ('bbbbbbbb-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000b1', 'manager');
-- live manage sessions for the fixture members (issue #167): JWT session id md5(user id) as in the claims below
insert into auth.sessions (id, user_id)
select distinct md5(user_id::text)::uuid, user_id from public.tenant_members;
insert into private.manage_sessions (user_id, tenant_id, session_id)
select user_id, tenant_id, md5(user_id::text)::uuid from public.tenant_members;

insert into public.areas (id, tenant_id, name) values
  ('aaaaaaaa-0000-0000-0000-0000000000a1', 'aaaaaaaa-0000-0000-0000-000000000001', 'Terrace A'),
  ('bbbbbbbb-0000-0000-0000-0000000000a1', 'bbbbbbbb-0000-0000-0000-000000000001', 'Terrace B');
insert into public.dining_tables (tenant_id, area_id, label, seats) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000a1', 'T1', 4);
insert into public.menu_categories (id, tenant_id, name) values
  ('aaaaaaaa-0000-0000-0000-0000000000c1', 'aaaaaaaa-0000-0000-0000-000000000001', 'Mains A'),
  ('bbbbbbbb-0000-0000-0000-0000000000c1', 'bbbbbbbb-0000-0000-0000-000000000001', 'Mains B');
insert into public.menu_items (tenant_id, category_id, name, price_minor) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000c1', 'Schnitzel', 4500);

-- ------------------------------------------------- structure / constraints
select throws_ok($$insert into public.tenants (slug, name) values ('long-name', repeat('x', 121))$$, '23514', null, 'overlong tenant name rejected');
select throws_ok($$insert into public.menu_items (tenant_id, category_id, name, description, price_minor) values ('aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000c1', 'x', repeat('d', 1001), 1)$$, '23514', null, 'overlong description rejected');

select is(
  (select count(*)::int from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity),
  0, 'RLS is enabled on every table in public');

select is(
  (select count(*)::int from pg_tables where schemaname = 'public'),
  28, 'twenty-eight tables exist in public (table_codes and guest_requests, spec 008, are the last)');

select throws_ok($$insert into public.tenants (slug, name) values ('www', 'x')$$, '23514', null, 'reserved slug www rejected');
select throws_ok($$insert into public.tenants (slug, name) values ('admin', 'x')$$, '23514', null, 'reserved slug admin rejected');
select throws_ok($$insert into public.tenants (slug, name) values ('Bad_Slug', 'x')$$, '23514', null, 'uppercase/underscore slug rejected');
select throws_ok($$insert into public.tenants (slug, name) values ('a', 'x')$$, '23514', null, 'one-char slug rejected');
select throws_ok($$insert into public.tenants (slug, name) values ('-lead', 'x')$$, '23514', null, 'leading hyphen rejected');
select throws_ok($$insert into public.tenants (slug, name) values (repeat('a', 64), 'x')$$, '23514', null, '64-char slug rejected');
select lives_ok($$insert into public.tenants (slug, name) values ('ok-slug-1', 'x')$$, 'valid slug accepted');
select throws_ok($$insert into public.tenants (slug, name) values ('tenant-a', 'dup')$$, '23505', null, 'duplicate slug rejected');
select is((select timezone from public.tenants where slug = 'ok-slug-1'), 'Europe/Bucharest', 'timezone defaults to Europe/Bucharest');

select throws_ok($$insert into public.dining_tables (tenant_id, area_id, label, seats)
  values ('aaaaaaaa-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-0000000000a1', 'X', 2)$$,
  '23503', null, 'dining table cannot point at another tenant''s area');
select throws_ok($$insert into public.menu_items (tenant_id, category_id, name, price_minor)
  values ('aaaaaaaa-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-0000000000c1', 'X', 1)$$,
  '23503', null, 'menu item cannot point at another tenant''s category');
select throws_ok($$insert into public.menu_items (tenant_id, category_id, name, price_minor)
  values ('aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000c1', 'X', -1)$$,
  '23514', null, 'negative price rejected');

select is((select currency from public.menu_items limit 1), 'RON', 'currency defaults to RON');
select cmp_ok(
  (select updated_at from public.menu_items limit 1), '=', (select created_at from public.menu_items limit 1),
  'updated_at starts equal to created_at (same txn)') ;

-- ------------------------------------------------------------- anonymous
set local role anon;
select is((select count(*)::int from public.menu_categories where tenant_id = 'aaaaaaaa-0000-0000-0000-000000000001'), 1, 'anon reads tenant A menu categories');
select is((select count(*)::int from public.menu_items where tenant_id = 'aaaaaaaa-0000-0000-0000-000000000001'), 1, 'anon reads tenant A menu items');
select is((select count(*)::int from (select id, slug, name, timezone from public.tenants where slug in ('tenant-a', 'tenant-b', 'ok-slug-1')) t), 3, 'anon reads tenant public columns');
select throws_ok($$select created_at from public.tenants$$, '42501', null, 'anon cannot read non-public tenant columns');
select throws_ok($$select * from public.tenants$$, '42501', null, 'anon select * on tenants denied');
select throws_ok($$select * from public.tenant_members$$, '42501', null, 'anon cannot read members');
select throws_ok($$select * from public.areas$$, '42501', null, 'anon cannot read areas');
select throws_ok($$select * from public.dining_tables$$, '42501', null, 'anon cannot read dining tables');
select throws_ok($$insert into public.menu_items (tenant_id, category_id, name, price_minor)
  values ('aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000c1', 'Hack', 1)$$,
  '42501', null, 'anon cannot insert menu items');
reset role;

-- ---------------------------------------------------------- tenant B member
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b1","role":"authenticated","session_id":"e8235584-3523-8e6e-2681-3b0e4d74b0de"}', true);

select is((select count(*)::int from public.tenant_members where tenant_id = 'aaaaaaaa-0000-0000-0000-000000000001'), 0, 'B member cannot read A members');
select is((select count(*)::int from public.areas where tenant_id = 'aaaaaaaa-0000-0000-0000-000000000001'), 0, 'B member cannot read A areas');
select is((select count(*)::int from public.dining_tables where tenant_id = 'aaaaaaaa-0000-0000-0000-000000000001'), 0, 'B member cannot read A tables');
select is((select count(*)::int from public.tenant_members), 1, 'B member sees only own tenant members');
select throws_ok($$insert into public.areas (tenant_id, name) values ('aaaaaaaa-0000-0000-0000-000000000001', 'Evil')$$,
  '42501', null, 'B member cannot insert area with tenant A id');
select throws_ok($$insert into public.menu_categories (tenant_id, name) values ('aaaaaaaa-0000-0000-0000-000000000001', 'Evil')$$,
  '42501', null, 'B member cannot insert menu category with tenant A id');
-- spec 006 Q-X: no client has a write grant on the menu, so the answer is a permission error, not an empty result
select throws_ok($$ update public.menu_items set name = 'Hacked' returning 1 $$, '42501', null, 'B member updates no A menu items');
select throws_ok($$ delete from public.menu_items returning 1 $$, '42501', null, 'B member deletes no A menu items');
select throws_ok($$ update public.tenants set name = 'Hacked' returning 1 $$, '42501', null, 'B manager (not owner) cannot rename tenants');
select throws_ok($$insert into public.tenant_members (tenant_id, user_id, role)
  values ('aaaaaaaa-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000b1', 'owner')$$,
  '42501', null, 'no client writes to tenant_members (self-escalation blocked)');
reset role;

-- ------------------------------------------------------------ waiter in A
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated","session_id":"1e80c917-f245-2aa9-e660-5bf9756ddea8"}', true);

select is((select count(*)::int from public.dining_tables), 1, 'waiter reads own tenant tables');
select throws_ok($$insert into public.menu_items (tenant_id, category_id, name, price_minor)
  values ('aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000c1', 'W', 1)$$,
  '42501', null, 'waiter cannot insert menu items');
select throws_ok($$ update public.menu_items set name = 'W' returning 1 $$, '42501', null, 'waiter cannot update menu items');
select throws_ok($$ delete from public.menu_items returning 1 $$, '42501', null, 'waiter cannot delete menu items');
reset role;

-- ------------------------------------------------------------ manager in A
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated","session_id":"550b6bac-7332-f622-adc4-6cd9fa67f8f4"}', true);

-- spec 006 Q-X: a manager writes the menu through the definer functions only
select throws_ok($$insert into public.menu_items (tenant_id, category_id, name, price_minor)
  values ('aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000c1', 'Soup', 1800)$$, '42501', null, 'manager cannot insert menu items directly');
select throws_ok($$ update public.menu_items set price_minor = 2000 where name = 'Schnitzel' returning 1 $$, '42501', null, 'manager cannot update menu items directly');
select throws_ok($$ delete from public.menu_items where name = 'Schnitzel' returning 1 $$, '42501', null, 'manager cannot delete menu items directly');
select lives_ok($$select public.manage_upsert_item('aaaaaaaa-0000-0000-0000-000000000001', null, 'aaaaaaaa-0000-0000-0000-0000000000c1', 'Soup', null, 1800, null, null, null, null)$$, 'manager inserts a menu item through manage_upsert_item');
select is((select public.manage_delete_item('aaaaaaaa-0000-0000-0000-000000000001', (select id from public.menu_items where name = 'Soup'))), 'deleted', 'and deletes it through manage_delete_item');
select is((select count(*)::int from public.tenant_members), 3, 'manager reads own tenant members');
select throws_ok($$ update public.tenants set name = 'Renamed' where slug = 'tenant-a' returning 1 $$, '42501', null, 'manager (not owner) cannot rename tenant');
reset role;

-- ------------------------------------------------------------- owner in A
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c1","role":"authenticated","session_id":"f8a8fc25-f973-6536-55b4-7dc0fce9784d"}', true);
select throws_ok($$ update public.tenants set name = 'Renamed' where slug = 'tenant-a' returning 1 $$, '42501', null, 'not even the owner renames the tenant directly (spec 006: manage_update_profile)');
select is((select (public.manage_update_profile('aaaaaaaa-0000-0000-0000-000000000001', 'Renamed', null, null, null)).name), 'Renamed', 'the owner renames it through manage_update_profile');
select throws_ok($$update public.tenants set slug = 'stolen' where slug = 'tenant-a'$$, '42501', null, 'owner cannot change slug (column grant)');
select throws_ok($$insert into public.tenant_members (tenant_id, user_id, role)
  values ('aaaaaaaa-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000b1', 'waiter')$$,
  '42501', null, 'even owner has no client write to tenant_members in phase 1');
reset role;

select * from finish();
rollback;
