begin;
select plan(38);

-- Runs against the seeded demo tenant (bistro, is_demo) and the seeded normal tenant barul-vechi
-- (supabase/seed.sql + seed-fixtures.sql), as postgres. Spec 013 AC 6: the sample floor.
-- bistro = 10000000-...-01, waiter Ioana = 11111111-...-02; barul-vechi = 10000000-...-02.

create function pg_temp.act(p_uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true),
         set_config('role', 'authenticated', true);
$$;

-- A stable projection of a tenant's orders: everything except random ids and update stamps. Times are included:
-- inside one transaction now() does not move, so two runs give identical stamps.
create function pg_temp.projection(p_tenant uuid) returns text language sql as $$
  select coalesce(string_agg(x, E'\n' order by x), '') from (
    select 'o|' || o.number || '|' || t.label || '|' || o.guest_count || '|' || o.status || '|' || coalesce(o.bill_requested_at::text, '-')
      || '|' || o.opened_at || '|' || o.opened_by as x
    from public.orders o join public.dining_tables t on t.tenant_id = o.tenant_id and t.id = o.table_id where o.tenant_id = p_tenant
    union all
    select 'l|' || o.number || '|' || l.name || '|' || l.quantity || '|' || coalesce(l.note, '-') || '|' || l.status || '|' || l.station
      || '|' || coalesce(l.send_batch::text, '-') || '|' || coalesce(l.sent_at::text, '-') || '|' || coalesce(l.ready_at::text, '-')
      || '|' || coalesce(l.served_at::text, '-') || '|' || coalesce(l.void_reason, '-') || '|' || l.unit_price_minor || l.currency
    from public.order_lines l join public.orders o on o.tenant_id = l.tenant_id and o.id = l.order_id where l.tenant_id = p_tenant
    union all
    select 'p|' || o.number || '|' || p.amount_minor || '|' || p.tip_minor || '|' || p.kind || '|' || p.method || '|' || coalesce(p.split_part::text, '-')
      || '|' || p.created_at
    from public.payments p join public.orders o on o.tenant_id = p.tenant_id and o.id = p.order_id where p.tenant_id = p_tenant
    union all
    select 'pl|' || l.name || '|' || pl.quantity
    from public.payment_lines pl join public.order_lines l on l.tenant_id = pl.tenant_id and l.id = pl.order_line_id where pl.tenant_id = p_tenant
  ) q
$$;

-- ============================================================ the seed already placed the sample floor
select is((select count(*)::int from public.orders where tenant_id = '10000000-0000-0000-0000-000000000001'), 4, 'the seeded demo tenant has four open orders');
select results_eq($$select o.number, t.label from public.orders o join public.dining_tables t on t.id = o.table_id
  where o.tenant_id = '10000000-0000-0000-0000-000000000001' order by o.number$$,
  $$values (1, 'S2'), (2, 'S4'), (3, 'T2'), (4, 'B3')$$, 'seated S2, attention S4, bill T2 and the stool B3, numbered 1 to 4');
select is((select last_number from private.order_counters where tenant_id = '10000000-0000-0000-0000-000000000001'), 4, 'the counter continues after the sample orders');
select is((select count(*)::int from public.orders o join public.dining_tables t on t.id = o.table_id
  where o.tenant_id = '10000000-0000-0000-0000-000000000001' and t.shape = 'stool'), 1, 'one order is on a bar stool');
select is((select count(*)::int from public.order_lines where tenant_id = '10000000-0000-0000-0000-000000000001' and status = 'ready'), 2, 'the attention order has ready lines');
select results_eq($$select p.kind, p.amount_minor, count(pl.id)::int from public.payments p
  left join public.payment_lines pl on pl.payment_id = p.id where p.tenant_id = '10000000-0000-0000-0000-000000000001' group by 1, 2$$,
  $$values ('items', 5000, 2)$$, 'the bill order is part paid by one items payment with two payment_lines');

-- ============================================================ refusals and grants
select throws_ok($$select private.seed_demo_orders('10000000-0000-0000-0000-000000000002')$$, 'PL004', 'not_demo_tenant', 'a normal tenant is refused');
select throws_ok($$select private.seed_demo_orders(null)$$, 'PL004', 'not_demo_tenant', 'a null tenant is refused');
select throws_ok($$select private.seed_demo_orders('99999999-0000-0000-0000-000000000009')$$, 'PL004', 'not_demo_tenant', 'an unknown tenant is refused');

select is((select has_function_privilege('service_role', 'public.demo_create_or_reset()', 'execute')), true, 'the service role can call demo_create_or_reset');
select is((select has_function_privilege('anon', 'public.demo_create_or_reset()', 'execute') or has_function_privilege('authenticated', 'public.demo_create_or_reset()', 'execute')), false, 'no client role can call demo_create_or_reset');
select is((select has_function_privilege('authenticated', 'private.ensure_demo_tenant()', 'execute') or has_function_privilege('authenticated', 'private.seed_demo_tenant()', 'execute')), false, 'nor the private create and seed functions');

select is((select has_function_privilege('anon', 'private.reset_demo_tenant(uuid)', 'execute') or has_function_privilege('authenticated', 'private.reset_demo_tenant(uuid)', 'execute')
  or has_function_privilege('anon', 'private.seed_demo_orders(uuid)', 'execute') or has_function_privilege('anon', 'private.ensure_demo_tenant()', 'execute')), false, 'no client role can call reset_demo_tenant, seed_demo_orders or ensure_demo_tenant');

