begin;
select plan(27);

insert into auth.users (id, instance_id, aud, role, email) values
  ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'mgr-a@test.local'),
  ('00000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'waiter-a@test.local'),
  ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'mgr-b@test.local');
insert into public.tenants (id, slug, name, description, address, phone, og_image_url) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'tenant-a', 'Tenant A', 'Desc A', 'Str. A 1', '+40 21 555 0001', 'https://example.com/a.jpg'),
  ('bbbbbbbb-0000-0000-0000-000000000001', 'tenant-b', 'Tenant B', null, null, null, null);
insert into public.tenant_members (tenant_id, user_id, role) values
  ('aaaaaaaa-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1', 'manager'),
  ('aaaaaaaa-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a2', 'waiter'),
  ('bbbbbbbb-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000b1', 'manager');
-- live manage sessions for the fixture members (issue #167): JWT session id md5(user id) as in the claims below
insert into auth.sessions (id, user_id)
select distinct md5(user_id::text)::uuid, user_id from public.tenant_members;
insert into private.manage_sessions (user_id, tenant_id, session_id)
select user_id, tenant_id, md5(user_id::text)::uuid from public.tenant_members;
insert into public.opening_hours (id, tenant_id, weekday, opens_at, closes_at) values
  ('aaaaaaaa-0000-0000-0000-0000000000f1', 'aaaaaaaa-0000-0000-0000-000000000001', 4, '12:00', '01:00');
insert into public.menu_categories (id, tenant_id, name) values
  ('aaaaaaaa-0000-0000-0000-0000000000c1', 'aaaaaaaa-0000-0000-0000-000000000001', 'Mains A');
insert into public.menu_items (id, tenant_id, category_id, name, price_minor, allergens, dietary) values
  ('aaaaaaaa-0000-0000-0000-0000000000e1', 'aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000c1', 'Schnitzel', 4500, '{gluten,eggs}', '{}');

select ok((select relrowsecurity from pg_class where oid = 'public.opening_hours'::regclass), 'RLS enabled on opening_hours');

-- anonymous
set local role anon;
select is((select count(*)::int from public.opening_hours where tenant_id = 'aaaaaaaa-0000-0000-0000-000000000001' and weekday = 4), 1, 'anon reads opening hours');
select is((select description from public.tenants where slug = 'tenant-a'), 'Desc A', 'anon reads tenant description');
select is((select og_image_url from public.tenants where slug = 'tenant-a'), 'https://example.com/a.jpg', 'anon reads og_image_url');
select is((select phone from public.tenants where slug = 'tenant-a'), '+40 21 555 0001', 'anon reads phone and address');
select is((select allergens from public.menu_items where id = 'aaaaaaaa-0000-0000-0000-0000000000e1'), '{gluten,eggs}'::text[], 'anon reads allergens');
select throws_ok($$insert into public.opening_hours (tenant_id, weekday, opens_at, closes_at) values ('aaaaaaaa-0000-0000-0000-000000000001', 1, '10:00', '20:00')$$, '42501', null, 'anon cannot insert opening hours');
select throws_ok($$update public.opening_hours set opens_at = '08:00'$$, '42501', null, 'anon cannot update opening hours');
select throws_ok($$delete from public.opening_hours$$, '42501', null, 'anon cannot delete opening hours');
reset role;

-- manager of B (other tenant)
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b1","role":"authenticated","session_id":"e8235584-3523-8e6e-2681-3b0e4d74b0de"}', true);
select throws_ok($$insert into public.opening_hours (tenant_id, weekday, opens_at, closes_at) values ('aaaaaaaa-0000-0000-0000-000000000001', 1, '10:00', '20:00')$$, '42501', null, 'manager B cannot insert into A');
select throws_ok($$update public.opening_hours set opens_at = '08:00' returning 1$$, '42501', null, 'manager B cannot update A hours (spec 006 Q-X: no direct writes)');
select throws_ok($$delete from public.opening_hours returning 1$$, '42501', null, 'manager B cannot delete A hours');
reset role;

-- waiter of A
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated","session_id":"1e80c917-f245-2aa9-e660-5bf9756ddea8"}', true);
select throws_ok($$insert into public.opening_hours (tenant_id, weekday, opens_at, closes_at) values ('aaaaaaaa-0000-0000-0000-000000000001', 1, '10:00', '20:00')$$, '42501', null, 'waiter A cannot insert hours');
select throws_ok($$update public.opening_hours set opens_at = '08:00' returning 1$$, '42501', null, 'waiter A cannot update hours');
select throws_ok($$delete from public.opening_hours returning 1$$, '42501', null, 'waiter A cannot delete hours');
reset role;

-- manager of A
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated","session_id":"550b6bac-7332-f622-adc4-6cd9fa67f8f4"}', true);
select throws_ok($$insert into public.opening_hours (tenant_id, weekday, opens_at, closes_at) values ('aaaaaaaa-0000-0000-0000-000000000001', 1, '10:00', '20:00')$$, '42501', null, 'manager A cannot insert hours directly (spec 006 Q-X): manage_replace_hours is the only writer');
select lives_ok($$select public.manage_replace_hours('aaaaaaaa-0000-0000-0000-000000000001', '[{"weekday":4,"opens_at":"12:00","closes_at":"01:00"},{"weekday":1,"opens_at":"10:00","closes_at":"20:00"}]')$$, 'manager A replaces the week');
select results_eq($$select closes_at from public.opening_hours where weekday = 1 and tenant_id = 'aaaaaaaa-0000-0000-0000-000000000001'$$, $$values ('20:00'::time)$$, 'and the new row is there');
select throws_ok($$update public.opening_hours set tenant_id = 'bbbbbbbb-0000-0000-0000-000000000001'$$, '42501', null, 'tenant_id is immutable (and nothing is writable)');
reset role;
-- the table constraints still hold for any writer (as postgres, the seed and the fixtures)
select throws_ok($$insert into public.opening_hours (tenant_id, weekday, opens_at, closes_at) values ('aaaaaaaa-0000-0000-0000-000000000001', 7, '10:00', '20:00')$$, '23514', null, 'weekday out of range rejected');
select throws_ok($$insert into public.opening_hours (tenant_id, weekday, opens_at, closes_at) values ('aaaaaaaa-0000-0000-0000-000000000001', 2, '10:00', '10:00')$$, '23514', null, 'empty period rejected');
select throws_ok($$insert into public.opening_hours (tenant_id, weekday, opens_at, closes_at) values ('aaaaaaaa-0000-0000-0000-000000000001', 2, '10:00', '24:00')$$, '23514', null, '24:00 rejected');
select throws_ok($$update public.menu_items set allergens = '{gluten,kryptonite}'$$, '23514', null, 'invalid allergen rejected');
select throws_ok($$update public.menu_items set dietary = '{keto}'$$, '23514', null, 'invalid dietary code rejected');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated","session_id":"550b6bac-7332-f622-adc4-6cd9fa67f8f4"}', true);
select is((select count(*)::int from public.manage_replace_hours('aaaaaaaa-0000-0000-0000-000000000001', '[]')), 0, 'manager A clears the hours (a week of "Closed")');
reset role;

-- profile constraints (as postgres)
select throws_ok($$update public.tenants set phone = 'call me' where slug = 'tenant-a'$$, '23514', null, 'invalid phone rejected');
select throws_ok($$update public.tenants set og_image_url = 'javascript:alert(1)' where slug = 'tenant-a'$$, '23514', null, 'non-http og_image_url rejected');

select * from finish();
rollback;
