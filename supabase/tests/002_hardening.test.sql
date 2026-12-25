begin;
select plan(46);

insert into auth.users (id, instance_id, aud, role, email) values
  ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'mgr-a@test.local'),
  ('00000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'waiter-a@test.local'),
  ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'owner-b@test.local');
insert into public.tenants (id, slug, name) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'tenant-a', 'Tenant A'),
  ('bbbbbbbb-0000-0000-0000-000000000001', 'tenant-b', 'Tenant B');
insert into public.tenant_members (tenant_id, user_id, role) values
  ('aaaaaaaa-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1', 'manager'),
  ('aaaaaaaa-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a2', 'waiter'),
  ('bbbbbbbb-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000b1', 'owner');
insert into public.areas (id, tenant_id, name) values
  ('aaaaaaaa-0000-0000-0000-0000000000a1', 'aaaaaaaa-0000-0000-0000-000000000001', 'Terrace A'),
  ('bbbbbbbb-0000-0000-0000-0000000000a1', 'bbbbbbbb-0000-0000-0000-000000000001', 'Terrace B');
insert into public.dining_tables (id, tenant_id, area_id, label, seats) values
  ('aaaaaaaa-0000-0000-0000-0000000000d1', 'aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000a1', 'T1', 4);
insert into public.menu_categories (id, tenant_id, name) values
  ('aaaaaaaa-0000-0000-0000-0000000000c1', 'aaaaaaaa-0000-0000-0000-000000000001', 'Mains A');
insert into public.menu_items (id, tenant_id, category_id, name, price_minor) values
  ('aaaaaaaa-0000-0000-0000-0000000000e1', 'aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000c1', 'Schnitzel', 4500);

-- slug rules
select throws_ok($$insert into public.tenants (slug, name) values ('xn--abc', 'x')$$, '23514', null, 'punycode slug xn--abc rejected');
select throws_ok($$insert into public.tenants (slug, name) values ('ab--cd', 'x')$$, '23514', null, 'ab-- prefixed slug rejected');
select lives_ok($$insert into public.tenants (slug, name) values ('a-b--c', 'x')$$, 'double hyphen later in slug still allowed');

-- anon
set local role anon;
select throws_ok($$truncate public.menu_items$$, '42501', null, 'anon cannot truncate menu_items');
select throws_ok($$truncate public.tenants$$, '42501', null, 'anon cannot truncate tenants');
select throws_ok($$update public.menu_items set name = 'x'$$, '42501', null, 'anon cannot update menu items');
select throws_ok($$delete from public.menu_items$$, '42501', null, 'anon cannot delete menu items');
select throws_ok($$update public.menu_categories set name = 'x'$$, '42501', null, 'anon cannot update menu categories');
select throws_ok($$delete from public.menu_categories$$, '42501', null, 'anon cannot delete menu categories');
reset role;

-- tenant B owner
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b1","role":"authenticated"}', true);
-- spec 006 Q-X (006c): areas, dining_tables and map_elements have no client write grant either
select throws_ok($$ update public.areas set name = 'x' where tenant_id = 'aaaaaaaa-0000-0000-0000-000000000001' returning 1 $$, '42501', null, 'B cannot update A areas');
select throws_ok($$ delete from public.areas where tenant_id = 'aaaaaaaa-0000-0000-0000-000000000001' returning 1 $$, '42501', null, 'B cannot delete A areas');
select throws_ok($$ update public.dining_tables set label = 'x' where tenant_id = 'aaaaaaaa-0000-0000-0000-000000000001' returning 1 $$, '42501', null, 'B cannot update A dining tables');
select throws_ok($$ delete from public.dining_tables where tenant_id = 'aaaaaaaa-0000-0000-0000-000000000001' returning 1 $$, '42501', null, 'B cannot delete A dining tables');
-- spec 006 Q-X: the menu, the hours and the tenant row have no client write grant at all, so even B's owner gets a
-- permission error on its OWN rows (the definer functions are the only writers)
select throws_ok($$ update public.menu_categories set name = 'x' where tenant_id = 'aaaaaaaa-0000-0000-0000-000000000001' returning 1 $$, '42501', null, 'B cannot update A menu categories');
select throws_ok($$ delete from public.menu_categories where tenant_id = 'aaaaaaaa-0000-0000-0000-000000000001' returning 1 $$, '42501', null, 'B cannot delete A menu categories');
select throws_ok($$ update public.tenants set name = 'Stolen' where id = 'aaaaaaaa-0000-0000-0000-000000000001' returning 1 $$, '42501', null, 'B owner cannot rename tenant A');
select throws_ok($$ update public.tenants set name = 'Mine' where id = 'bbbbbbbb-0000-0000-0000-000000000001' returning 1 $$, '42501', null, 'nor its own tenant directly (manage_update_profile does it)');
select throws_ok($$ update public.tenants set timezone = 'UTC' where id = 'bbbbbbbb-0000-0000-0000-000000000001' returning 1 $$, '42501', null, 'nor its timezone (MG008 lives in the definer)');
select throws_ok($$ insert into public.menu_categories (tenant_id, name) values ('bbbbbbbb-0000-0000-0000-000000000001', 'Own') $$, '42501', null, 'nor insert a category of its own tenant');
select throws_ok($$ insert into public.opening_hours (tenant_id, weekday, opens_at, closes_at) values ('bbbbbbbb-0000-0000-0000-000000000001', 1, '10:00', '12:00') $$, '42501', null, 'nor hours');
select throws_ok($$ update public.opening_hours set opens_at = '09:00' $$, '42501', null, 'nor update hours');
select throws_ok($$ delete from public.opening_hours $$, '42501', null, 'nor delete them');
select throws_ok($$ delete from public.menu_items where tenant_id = 'bbbbbbbb-0000-0000-0000-000000000001' $$, '42501', null, 'nor delete its own items');
select throws_ok($$truncate public.areas$$, '42501', null, 'authenticated cannot truncate areas');
select throws_ok($$truncate public.tenant_members$$, '42501', null, 'authenticated cannot truncate tenant_members');
reset role;

