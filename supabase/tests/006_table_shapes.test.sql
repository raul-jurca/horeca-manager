begin;
select plan(42);

-- ================================================================== fixtures
insert into auth.users (id, instance_id, aud, role, email) values
  ('00000000-0000-0000-0000-0000000006a1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'mgr-a@t6.local'),
  ('00000000-0000-0000-0000-0000000006a2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'waiter-a@t6.local'),
  ('00000000-0000-0000-0000-0000000006b1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'mgr-b@t6.local');
insert into public.tenants (id, slug, name) values
  ('aaaaaaaa-0000-0000-0000-000000000006', 'tenant-a6', 'Tenant A6'),
  ('bbbbbbbb-0000-0000-0000-000000000006', 'tenant-b6', 'Tenant B6');
insert into public.tenant_members (tenant_id, user_id, role) values
  ('aaaaaaaa-0000-0000-0000-000000000006', '00000000-0000-0000-0000-0000000006a1', 'manager'),
  ('aaaaaaaa-0000-0000-0000-000000000006', '00000000-0000-0000-0000-0000000006a2', 'waiter'),
  ('bbbbbbbb-0000-0000-0000-000000000006', '00000000-0000-0000-0000-0000000006b1', 'manager');
insert into public.areas (id, tenant_id, name) values
  ('aaaaaaaa-0000-0000-0000-0000000006a1', 'aaaaaaaa-0000-0000-0000-000000000006', 'Hall A'),
  ('bbbbbbbb-0000-0000-0000-0000000006a1', 'bbbbbbbb-0000-0000-0000-000000000006', 'Hall B');
insert into public.dining_tables (id, tenant_id, area_id, label, seats) values
  ('aaaaaaaa-0000-0000-0000-0000000006d1', 'aaaaaaaa-0000-0000-0000-000000000006', 'aaaaaaaa-0000-0000-0000-0000000006a1', 'T1', 4);
insert into public.map_elements (id, tenant_id, area_id, kind, pos_x, pos_y, width, height, label) values
  ('aaaaaaaa-0000-0000-0000-0000000006e1', 'aaaaaaaa-0000-0000-0000-000000000006', 'aaaaaaaa-0000-0000-0000-0000000006a1', 'bar', 0, 0, 4, 1, 'Bar'),
  ('bbbbbbbb-0000-0000-0000-0000000006e1', 'bbbbbbbb-0000-0000-0000-000000000006', 'bbbbbbbb-0000-0000-0000-0000000006a1', 'wall', 0, 0, 4, 1, null);

create function pg_temp.act(p_uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true),
         set_config('role', 'authenticated', true);
$$;

-- ====================================================== defaults on new columns
select is((select row(shape, width, height)::text from public.dining_tables where id = 'aaaaaaaa-0000-0000-0000-0000000006d1'),
  '(square,2,2)', 'a plain table defaults to a 2x2 square');
select is((select row(grid_width, grid_height)::text from public.areas where id = 'aaaaaaaa-0000-0000-0000-0000000006a1'),
  '(20,14)', 'an area defaults to a 20x14 canvas');

-- ========================================================== shape and size checks
select lives_ok($$update public.dining_tables set shape = 'rectangle', width = 3, height = 2 where id = 'aaaaaaaa-0000-0000-0000-0000000006d1'$$, 'rectangle 3x2 is valid');
select throws_ok($$update public.dining_tables set shape = 'square', width = 3, height = 2 where id = 'aaaaaaaa-0000-0000-0000-0000000006d1'$$,
  '23514', null, 'a square with width <> height is rejected');
select throws_ok($$update public.dining_tables set shape = 'stool', width = 2, height = 1, seats = 1 where id = 'aaaaaaaa-0000-0000-0000-0000000006d1'$$,
  '23514', null, 'a stool of 2x1 is rejected');
select throws_ok($$update public.dining_tables set shape = 'stool', width = 1, height = 1, seats = 2 where id = 'aaaaaaaa-0000-0000-0000-0000000006d1'$$,
  '23514', null, 'a stool with 2 seats is rejected');
select lives_ok($$update public.dining_tables set shape = 'stool', width = 1, height = 1, seats = 1 where id = 'aaaaaaaa-0000-0000-0000-0000000006d1'$$, 'a 1x1 stool with 1 seat is valid');
select throws_ok($$update public.dining_tables set shape = 'round' where id = 'aaaaaaaa-0000-0000-0000-0000000006d1'$$, '23514', null, 'unknown shape rejected');
select throws_ok($$update public.dining_tables set shape = 'rectangle', width = 21, height = 2 where id = 'aaaaaaaa-0000-0000-0000-0000000006d1'$$, '23514', null, 'width above 20 rejected');
select throws_ok($$update public.dining_tables set shape = 'rectangle', width = 2, height = 0 where id = 'aaaaaaaa-0000-0000-0000-0000000006d1'$$, '23514', null, 'height 0 rejected');
select throws_ok($$update public.areas set grid_width = 3 where id = 'aaaaaaaa-0000-0000-0000-0000000006a1'$$, '23514', null, 'grid_width below 4 rejected');
select throws_ok($$update public.areas set grid_height = 201 where id = 'aaaaaaaa-0000-0000-0000-0000000006a1'$$, '23514', null, 'grid_height above 200 rejected');
select lives_ok($$update public.dining_tables set shape = 'square', width = 2, height = 2, seats = 4 where id = 'aaaaaaaa-0000-0000-0000-0000000006d1'$$, 'restore the square');

-- map_elements checks
select throws_ok($$insert into public.map_elements (tenant_id, area_id, kind, pos_x, pos_y, width, height)
  values ('aaaaaaaa-0000-0000-0000-000000000006', 'aaaaaaaa-0000-0000-0000-0000000006a1', 'door', 0, 0, 1, 1)$$, '23514', null, 'unknown kind rejected');
select throws_ok($$insert into public.map_elements (tenant_id, area_id, kind, pos_x, pos_y, width, height)
  values ('aaaaaaaa-0000-0000-0000-000000000006', 'aaaaaaaa-0000-0000-0000-0000000006a1', 'wall', -1, 0, 1, 1)$$, '23514', null, 'negative position rejected');
select throws_ok($$insert into public.map_elements (tenant_id, area_id, kind, pos_x, pos_y, width, height)
  values ('aaaaaaaa-0000-0000-0000-000000000006', 'aaaaaaaa-0000-0000-0000-0000000006a1', 'wall', 0, 0, 0, 1)$$, '23514', null, 'zero width rejected');
select throws_ok($$insert into public.map_elements (tenant_id, area_id, kind, pos_x, pos_y, width, height, label)
  values ('aaaaaaaa-0000-0000-0000-000000000006', 'aaaaaaaa-0000-0000-0000-0000000006a1', 'bar', 0, 0, 1, 1, '')$$, '23514', null, 'empty label rejected');
select throws_ok($$insert into public.map_elements (tenant_id, area_id, kind, pos_x, pos_y, width, height)
  values ('aaaaaaaa-0000-0000-0000-000000000006', 'bbbbbbbb-0000-0000-0000-0000000006a1', 'wall', 0, 0, 1, 1)$$, '23503', null, 'element cannot point at another tenant''s area');

-- ================================================================ isolation, reads
set local role anon;
select throws_ok($$select * from public.map_elements$$, '42501', null, 'anon cannot read map elements');
reset role;

select pg_temp.act('00000000-0000-0000-0000-0000000006a2');
select is((select count(*)::int from public.map_elements), 1, 'waiter A reads own tenant elements only');
select is((select count(*)::int from public.map_elements where tenant_id = 'bbbbbbbb-0000-0000-0000-000000000006'), 0, 'waiter A cannot read tenant B elements');
reset role;
select pg_temp.act('00000000-0000-0000-0000-0000000006b1');
select is((select count(*)::int from public.map_elements where tenant_id = 'aaaaaaaa-0000-0000-0000-000000000006'), 0, 'manager B cannot read tenant A elements');
select is((select count(*)::int from public.map_elements), 1, 'manager B reads own element');
reset role;

-- ============================================================= no client writes
select table_privs_are('public', 'map_elements', 'authenticated', array['SELECT'], 'authenticated holds select only on map_elements');
select table_privs_are('public', 'map_elements', 'anon', array[]::text[], 'anon holds no privilege on map_elements');
select pg_temp.act('00000000-0000-0000-0000-0000000006a1');
select throws_ok($$insert into public.map_elements (tenant_id, area_id, kind, pos_x, pos_y, width, height)
  values ('aaaaaaaa-0000-0000-0000-000000000006', 'aaaaaaaa-0000-0000-0000-0000000006a1', 'wall', 0, 0, 1, 1)$$, '42501', null, 'manager cannot insert map elements');
select throws_ok($$update public.map_elements set label = 'x' where id = 'aaaaaaaa-0000-0000-0000-0000000006e1'$$, '42501', null, 'manager cannot update map elements');
select throws_ok($$delete from public.map_elements where id = 'aaaaaaaa-0000-0000-0000-0000000006e1'$$, '42501', null, 'manager cannot delete map elements');
select throws_ok($$update public.dining_tables set shape = 'rectangle' where id = 'aaaaaaaa-0000-0000-0000-0000000006d1'$$, '42501', null, 'manager cannot update shape');
select throws_ok($$update public.dining_tables set width = 3, height = 3 where id = 'aaaaaaaa-0000-0000-0000-0000000006d1'$$, '42501', null, 'manager cannot update width/height');
select throws_ok($$update public.areas set grid_width = 10 where id = 'aaaaaaaa-0000-0000-0000-0000000006a1'$$, '42501', null, 'manager cannot update grid_width');
select throws_ok($$update public.areas set grid_height = 10 where id = 'aaaaaaaa-0000-0000-0000-0000000006a1'$$, '42501', null, 'manager cannot update grid_height');
select throws_ok($$insert into public.dining_tables (tenant_id, area_id, label, seats, shape) values ('aaaaaaaa-0000-0000-0000-000000000006', 'aaaaaaaa-0000-0000-0000-0000000006a1', 'X', 1, 'stool')$$, '42501', null, 'manager cannot insert a table with a shape');
select throws_ok($$insert into public.areas (tenant_id, name, grid_width) values ('aaaaaaaa-0000-0000-0000-000000000006', 'X', 10)$$, '42501', null, 'manager cannot insert an area with a canvas size');
select throws_ok($$update public.dining_tables set label = 'T1b', seats = 5 where id = 'aaaaaaaa-0000-0000-0000-0000000006d1'$$, '42501', null, 'nor the old columns (spec 006 Q-X: manage_upsert_table is the only writer)');
reset role;

-- ====================================================== seeded layout fits (demo data)
-- Seed rows have fixed ids starting with d0000000 / e0000000 (tables / elements); the fixtures above are excluded.
select is((select count(*)::int from public.dining_tables t join public.areas a on a.tenant_id = t.tenant_id and a.id = t.area_id
  where t.id::text like 'd0000000-%' and (t.pos_x < 0 or t.pos_y < 0 or t.pos_x + t.width > a.grid_width or t.pos_y + t.height > a.grid_height)),
  0, 'every seeded table fits inside its area canvas');
select is((select count(*)::int from public.map_elements e join public.areas a on a.tenant_id = e.tenant_id and a.id = e.area_id
  where e.id::text like 'e0000000-%' and (e.pos_x + e.width > a.grid_width or e.pos_y + e.height > a.grid_height)),
  0, 'every seeded map element fits inside its area canvas');
select is((select count(*)::int from public.dining_tables p join public.dining_tables q
    on p.tenant_id = q.tenant_id and p.area_id = q.area_id and p.id < q.id
  where p.id::text like 'd0000000-%' and q.id::text like 'd0000000-%'
    and p.pos_x < q.pos_x + q.width and q.pos_x < p.pos_x + p.width
    and p.pos_y < q.pos_y + q.height and q.pos_y < p.pos_y + p.height),
  0, 'no two seeded tables in one area overlap');
select is((select count(*)::int from public.dining_tables t join public.map_elements e
    on e.tenant_id = t.tenant_id and e.area_id = t.area_id
  where t.id::text like 'd0000000-%' and e.id::text like 'e0000000-%'
    and t.pos_x < e.pos_x + e.width and e.pos_x < t.pos_x + t.width
    and t.pos_y < e.pos_y + e.height and e.pos_y < t.pos_y + t.height),
  0, 'no seeded table or stool overlaps a map element');
select is((select count(*)::int from (
    select tenant_id from public.dining_tables where id::text like 'd0000000-%' and area_id::text not like '%-000000000003'
    group by tenant_id
    having count(*) filter (where shape = 'square') >= 1 and count(*) filter (where shape = 'rectangle') >= 1
      and count(*) filter (where shape = 'stool') between 4 and 6) x), 2,
  'each seeded tenant has a square, a rectangle and 4-6 bar stools');
select is((select count(*)::int from (
    select tenant_id from public.map_elements where id::text like 'e0000000-%'
    group by tenant_id
    having count(*) filter (where kind = 'bar') >= 1 and count(*) filter (where kind = 'wall') >= 1
      and count(*) filter (where kind = 'entrance') >= 1) x), 2,
  'each seeded tenant has a bar, walls and an entrance');
select cmp_ok((select count(*)::int from public.dining_tables where id::text like 'd0000000-%' and shape = 'rectangle'), '>=', 2, 'seed has rectangles');

select * from finish();
rollback;
