begin;
select plan(122);

-- ================================================================== fixtures
-- Runs as postgres. demo = a demo tenant, real = a normal tenant (both Full), mnu = Menu plan,
-- kdso = a test plan with kds only, poso = a test plan with pos only.
insert into auth.users (id, instance_id, aud, role, email) values
  ('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'waiter-demo@test.local'),
  ('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'waiter-real@test.local'),
  ('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'owner-menu@test.local'),
  ('00000000-0000-0000-0000-0000000000f2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'waiter-menu@test.local'),
  ('00000000-0000-0000-0000-0000000000f3', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'waiter-kdso@test.local'),
  ('00000000-0000-0000-0000-0000000000f4', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'waiter-poso@test.local'),
  ('00000000-0000-0000-0000-0000000000f9', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'outsider@test.local');
update auth.users set encrypted_password = 'not-a-hash' where email like '%@test.local';

insert into public.plans (code, name, sort_order) values ('kdso', 'KDS only (test)', 90), ('poso', 'POS only (test)', 91);
insert into public.plan_features (plan_code, feature) values ('kdso', 'kds'), ('poso', 'pos');

insert into public.tenants (id, slug, name, is_demo, plan_code) values
  ('dddddddd-0000-0000-0000-000000000001', 'demo-t', 'Demo T', true, 'full'),
  ('eeeeeeee-0000-0000-0000-000000000001', 'real-t', 'Real T', false, 'full'),
  ('f0f0f0f0-0000-0000-0000-000000000001', 'menu-t', 'Menu T', false, 'menu'),
  ('f1f1f1f1-0000-0000-0000-000000000001', 'kdso-t', 'Kds only T', false, 'kdso'),
  ('f2f2f2f2-0000-0000-0000-000000000001', 'poso-t', 'Pos only T', false, 'poso');
insert into public.tenant_members (tenant_id, user_id, role) values
  ('dddddddd-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000d1', 'waiter'),
  ('eeeeeeee-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000e1', 'waiter'),
  ('f0f0f0f0-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000f1', 'owner'),
  ('f0f0f0f0-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000f2', 'waiter'),
  ('f1f1f1f1-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000f3', 'waiter'),
  ('f2f2f2f2-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000f4', 'waiter');

-- one area, table, category, item, order, sent kitchen line and payment per tenant
insert into public.areas (id, tenant_id, name)
select ('a0000000-0000-0000-0000-00000000000' || n)::uuid, t.id, 'Hall'
from (values (1, 'dddddddd-0000-0000-0000-000000000001'::uuid), (2, 'eeeeeeee-0000-0000-0000-000000000001'),
  (3, 'f0f0f0f0-0000-0000-0000-000000000001'), (4, 'f1f1f1f1-0000-0000-0000-000000000001'), (5, 'f2f2f2f2-0000-0000-0000-000000000001')) as t(n, id);
insert into public.dining_tables (id, tenant_id, area_id, label, seats)
select ('d0000000-0000-0000-0000-00000000000' || n)::uuid, t.id, ('a0000000-0000-0000-0000-00000000000' || n)::uuid, 'T1', 4
from (values (1, 'dddddddd-0000-0000-0000-000000000001'::uuid), (2, 'eeeeeeee-0000-0000-0000-000000000001'),
  (3, 'f0f0f0f0-0000-0000-0000-000000000001'), (4, 'f1f1f1f1-0000-0000-0000-000000000001'), (5, 'f2f2f2f2-0000-0000-0000-000000000001')) as t(n, id);
insert into public.menu_categories (id, tenant_id, name)
select ('c0000000-0000-0000-0000-00000000000' || n)::uuid, t.id, 'Mains'
from (values (1, 'dddddddd-0000-0000-0000-000000000001'::uuid), (2, 'eeeeeeee-0000-0000-0000-000000000001'),
  (3, 'f0f0f0f0-0000-0000-0000-000000000001')) as t(n, id);
insert into public.menu_items (id, tenant_id, category_id, name, price_minor, available)
select ('e0000000-0000-0000-0000-00000000000' || n)::uuid, t.id, ('c0000000-0000-0000-0000-00000000000' || n)::uuid, 'Dish', 1000, false
from (values (1, 'dddddddd-0000-0000-0000-000000000001'::uuid), (2, 'eeeeeeee-0000-0000-0000-000000000001'),
  (3, 'f0f0f0f0-0000-0000-0000-000000000001')) as t(n, id);
insert into public.orders (id, tenant_id, table_id, guest_count, opened_by)
select ('f0000000-0000-0000-0000-00000000000' || n)::uuid, t.id, ('d0000000-0000-0000-0000-00000000000' || n)::uuid, 2, '00000000-0000-0000-0000-0000000000f2'
from (values (1, 'dddddddd-0000-0000-0000-000000000001'::uuid), (2, 'eeeeeeee-0000-0000-0000-000000000001'),
  (3, 'f0f0f0f0-0000-0000-0000-000000000001'), (4, 'f1f1f1f1-0000-0000-0000-000000000001'), (5, 'f2f2f2f2-0000-0000-0000-000000000001')) as t(n, id);
insert into public.order_lines (id, tenant_id, order_id, name, unit_price_minor, currency, station, quantity, status, send_batch, client_key, sent_at)
select ('f5000000-0000-0000-0000-00000000000' || n)::uuid, t.id, ('f0000000-0000-0000-0000-00000000000' || n)::uuid, 'Dish', 1000, 'RON', 'kitchen', 1, 'sent', 1,
  ('f6000000-0000-0000-0000-00000000000' || n)::uuid, now()
from (values (1, 'dddddddd-0000-0000-0000-000000000001'::uuid), (2, 'eeeeeeee-0000-0000-0000-000000000001'),
  (3, 'f0f0f0f0-0000-0000-0000-000000000001'), (4, 'f1f1f1f1-0000-0000-0000-000000000001'), (5, 'f2f2f2f2-0000-0000-0000-000000000001')) as t(n, id);
insert into public.payments (id, tenant_id, order_id, amount_minor, method, client_key, created_by)
select ('f7000000-0000-0000-0000-00000000000' || n)::uuid, t.id, ('f0000000-0000-0000-0000-00000000000' || n)::uuid, 500, 'cash',
  ('f8000000-0000-0000-0000-00000000000' || n)::uuid, '00000000-0000-0000-0000-0000000000f2'
from (values (1, 'dddddddd-0000-0000-0000-000000000001'::uuid), (2, 'eeeeeeee-0000-0000-0000-000000000001'),
  (3, 'f0f0f0f0-0000-0000-0000-000000000001'), (4, 'f1f1f1f1-0000-0000-0000-000000000001'), (5, 'f2f2f2f2-0000-0000-0000-000000000001')) as t(n, id);

create function pg_temp.act(p_uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true),
         set_config('role', 'authenticated', true);
$$;

-- ============================================================ reference data
select is((select count(*)::int from public.plans where code in ('menu', 'service', 'full')), 3, 'plans menu, service and full exist');
select results_eq($$select plan_code, count(*)::int from public.plan_features where plan_code in ('menu', 'service', 'full') group by 1 order by 1$$,
  $$values ('full', 12), ('menu', 2), ('service', 7)$$, 'plan_features: full 12 features, menu 2, service 7');
select results_eq($$select p, array_agg(f order by f) from (select plan_code p, feature f from public.plan_features where plan_code = 'menu') x group by p$$,
  $$values ('menu', array['menu_admin', 'public_page'])$$, 'menu has public_page and menu_admin only');
select is((select count(*)::int from public.plan_features where plan_code = 'service' and feature in ('pos', 'kds', 'tables_admin', 'stats_basic', 'pos_extras', 'public_page', 'menu_admin')), 7, 'service has the seven service features');
select results_eq($$select plan_code, max_staff, max_areas from public.plan_features where feature = 'public_page' and plan_code in ('menu', 'service', 'full') order by plan_code$$,
  $$values ('full', null::int, null::int), ('menu', 3, 1), ('service', 15, 3)$$, 'limits are 3/1, 15/3 and unlimited');
select is(private.tenant_limit('f0f0f0f0-0000-0000-0000-000000000001', 'max_staff'), 3, 'tenant_limit max_staff of a Menu tenant is 3');
select is(private.tenant_limit('f0f0f0f0-0000-0000-0000-000000000001', 'max_areas'), 1, 'tenant_limit max_areas of a Menu tenant is 1');
select is(private.tenant_limit('eeeeeeee-0000-0000-0000-000000000001', 'max_staff'), null, 'tenant_limit of a Full tenant is null (unlimited)');
select throws_ok($$select private.tenant_limit('f0f0f0f0-0000-0000-0000-000000000001', 'max_tables')$$, '22023', 'invalid_input', 'an unknown limit name raises, never "unlimited"');
select is(private.tenant_has_feature('f0f0f0f0-0000-0000-0000-000000000001', 'pos'), false, 'a Menu tenant lacks pos');
select is(private.tenant_has_feature('f0f0f0f0-0000-0000-0000-000000000001', 'public_page'), true, 'a Menu tenant has public_page');
select is(private.tenant_has_feature(gen_random_uuid(), 'pos'), false, 'an unknown tenant has no feature');
select is((select count(*)::int from pg_proc p where p.pronamespace in ('private'::regnamespace, 'public'::regnamespace) and p.proname in ('tenant_has_feature', 'tenant_limit', 'member_context')
  and (not p.prosecdef or p.provolatile <> 's' or not (p.proconfig @> array['search_path=""']))), 0, 'plan lookups are security definer, stable, search_path empty');

-- ============================================================ anonymous
set local role anon;
select is((select count(*)::int from public.plans), 5, 'anon reads plans');
select cmp_ok((select count(*)::int from public.plan_features), '>=', 21, 'anon reads plan_features');
select is((select plan_code from public.tenants where slug = 'menu-t'), 'menu', 'anon reads tenants.plan_code');
select is((select is_demo from public.tenants where slug = 'demo-t'), true, 'anon reads tenants.is_demo');
select throws_ok($$update public.plans set name = 'x'$$, '42501', null, 'anon cannot update plans');
select throws_ok($$insert into public.plans (code, name, sort_order) values ('x', 'x', 99)$$, '42501', null, 'anon cannot insert plans');
select throws_ok($$delete from public.plan_features$$, '42501', null, 'anon cannot delete plan_features');
select throws_ok($$select public.member_context('dddddddd-0000-0000-0000-000000000001')$$, '42501', null, 'anon cannot call member_context');
select throws_ok($$select public.set_demo_plan('dddddddd-0000-0000-0000-000000000001', 'menu')$$, '42501', null, 'anon cannot call set_demo_plan');
select throws_ok($$select public.notify_demo_plan('dddddddd-0000-0000-0000-000000000001')$$, '42501', null, 'anon cannot call notify_demo_plan');
select throws_ok($$select * from public.orders$$, '42501', null, 'anon still cannot read orders');
reset role;

-- ================================================== Menu tenant: pos is locked
reset role; select pg_temp.act('00000000-0000-0000-0000-0000000000f2');
select throws_ok($$select public.pos_open_order('f0f0f0f0-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-000000000003')$$, 'PL001', 'feature_not_in_plan', 'a Menu tenant''s pos_open_order raises feature_not_in_plan');
select throws_ok($$select public.set_menu_item_available('e0000000-0000-0000-0000-000000000003', true)$$, 'PL001', 'feature_not_in_plan', 'a Menu tenant cannot flip an item sold out switch');
select throws_ok($$select public.set_menu_item_available(gen_random_uuid(), true)$$, '42501', 'forbidden', 'an unknown item id is answered like a foreign one');
select throws_ok($$select public.set_menu_item_available('e0000000-0000-0000-0000-000000000003', null)$$, 'PL001', 'feature_not_in_plan', 'the guard runs before input validation (null flag)');
select throws_ok($$select public.pos_add_line('f0f0f0f0-0000-0000-0000-000000000001', null, null, null, null, null)$$, 'PL001', 'feature_not_in_plan', 'the guard runs before input validation (null arguments)');
select is((select count(*)::int from public.orders), 0, 'a Menu tenant''s orders are unreadable');
select is((select count(*)::int from public.order_lines), 0, 'a Menu tenant''s order lines are unreadable');
select is((select count(*)::int from public.payments), 0, 'a Menu tenant''s payments are unreadable');
select is((select count(*)::int from public.menu_items where tenant_id = 'f0f0f0f0-0000-0000-0000-000000000001'), 1, 'its menu stays readable (public data)');
select results_eq($$select role::text, plan_code, features from public.member_context('f0f0f0f0-0000-0000-0000-000000000001')$$,
  $$values ('waiter', 'menu', array['menu_admin', 'public_page'])$$, 'member_context returns role, plan and feature keys');
select is((select count(*)::int from public.member_context('dddddddd-0000-0000-0000-000000000001')), 0, 'member_context returns nothing for a tenant the caller is not in');
select set_config('realtime.topic', 'tenant:f0f0f0f0-0000-0000-0000-000000000001:orders', true);
select is((select count(*)::int from realtime.messages), 0, 'a Menu member cannot read the :orders topic');
reset role;

-- the catalog test: every public pos_% function raises PL001 for a Menu tenant's owner
create function pg_temp.catalog_calls(p_tenant uuid) returns table (fname text, state text) language plpgsql as $$
declare r record; v_args text;
begin
  for r in select p.proname, p.proargnames as names, string_to_array(p.proargtypes::text, ' ')::oid[] as types from pg_proc p
           where p.pronamespace = 'public'::regnamespace and p.proname like 'pos\_%' order by p.proname loop
    select string_agg(case
        when r.names[i] = 'p_tenant_id' then quote_literal(p_tenant) || '::uuid'
        else case format_type(r.types[i], null)
          when 'uuid' then '''00000000-0000-0000-0000-000000000000''::uuid'
          when 'integer' then '1'
          when 'boolean' then 'true'
          when 'text' then '''x'''
          else 'null' end
      end, ', ' order by i) into v_args
    from generate_subscripts(r.types, 1) as i;
    fname := r.proname;
    begin
      execute format('select * from public.%I(%s)', r.proname, v_args);
      state := 'ok';
    exception when others then
      state := sqlstate;
    end;
    return next;
  end loop;
end $$;
reset role; select pg_temp.act('00000000-0000-0000-0000-0000000000f1');
create temp table catalog_result as select * from pg_temp.catalog_calls('f0f0f0f0-0000-0000-0000-000000000001');
reset role;
grant select on catalog_result to public;
select cmp_ok((select count(*)::int from catalog_result), '>=', 16, 'the catalog test found the pos_ functions');
select is((select count(*)::int from catalog_result), (select count(*)::int from pg_proc where pronamespace = 'public'::regnamespace and proname like 'pos\_%'), 'the catalog covers every public pos_ function');
select is((select string_agg(fname || ':' || state, ', ') from catalog_result where state <> 'PL001'), null, 'every pos_ function raises PL001 for a Menu tenant owner');

-- Menu -> Service: the same rows come back, unchanged
create temp table before_rows as select id, version, status from public.orders where tenant_id = 'f0f0f0f0-0000-0000-0000-000000000001';
grant select on before_rows to public;
update public.tenants set plan_code = 'service' where id = 'f0f0f0f0-0000-0000-0000-000000000001';
reset role; select pg_temp.act('00000000-0000-0000-0000-0000000000f2');
select is((select count(*)::int from public.orders), 1, 'after switching to Service the order is readable');
select is((select count(*)::int from public.order_lines), 1, 'and its line');
select is((select count(*)::int from public.payments), 1, 'and its payment');
select results_eq($$select id, version, status from public.orders$$, $$select id, version, status from before_rows$$, 'the order is exactly as before the downgrade');
select lives_ok($$select public.pos_open_order('f0f0f0f0-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-000000000003')$$, 'the open order is returned again on Service (idempotent open)');
select set_config('realtime.topic', 'tenant:f0f0f0f0-0000-0000-0000-000000000001:orders', true);
select cmp_ok((select count(*)::int from realtime.messages), '>', 0, 'a Service member reads the :orders topic');
reset role;
update public.tenants set plan_code = 'menu' where id = 'f0f0f0f0-0000-0000-0000-000000000001';

-- ============================================= kds-only and pos-only test plans
reset role; select pg_temp.act('00000000-0000-0000-0000-0000000000f3');
select is((select count(*)::int from public.orders), 1, 'a kds-only plan reads orders');
select is((select count(*)::int from public.order_lines), 1, 'a kds-only plan reads order lines');
select is((select count(*)::int from public.payments), 0, 'a kds-only plan cannot read payments');
select set_config('realtime.topic', 'tenant:f1f1f1f1-0000-0000-0000-000000000001:orders', true);
select cmp_ok((select count(*)::int from realtime.messages), '>', 0, 'a kds-only plan reads the :orders topic');
select throws_ok($$select public.pos_open_order('f1f1f1f1-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-000000000004')$$, 'PL001', null, 'kds-only: opening an order needs pos');
select throws_ok($$select public.pos_set_line_status('f1f1f1f1-0000-0000-0000-000000000001', 'f5000000-0000-0000-0000-000000000004', 'served')$$, 'PL001', null, 'kds-only: serving a line needs pos');
select lives_ok($$select public.pos_set_line_status('f1f1f1f1-0000-0000-0000-000000000001', 'f5000000-0000-0000-0000-000000000004', 'preparing')$$, 'kds-only: a station moves a line to preparing');
select lives_ok($$select * from public.pos_set_ticket_status('f1f1f1f1-0000-0000-0000-000000000001', 'f0000000-0000-0000-0000-000000000004', 1, 'kitchen', 'ready')$$, 'kds-only: a station moves a ticket to ready');
select lives_ok($$select * from public.pos_bump_ticket('f1f1f1f1-0000-0000-0000-000000000001', 'f0000000-0000-0000-0000-000000000004', 1, 'kitchen')$$, 'kds-only: bump works');
select lives_ok($$select * from public.pos_unbump_ticket('f1f1f1f1-0000-0000-0000-000000000001', 'f0000000-0000-0000-0000-000000000004', 1, 'kitchen')$$, 'kds-only: unbump works');
reset role;

reset role; select pg_temp.act('00000000-0000-0000-0000-0000000000f4');
select is((select count(*)::int from public.payments), 1, 'a pos-only plan reads payments');
select throws_ok($$select * from public.pos_set_ticket_status('f2f2f2f2-0000-0000-0000-000000000001', 'f0000000-0000-0000-0000-000000000005', 1, 'kitchen', 'preparing')$$, 'PL001', null, 'pos-only: ticket status needs kds');
select throws_ok($$select public.pos_set_line_status('f2f2f2f2-0000-0000-0000-000000000001', 'f5000000-0000-0000-0000-000000000005', 'ready')$$, 'PL001', null, 'pos-only: a station transition needs kds');
select lives_ok($$select public.pos_set_line_status('f2f2f2f2-0000-0000-0000-000000000001', 'f5000000-0000-0000-0000-000000000005', 'served')$$, 'pos-only: serving a line needs pos only');
reset role;

-- ================================================ clients cannot write plan data
reset role; select pg_temp.act('00000000-0000-0000-0000-0000000000d1');
select throws_ok($$update public.tenants set plan_code = 'menu' where id = 'dddddddd-0000-0000-0000-000000000001'$$, '42501', null, 'a member cannot update plan_code');
select throws_ok($$update public.tenants set is_demo = false where id = 'dddddddd-0000-0000-0000-000000000001'$$, '42501', null, 'a member cannot update is_demo');
select throws_ok($$update public.plans set name = 'x'$$, '42501', null, 'authenticated cannot update plans');
select throws_ok($$insert into public.plans (code, name, sort_order) values ('x', 'x', 99)$$, '42501', null, 'authenticated cannot insert plans');
select throws_ok($$delete from public.plans$$, '42501', null, 'authenticated cannot delete plans');
select throws_ok($$update public.plan_features set max_staff = 99$$, '42501', null, 'authenticated cannot update plan_features');
select throws_ok($$insert into public.plan_features (plan_code, feature) values ('menu', 'pos')$$, '42501', null, 'authenticated cannot insert plan_features');
select throws_ok($$delete from public.plan_features$$, '42501', null, 'authenticated cannot delete plan_features');
select throws_ok($$select * from private.demo_plan_changes$$, '42501', null, 'authenticated cannot read demo_plan_changes');
select throws_ok($$select private.reset_demo_tenant('dddddddd-0000-0000-0000-000000000001')$$, '42501', null, 'authenticated cannot call reset_demo_tenant');
select throws_ok($$select private.tenant_limit('dddddddd-0000-0000-0000-000000000001', 'max_staff')$$, '42501', null, 'authenticated cannot call tenant_limit');
reset role;
select is((select plan_code from public.tenants where id = 'dddddddd-0000-0000-0000-000000000001'), 'full', 'and nothing changed');

-- ============================================================ set_demo_plan
reset role; select pg_temp.act('00000000-0000-0000-0000-0000000000f9');
select throws_ok($$select public.set_demo_plan('dddddddd-0000-0000-0000-000000000001', 'menu')$$, '42501', 'forbidden', 'a non-member cannot set the demo plan');
select throws_ok($$select public.notify_demo_plan('dddddddd-0000-0000-0000-000000000001')$$, '42501', 'forbidden', 'a non-member cannot notify');
select throws_ok($$select public.set_demo_plan('eeeeeeee-0000-0000-0000-000000000001', 'menu')$$, '42501', 'forbidden', 'a non-member cannot probe a real tenant either');
reset role;

reset role; select pg_temp.act('00000000-0000-0000-0000-0000000000e1');
select throws_ok($$select public.set_demo_plan('dddddddd-0000-0000-0000-000000000001', 'menu')$$, '42501', 'forbidden', 'a member of a real tenant cannot set the demo tenant''s plan');
select throws_ok($$select public.notify_demo_plan('dddddddd-0000-0000-0000-000000000001')$$, '42501', 'forbidden', 'a member of a real tenant cannot notify the demo tenant');
select throws_ok($$select public.set_demo_plan('eeeeeeee-0000-0000-0000-000000000001', 'menu')$$, 'PL004', 'not_demo_tenant', 'set_demo_plan refuses a real tenant');
select throws_ok($$select public.notify_demo_plan('eeeeeeee-0000-0000-0000-000000000001')$$, 'PL004', 'not_demo_tenant', 'notify_demo_plan refuses a real tenant');
reset role;
select is((select plan_code from public.tenants where id = 'eeeeeeee-0000-0000-0000-000000000001'), 'full', 'the real tenant stays on Full');
select is((select count(*)::int from private.demo_plan_changes), 0, 'refused calls never take a rate limit slot');

reset role; select pg_temp.act('00000000-0000-0000-0000-0000000000d1');
select throws_ok($$select public.notify_demo_plan('dddddddd-0000-0000-0000-000000000001')$$, 'PL003', 'demo_plan_rate_limited', 'notify without a recent plan change is refused');
select throws_ok($$select public.set_demo_plan('dddddddd-0000-0000-0000-000000000001', 'nope')$$, '22023', 'invalid_input', 'an unknown plan code is rejected');
select throws_ok($$select public.set_demo_plan('dddddddd-0000-0000-0000-000000000001', null)$$, '22023', 'invalid_input', 'a null plan code is rejected');
select is(public.set_demo_plan('dddddddd-0000-0000-0000-000000000001', 'menu'), 'menu', 'a demo member switches the demo plan to menu');
select is((select plan_code from public.tenants where id = 'dddddddd-0000-0000-0000-000000000001'), 'menu', 'the plan changed');
select throws_ok($$select public.set_demo_plan('dddddddd-0000-0000-0000-000000000001', 'full')$$, 'PL003', 'demo_plan_rate_limited', 'a second change within 5 seconds is rate limited');
select is((select plan_code from public.tenants where id = 'dddddddd-0000-0000-0000-000000000001'), 'menu', 'and changed nothing');
select is((select count(*)::int from public.orders), 0, 'the demo tenant''s orders are locked while on Menu');
select lives_ok($$select public.notify_demo_plan('dddddddd-0000-0000-0000-000000000001')$$, 'a demo member can notify');
select throws_ok($$select public.notify_demo_plan('dddddddd-0000-0000-0000-000000000001')$$, 'PL003', 'demo_plan_rate_limited', 'a second notify for the same plan change is refused');
select set_config('realtime.topic', 'tenant:dddddddd-0000-0000-0000-000000000001:plan', true);
select is((select payload->>'plan_code' from realtime.messages where event = 'plan' order by inserted_at desc limit 1), 'menu', 'a demo member reads the :plan message with the current plan');
select throws_ok($$insert into realtime.messages (topic, extension, payload, event, private) values ('tenant:dddddddd-0000-0000-0000-000000000001:plan', 'broadcast', '{}', 'x', true)$$, '42501', null, 'a member cannot publish on :plan');
reset role;
-- the slot is older than 5 seconds: the next change goes through
update private.demo_plan_changes set changed_at = now() - interval '10 seconds';
reset role; select pg_temp.act('00000000-0000-0000-0000-0000000000d1');
select is(public.set_demo_plan('dddddddd-0000-0000-0000-000000000001', 'full'), 'full', 'after the window a demo member can switch back');
select is((select count(*)::int from public.orders), 1, 'and the demo tenant''s order is back, unchanged');
reset role;
set local role anon;
select set_config('realtime.topic', 'tenant:dddddddd-0000-0000-0000-000000000001:plan', true);
select is((select count(*)::int from realtime.messages), 0, 'anon cannot read a :plan topic that has messages');
reset role;

-- ============================================ the :plan realtime topic is members only
reset role; select pg_temp.act('00000000-0000-0000-0000-0000000000e1');
select set_config('realtime.topic', 'tenant:dddddddd-0000-0000-0000-000000000001:plan', true);
select is((select count(*)::int from realtime.messages), 0, 'a member of another tenant cannot read the demo :plan topic');
reset role; select pg_temp.act('00000000-0000-0000-0000-0000000000f9');
select is((select count(*)::int from realtime.messages), 0, 'a non-member cannot read the :plan topic');
select set_config('realtime.topic', 'tenant:not-a-uuid:plan', true);
select is((select count(*)::int from realtime.messages), 0, 'a malformed :plan topic reads nothing and does not error');
select set_config('realtime.topic', 'tenant:dddddddd-0000-0000-0000-000000000001:plan:x', true);
select is((select count(*)::int from realtime.messages), 0, 'a :plan topic with a suffix reads nothing');
reset role; select pg_temp.act('00000000-0000-0000-0000-0000000000d1');
select set_config('realtime.topic', 'tenant:dddddddd-0000-0000-0000-000000000001:plan', true);
select cmp_ok((select count(*)::int from realtime.messages), '>', 0, 'a member reads the :plan topic');
reset role;

-- ============================================================ reset_demo_tenant
-- a messy demo tenant: plan changed, an unavailable item, a rate limit row, a changed password
update public.tenants set plan_code = 'menu' where id = 'dddddddd-0000-0000-0000-000000000001';
insert into private.demo_plan_changes (tenant_id) values ('dddddddd-0000-0000-0000-000000000001') on conflict do nothing;
-- the real tenant's member is also a member of the demo tenant: their password must survive the reset
insert into public.tenant_members (tenant_id, user_id, role) values ('dddddddd-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000e1', 'waiter');
-- a seeded demo user (Ioana Marin) whose display name was edited, and a counter past zero
insert into auth.users (id, instance_id, aud, role, email) values
  ('11111111-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'waiter@bistro.demo')
on conflict do nothing;
insert into public.tenant_members (tenant_id, user_id, role, display_name) values
  ('dddddddd-0000-0000-0000-000000000001', '11111111-0000-0000-0000-000000000002', 'waiter', 'Renamed Person');
update public.tenant_members set display_name = 'Renamed Demo' where user_id = '00000000-0000-0000-0000-0000000000d1';
-- a demo-only account's password is guarded by a trigger (spec 010 AC 7); the flag is the reset path, used here to set up the test
select set_config('app.demo_reset', 'on', true);
update auth.users set encrypted_password = 'not-a-hash' where id = '11111111-0000-0000-0000-000000000002';
select set_config('app.demo_reset', 'off', true);
update private.order_counters set last_number = 7 where tenant_id = 'dddddddd-0000-0000-0000-000000000001';
select throws_ok($$select private.reset_demo_tenant('eeeeeeee-0000-0000-0000-000000000001')$$, 'PL004', 'not_demo_tenant', 'reset_demo_tenant refuses a tenant that is not the demo');
select throws_ok($$select private.reset_demo_tenant(null)$$, 'PL004', 'not_demo_tenant', 'reset_demo_tenant refuses null');
select throws_ok($$select private.reset_demo_tenant(gen_random_uuid())$$, 'PL004', 'not_demo_tenant', 'reset_demo_tenant refuses an unknown tenant');
select is((select count(*)::int from public.orders where tenant_id = 'eeeeeeee-0000-0000-0000-000000000001'), 1, 'the refused reset deleted nothing');
select lives_ok($$select private.reset_demo_tenant('dddddddd-0000-0000-0000-000000000001')$$, 'reset_demo_tenant runs on the demo tenant');
select is((select count(*)::int from public.orders where tenant_id = 'dddddddd-0000-0000-0000-000000000001'), 1, 'demo orders are gone, except the one closed sample order (spec 006 AC 35) this fixture has a table for');
select is((select count(*)::int from public.order_lines where tenant_id = 'dddddddd-0000-0000-0000-000000000001'), 0, 'demo order lines are gone');
select is((select count(*)::int from public.payments where tenant_id = 'dddddddd-0000-0000-0000-000000000001'), 0, 'demo payments are gone');
select is((select count(*)::int from private.demo_plan_changes), 0, 'the rate limit rows are cleared');
select is((select plan_code from public.tenants where id = 'dddddddd-0000-0000-0000-000000000001'), 'full', 'the demo plan is back to Full');
select is((select available from public.menu_items where id = 'e0000000-0000-0000-0000-000000000001'), true, 'demo menu items are available again');
select is((select encrypted_password = extensions.crypt('Password@123!', encrypted_password) from auth.users where id = '11111111-0000-0000-0000-000000000002'), true, 'a seeded demo member''s password is restored');
select is((select encrypted_password from auth.users where id = '00000000-0000-0000-0000-0000000000d1'), 'not-a-hash', 'a demo member who is not a seeded account keeps their password');
select is((select encrypted_password from auth.users where id = '00000000-0000-0000-0000-0000000000e1'), 'not-a-hash', 'a user who is also in a real tenant keeps their password');
select is((select display_name from public.tenant_members where user_id = '11111111-0000-0000-0000-000000000002' and tenant_id = 'dddddddd-0000-0000-0000-000000000001'), 'Ioana Marin', 'a seeded demo member''s display name is restored');
select is((select display_name from public.tenant_members where user_id = '00000000-0000-0000-0000-0000000000d1'), 'Renamed Demo', 'a non-seeded member''s name is left alone');
select is((select last_number from private.order_counters where tenant_id = 'dddddddd-0000-0000-0000-000000000001'), 1, 'the demo order counter restarted (the one closed sample order is number 1)');
select is((select count(*)::int from public.orders where tenant_id in ('eeeeeeee-0000-0000-0000-000000000001', 'f0f0f0f0-0000-0000-0000-000000000001', 'f1f1f1f1-0000-0000-0000-000000000001', 'f2f2f2f2-0000-0000-0000-000000000001')), 4, 'other tenants'' orders are untouched');
select is((select count(*)::int from public.order_lines where tenant_id in ('eeeeeeee-0000-0000-0000-000000000001', 'f0f0f0f0-0000-0000-0000-000000000001', 'f1f1f1f1-0000-0000-0000-000000000001', 'f2f2f2f2-0000-0000-0000-000000000001')), 4, 'other tenants'' lines are untouched');
select is((select count(*)::int from public.payments where tenant_id in ('eeeeeeee-0000-0000-0000-000000000001', 'f0f0f0f0-0000-0000-0000-000000000001', 'f1f1f1f1-0000-0000-0000-000000000001', 'f2f2f2f2-0000-0000-0000-000000000001')), 4, 'other tenants'' payments are untouched');
select is((select available from public.menu_items where id = 'e0000000-0000-0000-0000-000000000002'), false, 'other tenants'' menu items are untouched');
select is((select plan_code from public.tenants where id = 'f0f0f0f0-0000-0000-0000-000000000001'), 'menu', 'other tenants'' plans are untouched');

select * from finish();
rollback;