-- waiter in A
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}', true);
select throws_ok($$insert into public.areas (tenant_id, name) values ('aaaaaaaa-0000-0000-0000-000000000001', 'W')$$, '42501', null, 'waiter cannot insert areas');
select throws_ok($$ update public.areas set name = 'W' returning 1 $$, '42501', null, 'waiter cannot update areas');
select throws_ok($$ delete from public.areas returning 1 $$, '42501', null, 'waiter cannot delete areas');
select throws_ok($$insert into public.dining_tables (tenant_id, area_id, label, seats) values ('aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000a1', 'W', 2)$$, '42501', null, 'waiter cannot insert dining tables');
select throws_ok($$ update public.dining_tables set label = 'W' returning 1 $$, '42501', null, 'waiter cannot update dining tables');
select throws_ok($$ delete from public.dining_tables returning 1 $$, '42501', null, 'waiter cannot delete dining tables');
reset role;

-- manager in A: immutable columns
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}', true);
select throws_ok($$update public.areas set tenant_id = 'bbbbbbbb-0000-0000-0000-000000000001'$$, '42501', null, 'tenant_id update denied on areas');
select throws_ok($$update public.dining_tables set tenant_id = 'bbbbbbbb-0000-0000-0000-000000000001'$$, '42501', null, 'tenant_id update denied on dining_tables');
select throws_ok($$update public.menu_categories set tenant_id = 'bbbbbbbb-0000-0000-0000-000000000001'$$, '42501', null, 'tenant_id update denied on menu_categories');
select throws_ok($$update public.menu_items set tenant_id = 'bbbbbbbb-0000-0000-0000-000000000001'$$, '42501', null, 'tenant_id update denied on menu_items');
select throws_ok($$update public.menu_items set id = gen_random_uuid()$$, '42501', null, 'id update denied on menu_items');
select throws_ok($$update public.dining_tables set area_id = 'bbbbbbbb-0000-0000-0000-0000000000a1'$$, '42501', null, 'cannot move a table into another tenant''s area (no update grant at all)');
select throws_ok($$update public.menu_items set category_id = gen_random_uuid()$$, '42501', null, 'cannot move an item to an unknown category (no update grant at all)');
select throws_ok($$insert into public.areas (tenant_id, name) values ('bbbbbbbb-0000-0000-0000-000000000001', 'x')$$, '42501', null, 'manager A cannot insert with tenant B id');
select is((select count(*)::int from information_schema.role_table_grants where table_schema = 'public' and grantee in ('anon','authenticated') and privilege_type in ('TRUNCATE','REFERENCES','TRIGGER')), 0, 'no TRUNCATE/REFERENCES/TRIGGER grants for clients');
select is((select count(*)::int from pg_default_acl d join pg_namespace n on n.oid = d.defaclnamespace where n.nspname = 'public' and d.defaclrole = 'postgres'::regrole and d.defaclobjtype = 'r' and d.defaclacl::text ~ '(anon|authenticated)='), 0, 'no default table privileges for clients (objects created by postgres)');
select throws_ok($$update public.menu_items set price_minor = 5000$$, '42501', null, 'manager has no direct update on price (manage_upsert_item)');
select throws_ok($$update public.menu_items set archived_at = now()$$, '42501', null, 'nor can archive an item directly');
select throws_ok($$update public.menu_categories set name = 'x'$$, '42501', null, 'nor rename a category');
select throws_ok($$insert into public.menu_items (tenant_id, category_id, name, price_minor) values ('aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000c1', 'x', 1)$$, '42501', null, 'nor insert an item');
select is((select count(*)::int from information_schema.role_table_grants where table_schema = 'public' and table_name in ('menu_categories', 'menu_items', 'opening_hours', 'areas', 'dining_tables', 'map_elements') and grantee in ('anon', 'authenticated') and privilege_type in ('INSERT', 'UPDATE', 'DELETE'))
        + (select count(*)::int from information_schema.column_privileges where table_schema = 'public' and table_name in ('menu_categories', 'menu_items', 'opening_hours', 'areas', 'dining_tables', 'map_elements', 'tenants') and grantee in ('anon', 'authenticated') and privilege_type in ('INSERT', 'UPDATE')), 0,
  'no table-level or column-level write grant on the menu, the hours, the floor or the tenant row, for anon or authenticated');
reset role;

select * from finish();
rollback;