-- ============================================================ idempotent
select set_config('t.before', pg_temp.projection('10000000-0000-0000-0000-000000000001'), false);
select lives_ok($$select private.seed_demo_orders('10000000-0000-0000-0000-000000000001')$$, 'a second call runs');
select is(pg_temp.projection('10000000-0000-0000-0000-000000000001'), current_setting('t.before'), 'and changes nothing');
select is((select last_number from private.order_counters where tenant_id = '10000000-0000-0000-0000-000000000001'), 4, 'and takes no order number');

-- ============================================================ two resets give the same rows
-- Make a mess first: an extra order, a paid payment, a plan change, a hidden item.
select set_config('t.barul', pg_temp.projection('10000000-0000-0000-0000-000000000002'), false);
select set_config('t.barul_n', (select last_number::text from private.order_counters where tenant_id = '10000000-0000-0000-0000-000000000002'), false);
select set_config('t.other_items', (select md5(string_agg(m::text, '|' order by m.id)) from public.menu_items m where tenant_id = '10000000-0000-0000-0000-000000000002'), false);
update public.tenants set plan_code = 'menu' where id = '10000000-0000-0000-0000-000000000001';
update public.menu_items set available = false where tenant_id = '10000000-0000-0000-0000-000000000001' and name = 'Cappuccino';
insert into public.orders (tenant_id, table_id, guest_count, opened_by)
values ('10000000-0000-0000-0000-000000000001', 'd0000000-0000-0000-0001-000000000001', 2, '11111111-0000-0000-0000-000000000002');

select lives_ok($$select private.reset_demo_tenant('10000000-0000-0000-0000-000000000001')$$, 'the first reset runs');
select set_config('t.reset1', pg_temp.projection('10000000-0000-0000-0000-000000000001'), false);
select is((select count(*)::int from public.orders where tenant_id = '10000000-0000-0000-0000-000000000001'), 4, 'a reset leaves exactly the four sample orders');
select is((select last_number from private.order_counters where tenant_id = '10000000-0000-0000-0000-000000000001'), 4, 'the counter is restored and continues after them');
select is((select plan_code from public.tenants where id = '10000000-0000-0000-0000-000000000001'), 'full', 'the plan is back to Full');
select is((select available from public.menu_items where tenant_id = '10000000-0000-0000-0000-000000000001' and name = 'Cappuccino'), true, 'items are available again');
select lives_ok($$select private.reset_demo_tenant('10000000-0000-0000-0000-000000000001')$$, 'the second reset runs');
select is(pg_temp.projection('10000000-0000-0000-0000-000000000001'), current_setting('t.reset1'), 'two resets give the same rows');
select isnt(current_setting('t.reset1'), '', 'the projection is not empty');
select is((select count(*)::int from public.orders o where o.tenant_id = '10000000-0000-0000-0000-000000000001'
  and o.id = private.demo_id(o.tenant_id, 'order:seated') and o.opened_at = now() - interval '14 minutes'), 1, 'times are relative to the reset');

-- ============================================================ create or reset
select is(private.ensure_demo_tenant(), '10000000-0000-0000-0000-000000000001'::uuid, 'ensure_demo_tenant finds the demo tenant and returns its id');
select is(pg_temp.projection('10000000-0000-0000-0000-000000000001'), current_setting('t.reset1'), 'and resets it to the same rows');
select lives_ok($$select private.seed_demo_tenant()$$, 'seed_demo_tenant is idempotent');
update public.tenants set is_demo = false where id = '10000000-0000-0000-0000-000000000001';
select throws_ok($$select private.ensure_demo_tenant()$$, 'PL004', 'not_demo_tenant', 'ensure_demo_tenant refuses a bistro slug that is not a demo tenant');
update public.tenants set is_demo = true where id = '10000000-0000-0000-0000-000000000001';

-- ============================================================ other tenants are untouched
select is(pg_temp.projection('10000000-0000-0000-0000-000000000002'), current_setting('t.barul'), 'barul-vechi''s orders, lines and payments are untouched by the reset');
select is((select last_number::text from private.order_counters where tenant_id = '10000000-0000-0000-0000-000000000002'), current_setting('t.barul_n'), 'and its order counter');
select is((select md5(string_agg(m::text, '|' order by m.id)) from public.menu_items m where tenant_id = '10000000-0000-0000-0000-000000000002'), current_setting('t.other_items'), 'and its menu');

-- ============================================================ plans decide who reads the sample orders
select pg_temp.act('11111111-0000-0000-0000-000000000002');
select is((select count(*)::int from public.orders where tenant_id = '10000000-0000-0000-0000-000000000001'), 4, 'on Full the waiter reads the four sample orders');
select is((select count(*)::int from public.order_lines where tenant_id = '10000000-0000-0000-0000-000000000001'), 14, 'and their lines');
reset role;
update public.tenants set plan_code = 'menu' where id = '10000000-0000-0000-0000-000000000001';
select pg_temp.act('11111111-0000-0000-0000-000000000002');
select is((select count(*)::int from public.orders where tenant_id = '10000000-0000-0000-0000-000000000001'), 0, 'on Menu the sample orders are unreadable');
select is((select count(*)::int from public.order_lines where tenant_id = '10000000-0000-0000-0000-000000000001') + (select count(*)::int from public.payments where tenant_id = '10000000-0000-0000-0000-000000000001'), 0, 'with their lines and payments');
select throws_ok($$select private.seed_demo_orders('10000000-0000-0000-0000-000000000001')$$, '42501', null, 'a signed-in user cannot call seed_demo_orders');
reset role;
update public.tenants set plan_code = 'full' where id = '10000000-0000-0000-0000-000000000001';
select pg_temp.act('11111111-0000-0000-0000-000000000002');
select is(pg_temp.projection('10000000-0000-0000-0000-000000000001'), current_setting('t.reset1'), 'back on Full the sample orders show unchanged');
reset role;

select * from finish();
rollback;
