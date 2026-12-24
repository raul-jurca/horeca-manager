-- Spec 003 amendment 1 (S1): per-tenant order numbers and staff display names.
begin;
select plan(47);

-- ================================================================== fixtures
insert into auth.users (id, instance_id, aud, role, email) values
  ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'mgr-a@test.local'),
  ('00000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'waiter-a@test.local'),
  ('00000000-0000-0000-0000-0000000000a3', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', null),
  ('00000000-0000-0000-0000-0000000000a4', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', repeat('x', 80) || '@test.local'),
  ('00000000-0000-0000-0000-0000000000a5', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '@test.local'),
  ('00000000-0000-0000-0000-0000000000b2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'waiter-b@test.local');
insert into public.tenants (id, slug, name, plan_code) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'tenant-a', 'Tenant A', 'full'),
  ('bbbbbbbb-0000-0000-0000-000000000001', 'tenant-b', 'Tenant B', 'full');
insert into public.tenant_members (tenant_id, user_id, role, display_name) values
  ('aaaaaaaa-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1', 'manager', 'Ana Maria Pop');
insert into public.tenant_members (tenant_id, user_id, role) values
  ('aaaaaaaa-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a2', 'waiter'),
  ('aaaaaaaa-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a3', 'host'),
  ('aaaaaaaa-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a4', 'host'),
  ('aaaaaaaa-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a5', 'host'),
  ('bbbbbbbb-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000b2', 'waiter');
insert into public.areas (id, tenant_id, name) values
  ('aaaaaaaa-0000-0000-0000-0000000000a1', 'aaaaaaaa-0000-0000-0000-000000000001', 'Hall A'),
  ('bbbbbbbb-0000-0000-0000-0000000000a1', 'bbbbbbbb-0000-0000-0000-000000000001', 'Hall B');
insert into public.dining_tables (id, tenant_id, area_id, label, seats) values
  ('aaaaaaaa-0000-0000-0000-0000000000d1', 'aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000a1', 'T1', 4),
  ('aaaaaaaa-0000-0000-0000-0000000000d2', 'aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000a1', 'T2', 4),
  ('aaaaaaaa-0000-0000-0000-0000000000d3', 'aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000a1', 'T3', 4),
  ('aaaaaaaa-0000-0000-0000-0000000000d4', 'aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000a1', 'T4', 4),
  ('aaaaaaaa-0000-0000-0000-0000000000d5', 'aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000a1', 'T5', 4),
  ('bbbbbbbb-0000-0000-0000-0000000000d1', 'bbbbbbbb-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-0000000000a1', 'T1', 4),
  ('bbbbbbbb-0000-0000-0000-0000000000d2', 'bbbbbbbb-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-0000000000a1', 'T2', 4);

create function pg_temp.act(p_uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true),
         set_config('role', 'authenticated', true);
$$;
create function pg_temp.last_number(p_tenant uuid) returns int language sql as $$
  select last_number from private.order_counters where tenant_id = p_tenant;
$$;

-- ============================================================ display names
select is((select display_name from public.tenant_members where user_id = '00000000-0000-0000-0000-0000000000a1'), 'Ana Maria Pop', 'an explicit display name is kept');
select is((select display_name from public.tenant_members where user_id = '00000000-0000-0000-0000-0000000000a2'), 'waiter-a', 'a null display name comes from the email local part');
select is((select display_name from public.tenant_members where user_id = '00000000-0000-0000-0000-0000000000a3'), 'Member', 'a null email falls back to Member');
select is((select length(display_name) from public.tenant_members where user_id = '00000000-0000-0000-0000-0000000000a4'), 60, 'a long local part is cut to 60 characters');
select is((select display_name from public.tenant_members where user_id = '00000000-0000-0000-0000-0000000000a5'), 'Member', 'an empty local part falls back to Member');
select throws_ok($$update public.tenant_members set display_name = '   ' where user_id = '00000000-0000-0000-0000-0000000000a2'$$, '23514', null, 'a blank display name is rejected');
select throws_ok($$update public.tenant_members set display_name = ' padded ' where user_id = '00000000-0000-0000-0000-0000000000a2'$$, '23514', null, 'a display name with padding spaces is rejected');
select throws_ok($$update public.tenant_members set display_name = repeat('y', 61) where user_id = '00000000-0000-0000-0000-0000000000a2'$$, '23514', null, 'a display name over 60 characters is rejected');
select throws_ok($$update public.tenant_members set display_name = null where user_id = '00000000-0000-0000-0000-0000000000a2'$$, '23502', null, 'display_name cannot be set to null');

-- ============================================================ direct inserts
insert into public.orders (id, tenant_id, table_id, guest_count, opened_by) values
  ('aaaaaaaa-0000-0000-0000-0000000000f1', 'aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000d1', 2, '00000000-0000-0000-0000-0000000000a2');
insert into public.orders (id, tenant_id, table_id, guest_count, opened_by) values
  ('aaaaaaaa-0000-0000-0000-0000000000f2', 'aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000d2', 2, '00000000-0000-0000-0000-0000000000a2');
insert into public.orders (id, tenant_id, table_id, guest_count, opened_by) values
  ('bbbbbbbb-0000-0000-0000-0000000000f1', 'bbbbbbbb-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-0000000000d1', 2, '00000000-0000-0000-0000-0000000000b2');
select is((select number from public.orders where id = 'aaaaaaaa-0000-0000-0000-0000000000f1'), 1, 'the first direct insert of tenant A gets #1');
select is((select number from public.orders where id = 'aaaaaaaa-0000-0000-0000-0000000000f2'), 2, 'the second gets #2');
select is((select number from public.orders where id = 'bbbbbbbb-0000-0000-0000-0000000000f1'), 1, 'tenant B counts on its own: #1');
select is(pg_temp.last_number('aaaaaaaa-0000-0000-0000-000000000001'), 2, 'counter A is 2');
select is(pg_temp.last_number('bbbbbbbb-0000-0000-0000-000000000001'), 1, 'counter B is 1');

-- ============================================================== via function
reset role; select pg_temp.act('00000000-0000-0000-0000-0000000000a2');
select is((select number from public.pos_open_order('aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000d3')), 3, 'pos_open_order assigns the next number: #3');
create temp table first_open as select id, number from public.pos_open_order('aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000d3');
grant select on first_open to public;
-- Sequential here (pgTAP has one session); real two-session concurrency was checked by hand with psql.
select is((select count(*)::int from first_open f join public.pos_open_order('aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000d3') o using (id, number)), 1, 'a second open of the same table returns the same order and number (sequential)');
reset role;
select is(pg_temp.last_number('aaaaaaaa-0000-0000-0000-000000000001'), 3, 'an idempotent open does not use up a number');
select is((select count(*)::int from public.orders where table_id = 'aaaaaaaa-0000-0000-0000-0000000000d3'), 1, 'only one order exists on the table');

-- ======================================================= explicit number moves on
insert into public.orders (id, tenant_id, table_id, guest_count, opened_by, number) values
  ('aaaaaaaa-0000-0000-0000-0000000000f4', 'aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000d4', 2, '00000000-0000-0000-0000-0000000000a2', 57);
select is(pg_temp.last_number('aaaaaaaa-0000-0000-0000-000000000001'), 57, 'an explicit #57 moves the counter to 57');
select pg_temp.act('00000000-0000-0000-0000-0000000000a2');
select is((select number from public.pos_open_order('aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000d5')), 58, 'after an explicit #57, pos_open_order returns #58');
reset role;
insert into public.orders (tenant_id, table_id, status, closed_at, guest_count, opened_by, number) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000d1', 'closed', now(), 2, '00000000-0000-0000-0000-0000000000a2', 10);
select is(pg_temp.last_number('aaaaaaaa-0000-0000-0000-000000000001'), 58, 'an explicit number below the counter does not move it back');
select throws_ok($$insert into public.orders (tenant_id, table_id, status, closed_at, guest_count, opened_by, number) values ('aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000d1', 'closed', now(), 2, '00000000-0000-0000-0000-0000000000a2', 57)$$, '23505', null, 'a number is unique per tenant');
select lives_ok($$insert into public.orders (tenant_id, table_id, status, closed_at, guest_count, opened_by, number) values ('bbbbbbbb-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-0000000000d1', 'closed', now(), 2, '00000000-0000-0000-0000-0000000000b2', 57)$$, 'the same number may exist in another tenant');
select throws_ok($$update public.orders set number = 0 where id = 'aaaaaaaa-0000-0000-0000-0000000000f1'$$, '23514', null, 'a number below 1 is rejected');

-- ====================================================== no reuse after a cancel
select pg_temp.act('00000000-0000-0000-0000-0000000000a2');
select lives_ok($$select public.pos_cancel_order('aaaaaaaa-0000-0000-0000-000000000001', (select id from public.orders where number = 58 and tenant_id = 'aaaaaaaa-0000-0000-0000-000000000001'), 1)$$, 'order #58 is cancelled');
select is((select number from public.pos_open_order('aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000d5')), 59, 'a cancelled number is not reused: the next open is #59');
reset role;
select is((select count(*)::int from public.orders where tenant_id = 'aaaaaaaa-0000-0000-0000-000000000001' and number = 58 and status = 'cancelled'), 1, 'cancelled #58 still exists');

-- ====================================================================== tenants
select pg_temp.act('00000000-0000-0000-0000-0000000000b2');
select is((select number from public.pos_open_order('bbbbbbbb-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-0000000000d2')), 58, 'tenant B continues from its own counter (57 explicit -> #58)');
reset role;
select is(pg_temp.last_number('aaaaaaaa-0000-0000-0000-000000000001'), 59, 'counter A is 59');
select is(pg_temp.last_number('bbbbbbbb-0000-0000-0000-000000000001'), 58, 'counter B is 58');

-- ================================================================== broadcast
select cmp_ok((select count(*)::int from realtime.messages where event = 'orders.insert' and payload ->> 'number' = '59'), '>', 0, 'the orders broadcast carries number');
select is((select count(*)::int from realtime.messages where payload ? 'display_name' or payload ? 'opened_by'), 0, 'no broadcast carries names or the opener');

-- =================================================== isolation and privileges
select pg_temp.act('00000000-0000-0000-0000-0000000000b2');
select is((select count(*)::int from public.orders where tenant_id = 'aaaaaaaa-0000-0000-0000-000000000001'), 0, 'a member of B reads no order number of A');
select is((select count(*)::int from public.tenant_members where tenant_id = 'aaaaaaaa-0000-0000-0000-000000000001'), 0, 'a member of B reads no display name of A');
select is((select count(*)::int from public.tenant_members where tenant_id = 'bbbbbbbb-0000-0000-0000-000000000001'), 1, 'a member of B reads B''s display name');
select throws_ok($$select * from private.order_counters$$, '42501', null, 'authenticated cannot read order_counters');
select throws_ok($$insert into private.order_counters (tenant_id, last_number) values ('bbbbbbbb-0000-0000-0000-000000000001', 0)$$, '42501', null, 'authenticated cannot write order_counters');
select throws_ok($$update public.tenant_members set display_name = 'Hacker' where tenant_id = 'bbbbbbbb-0000-0000-0000-000000000001'$$, '42501', null, 'a client cannot update display_name');
select throws_ok($$insert into public.tenant_members (tenant_id, user_id, role, display_name) values ('bbbbbbbb-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000b2', 'owner', 'x')$$, '42501', null, 'a client cannot insert members');
select throws_ok($$update public.orders set number = 999 where tenant_id = 'bbbbbbbb-0000-0000-0000-000000000001'$$, '42501', null, 'a client cannot update order numbers');
select throws_ok($$insert into public.orders (tenant_id, table_id, guest_count, opened_by) values ('bbbbbbbb-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-0000000000d1', 2, '00000000-0000-0000-0000-0000000000b2')$$, '42501', null, 'a client cannot insert orders directly');
select throws_ok($$select public.pos_open_order('aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000d1')$$, '42501', null, 'B cannot open an order in A');
reset role;
select is(pg_temp.last_number('aaaaaaaa-0000-0000-0000-000000000001'), 59, 'A''s counter is untouched by B''s attempts');

set local role anon;
select throws_ok($$select display_name from public.tenant_members$$, '42501', null, 'anon cannot read display names');
select throws_ok($$select number from public.orders$$, '42501', null, 'anon cannot read order numbers');
select throws_ok($$select * from private.order_counters$$, '42501', null, 'anon cannot read order_counters');
reset role;
select is((select count(*)::int from pg_proc p where p.pronamespace = 'private'::regnamespace and p.proname in ('orders_assign_number', 'tenant_members_default_display_name', 'default_display_name') and has_function_privilege('authenticated', p.oid, 'execute')), 0, 'the new private functions are not executable by clients');

select * from finish();
rollback;
