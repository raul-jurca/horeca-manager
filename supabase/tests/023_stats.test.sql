-- Spec 006 (manage), part 006d, task D1: stats_day and stats_range (migration 20270111000000).
-- Two currencies are never summed; a voided payment and a voided line are excluded; the service-day boundary (a 01:30
-- close counts for the previous day, 02:00 sharp does not, a DST day); isolation between tenants; roles (waiter, host
-- and kitchen refused); the manage session (MG017); the plan gates (PL001); input errors; the empty day; the demo.
begin;
select no_plan();

-- ================================================================== fixtures (as postgres)
create temp table ids (k text primary key, id uuid not null);
grant select on ids to public;
insert into ids
select k, ('23110000-0000-0000-0000-' || lpad((row_number() over (order by k))::text, 12, '0'))::uuid
from unnest(array['oa', 'ma', 'ha', 'wa', 'ka', 'ob', 'ol', 'om', 'od', 'oe']) as k;
insert into ids
select 't_' || k, ('23000000-0000-0000-0000-' || lpad((row_number() over (order by k))::text, 12, '0'))::uuid
from unnest(array['A', 'B', 'L', 'M', 'D', 'E']) as k;
create function pg_temp.u(p_k text) returns uuid language sql stable as $$ select id from ids where k = p_k $$;
create function pg_temp.t(p_k text) returns uuid language sql stable as $$ select id from ids where k = 't_' || p_k $$;

insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at)
select i.id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', i.k || '@st.local', now()
from ids i where i.k !~ '^t_';

insert into public.tenants (id, slug, name, plan_code, is_demo, timezone) values
  (pg_temp.t('A'), 'st-a', 'St A', 'full', false, 'UTC'),
  (pg_temp.t('B'), 'st-b', 'St B', 'full', false, 'UTC'),
  (pg_temp.t('L'), 'st-l', 'St L', 'service', false, 'UTC'),
  (pg_temp.t('M'), 'st-m', 'St M', 'menu', false, 'UTC'),
  (pg_temp.t('D'), 'st-d', 'St D', 'full', false, 'Europe/Bucharest'),
  (pg_temp.t('E'), 'st-e', 'St E', 'full', false, 'UTC');
insert into public.tenant_members (tenant_id, user_id, role, display_name) values
  (pg_temp.t('A'), pg_temp.u('oa'), 'owner', 'Olga'),
  (pg_temp.t('A'), pg_temp.u('ma'), 'manager', 'Mara'),
  (pg_temp.t('A'), pg_temp.u('ha'), 'host', 'Hana'),
  (pg_temp.t('A'), pg_temp.u('wa'), 'waiter', 'Wanda'),
  (pg_temp.t('A'), pg_temp.u('ka'), 'kitchen', 'Kai'),
  (pg_temp.t('B'), pg_temp.u('ob'), 'owner', 'Bea'),
  (pg_temp.t('L'), pg_temp.u('ol'), 'owner', 'Lena'),
  (pg_temp.t('M'), pg_temp.u('om'), 'owner', 'Mia'),
  (pg_temp.t('D'), pg_temp.u('od'), 'owner', 'Dan'),
  (pg_temp.t('E'), pg_temp.u('oe'), 'owner', 'Eve');

-- the opening hours: every weekday 18:00 to 02:00 (a row that ends the next day), on A, B, L, M, D
insert into public.opening_hours (tenant_id, weekday, opens_at, closes_at)
select t.id, w, '18:00', '02:00' from ids t cross join generate_series(0, 6) w where t.k in ('t_A', 't_B', 't_L', 't_M', 't_D');

-- one area and tables per tenant: X1, X2 and an archived X3 (not counted in "tables")
insert into public.areas (id, tenant_id, name, sort_order)
select ('23a00000-0000-0000-0000-' || lpad((row_number() over (order by k))::text, 12, '0'))::uuid, id, 'Hall', 1
from ids where k ~ '^t_';
insert into public.dining_tables (tenant_id, area_id, label, seats, pos_x, pos_y, archived_at)
select t.id, a.id, lbl.l, 4, lbl.x, 0, case when lbl.l = 'X3' then now() end
from ids t join public.areas a on a.tenant_id = t.id
cross join (values ('X1', 0), ('X2', 3), ('X3', 6)) lbl(l, x)
where t.k ~ '^t_';

-- mk(tenant, key, closed-at, guests, lines, payments) -> order id. lines: [{name, qty, price, cur, status}];
-- payments: [{amount, tip, void}]. The tenant's currency is set to each line's currency first (a trigger keeps the two equal).
create function pg_temp.mk(p_t text, p_key text, p_closed timestamptz, p_guests int, p_lines jsonb, p_pay jsonb) returns uuid
language plpgsql as $$
declare v_o uuid := gen_random_uuid(); v_l jsonb; v_p jsonb; v_tid uuid := pg_temp.t(p_t); v_user uuid;
begin
  select user_id into v_user from public.tenant_members where tenant_id = v_tid order by role limit 1;
  insert into public.orders (id, tenant_id, table_id, status, guest_count, opened_by, opened_at, closed_at)
  select v_o, v_tid, d.id, 'closed', p_guests, v_user, p_closed - interval '1 hour', p_closed
  from public.dining_tables d where d.tenant_id = v_tid and d.label = 'X1';
  for v_l in select * from jsonb_array_elements(p_lines) loop
    update public.tenants set currency = coalesce(v_l ->> 'cur', 'RON') where id = v_tid;
    insert into public.order_lines (tenant_id, order_id, name, unit_price_minor, currency, station, quantity, status, send_batch,
      client_key, sent_at, voided_by, void_reason, voided_at)
    values (v_tid, v_o, v_l ->> 'name', (v_l ->> 'price')::int, coalesce(v_l ->> 'cur', 'RON'), 'kitchen', (v_l ->> 'qty')::int,
      coalesce(v_l ->> 'status', 'served'), 1, gen_random_uuid(), p_closed - interval '50 minutes',
      case when v_l ->> 'status' = 'voided' then v_user end, case when v_l ->> 'status' = 'voided' then 'mistake' end,
      case when v_l ->> 'status' = 'voided' then p_closed - interval '40 minutes' end);
  end loop;
  for v_p in select * from jsonb_array_elements(p_pay) loop
    insert into public.payments (tenant_id, order_id, amount_minor, tip_minor, kind, method, client_key, created_by,
      created_at, voided_by, void_reason, voided_at)
    values (v_tid, v_o, (v_p ->> 'amount')::int, coalesce((v_p ->> 'tip')::int, 0), 'amount', 'card', gen_random_uuid(), v_user,
      p_closed - interval '1 minute',
      case when (v_p ->> 'void')::boolean then v_user end, case when (v_p ->> 'void')::boolean then 'wrong' end,
      case when (v_p ->> 'void')::boolean then p_closed - interval '30 seconds' end);
  end loop;
  return v_o;
end $$;

-- ---- tenant A, service day 2027-03-10 (hours 18:00-02:00 every day, UTC)
select pg_temp.mk('A', 'o1', timestamptz '2027-03-10 19:10+00', 2, '[{"name":"Pizza","qty":2,"price":3000}]', '[{"amount":6000,"tip":500}]');
select pg_temp.mk('A', 'o2', timestamptz '2027-03-10 20:40+00', 4,
  '[{"name":"Pizza","qty":1,"price":3000},{"name":"Beer","qty":3,"price":1000},{"name":"Soup","qty":5,"price":900,"status":"voided"}]',
  '[{"amount":6000}]');
-- closed at 01:30 the next calendar day: still the service day of 03-10
select pg_temp.mk('A', 'o3', timestamptz '2027-03-11 01:30+00', 3, '[{"name":"Beer","qty":2,"price":1000}]', '[{"amount":2000,"tip":100}]');
-- a voided payment (9999) next to the valid one (1500)
select pg_temp.mk('A', 'o4', timestamptz '2027-03-10 21:00+00', 1, '[{"name":"Cake","qty":1,"price":1500}]',
  '[{"amount":9999,"tip":777,"void":true},{"amount":1500}]');
-- only a voided payment: not a bill, its lines are not sold
select pg_temp.mk('A', 'o5', timestamptz '2027-03-10 21:30+00', 6, '[{"name":"Lobster","qty":6,"price":5000}]', '[{"amount":30000,"tip":900,"void":true}]');
-- 17:00 and 02:00 sharp lie outside every row: the calendar day 03-11 (the row of 03-10 ends at 02:00, half-open)
select pg_temp.mk('A', 'o6', timestamptz '2027-03-11 17:00+00', 2, '[{"name":"Tea","qty":1,"price":1000}]', '[{"amount":1000}]');
select pg_temp.mk('A', 'o7', timestamptz '2027-03-11 02:00+00', 2, '[{"name":"Tea","qty":1,"price":1000}]', '[{"amount":1000}]');
-- a second currency in the same service day
select pg_temp.mk('A', 'o8', timestamptz '2027-03-10 22:00+00', 2, '[{"name":"Pasta","qty":1,"price":2000,"cur":"EUR"}]', '[{"amount":2000,"tip":200}]');
update public.tenants set currency = 'RON' where id = pg_temp.t('A');
-- the floor now: one table busy
insert into public.orders (tenant_id, table_id, status, guest_count, opened_by)
select pg_temp.t('A'), d.id, 'open', 2, pg_temp.u('oa') from public.dining_tables d where d.tenant_id = pg_temp.t('A') and d.label = 'X2';
-- ---- tenant B
select pg_temp.mk('B', 'b1', timestamptz '2027-03-10 19:00+00', 5, '[{"name":"Secret dish","qty":1,"price":77700}]', '[{"amount":77700,"tip":4000}]');
-- ---- tenant L (Service plan) and M (Menu plan) have one bill each
select pg_temp.mk('L', 'l1', timestamptz '2027-03-10 19:00+00', 2, '[{"name":"Soup","qty":1,"price":900}]', '[{"amount":900}]');
-- ---- tenant D (Bucharest, UTC+2, summer time from 03:00 on 2027-03-28): local times
select pg_temp.mk('D', 'd1', timestamp '2027-03-28 01:30' at time zone 'Europe/Bucharest', 2, '[{"name":"Beer","qty":1,"price":1000}]', '[{"amount":1000}]');
select pg_temp.mk('D', 'd2', timestamp '2027-03-28 19:00' at time zone 'Europe/Bucharest', 2, '[{"name":"Beer","qty":2,"price":1000}]', '[{"amount":2000}]');
select pg_temp.mk('D', 'd3', timestamp '2027-03-29 01:30' at time zone 'Europe/Bucharest', 2, '[{"name":"Beer","qty":3,"price":1000}]', '[{"amount":3000}]');
select pg_temp.mk('D', 'd4', timestamp '2027-03-28 02:30' at time zone 'Europe/Bucharest', 2, '[{"name":"Beer","qty":4,"price":1000}]', '[{"amount":4000}]');

-- ---- helpers (as in 022)
create function pg_temp.sid(p_user uuid) returns uuid language sql immutable as $$ select md5(p_user::text)::uuid $$;
create function pg_temp.open_manage_session(p_user uuid) returns uuid language sql security definer as $$
  insert into auth.sessions (id, user_id) values (pg_temp.sid(p_user), p_user) on conflict (id) do nothing;
  insert into private.manage_sessions (user_id, tenant_id, session_id)
  select m.user_id, m.tenant_id, pg_temp.sid(p_user) from public.tenant_members m where m.user_id = p_user
  on conflict (user_id, tenant_id, session_id) do update set issued_at = now(), last_seen_at = now(), revoked_at = null;
  select pg_temp.sid(p_user);
$$;
create function pg_temp.as_uid(p_uid uuid) returns void language plpgsql as $$
begin
  perform pg_temp.open_manage_session(p_uid);
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated', 'session_id', pg_temp.sid(p_uid))::text, true);
  perform set_config('role', 'authenticated', true);
end $$;
create function pg_temp.as_user(p_k text) returns void language sql as $$ select pg_temp.as_uid(pg_temp.u(p_k)) $$;
create function pg_temp.drop_sessions(p_uid uuid) returns void language sql security definer as $$
  delete from private.manage_sessions where user_id = p_uid $$;
create function pg_temp.as_user_nosession(p_k text) returns void language plpgsql as $$
begin
  perform pg_temp.drop_sessions(pg_temp.u(p_k));
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(p_k), 'role', 'authenticated', 'session_id', pg_temp.sid(pg_temp.u(p_k)))::text, true);
  perform set_config('role', 'authenticated', true);
end $$;
create function pg_temp.as_anon() returns void language sql as $$
  select set_config('request.jwt.claims', '', true), set_config('role', 'anon', true);
$$;
create function pg_temp.try(p_sql text) returns text language plpgsql as $$
declare s text; m text; d text;
begin
  execute p_sql;
  return 'ok';
exception when others then
  get stacked diagnostics m = message_text, d = pg_exception_detail;
  s := sqlstate;
  return s || '/' || m || '/' || coalesce(d, '');
end $$;
create function pg_temp.sd(p_t text, p_day date) returns jsonb language sql as $$ select public.stats_day(pg_temp.t(p_t), p_day) $$;
create function pg_temp.sr(p_t text, p_from date, p_to date) returns jsonb language sql as $$ select public.stats_range(pg_temp.t(p_t), p_from, p_to) $$;
-- the block of one currency in a result
create function pg_temp.cur(p_j jsonb, p_c text) returns jsonb language sql as $$
  select b from jsonb_array_elements(p_j -> 'currencies') b where b ->> 'currency' = p_c $$;

-- ================================================================== definitions and grants
select is((select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname in ('stats_day', 'stats_range') and p.prosecdef and p.proconfig = array['search_path=""']),
          2, 'both definers are security definer with an empty search_path');
select is((select has_function_privilege('anon', 'public.stats_day(uuid, date)', 'execute') or has_function_privilege('anon', 'public.stats_range(uuid, date, date)', 'execute')),
          false, 'anon cannot execute them');
select is((select has_function_privilege('authenticated', 'public.stats_day(uuid, date)', 'execute') and has_function_privilege('authenticated', 'public.stats_range(uuid, date, date)', 'execute')),
          true, 'authenticated can');
select is((select bool_or(has_function_privilege(r, f, 'execute'))
           from unnest(array['anon', 'authenticated', 'service_role']) r,
                unnest(array['private.stats_orders(uuid, date, date)', 'private.stats_items(uuid, date, date)', 'private.service_day_local(uuid, timestamp)',
                              'private.seed_demo_closed_orders(uuid)', 'private.seed_demo_open_orders(uuid)']) f),
          false, 'the private helpers are closed to clients');
select is((select count(*)::int from pg_indexes where schemaname = 'public' and tablename = 'payments' and indexdef like '%(tenant_id, created_at)%'), 1,
          'index payments (tenant_id, created_at)');
select is((select count(*)::int from pg_indexes where schemaname = 'public' and tablename = 'orders' and indexdef like '%(tenant_id, closed_at)%'), 1,
          'index orders (tenant_id, closed_at)');

-- ================================================================== the day: numbers, voids, currencies
select pg_temp.as_user('oa');
select set_config('t.a10', pg_temp.sd('A', date '2027-03-10')::text, false);
select is((select jsonb_array_length(current_setting('t.a10')::jsonb -> 'currencies')), 2, 'two currencies on 03-10: two blocks');
select is((select array_agg(b ->> 'currency' order by b ->> 'currency') from jsonb_array_elements(current_setting('t.a10')::jsonb -> 'currencies') b),
          array['EUR', 'RON'], 'EUR and RON, ordered');
select is(pg_temp.cur(current_setting('t.a10')::jsonb, 'RON') - 'hours' - 'top_items',
  '{"currency":"RON","revenue_minor":15500,"tips_minor":600,"bills":4,"covers":10,"avg_bill_minor":3875,"avg_per_cover_minor":1550}'::jsonb,
  'RON: revenue, tips, bills, covers and averages; the voided payment and the bill with only a voided payment are out, EUR is not added');
select is(pg_temp.cur(current_setting('t.a10')::jsonb, 'EUR') - 'hours' - 'top_items',
  '{"currency":"EUR","revenue_minor":2000,"tips_minor":200,"bills":1,"covers":2,"avg_bill_minor":2000,"avg_per_cover_minor":1000}'::jsonb,
  'EUR is its own block');
select is(pg_temp.cur(current_setting('t.a10')::jsonb, 'RON') -> 'top_items',
  '[{"name":"Beer","quantity":5},{"name":"Pizza","quantity":3},{"name":"Cake","quantity":1}]'::jsonb,
  'top items by quantity: voided line (Soup) and the unpaid bill (Lobster) excluded, no EUR item');
select is(pg_temp.cur(current_setting('t.a10')::jsonb, 'EUR') -> 'top_items', '[{"name":"Pasta","quantity":1}]'::jsonb, 'EUR top items');
select is(pg_temp.cur(current_setting('t.a10')::jsonb, 'RON') -> 'hours',
  '[{"hour":1,"revenue_minor":2000,"tips_minor":100,"bills":1},{"hour":19,"revenue_minor":6000,"tips_minor":500,"bills":1},{"hour":20,"revenue_minor":6000,"tips_minor":0,"bills":1},{"hour":21,"revenue_minor":1500,"tips_minor":0,"bills":1}]'::jsonb,
  'revenue by local hour of closing (the 01:30 close is hour 1 of the 03-10 service day)');
select is((current_setting('t.a10')::jsonb ->> 'tables_total')::int, 2, 'tables: the archived one is not counted');
select is((current_setting('t.a10')::jsonb ->> 'tables_occupied')::int, 1, 'tables occupied now: one open order');
select is(current_setting('t.a10')::jsonb ->> 'timezone', 'UTC', 'the timezone is returned');
select ok((current_setting('t.a10')::jsonb ->> 'computed_at') is not null, 'computed_at is returned');
select is(current_setting('t.a10')::jsonb ->> 'day', '2027-03-10', 'the day is echoed');
select is((select count(*)::int from jsonb_object_keys(current_setting('t.a10')::jsonb -> 'currencies' -> 0)), 9,
  'a block has exactly the documented keys (aggregates only: no ids, no names of staff or guests)');
-- the service-day boundary
select is(pg_temp.cur(pg_temp.sd('A', date '2027-03-11'), 'RON') - 'hours' - 'top_items',
  '{"currency":"RON","revenue_minor":2000,"tips_minor":0,"bills":2,"covers":4,"avg_bill_minor":1000,"avg_per_cover_minor":500}'::jsonb,
  '03-11: the 17:00 close (outside every row) and the 02:00 close (the row ended) are the calendar day; the 01:30 close is not here');
select is(pg_temp.cur(pg_temp.sd('A', date '2027-03-11'), 'EUR'), null, 'no EUR bill on 03-11: no EUR block');
-- the empty day
select is(pg_temp.sd('A', date '2027-03-20') -> 'currencies', '[]'::jsonb, 'an empty day: no blocks');
reset role;
select pg_temp.as_user('oe');
select is((pg_temp.sd('E', date '2027-03-10') ->> 'tables_total')::int, 2, 'a tenant with no orders at all: empty blocks, tables counted');
select is(pg_temp.sd('E', date '2027-03-10') -> 'currencies', '[]'::jsonb, 'no orders: empty');
reset role;

-- ================================================================== DST: Europe/Bucharest, 2027-03-28
select pg_temp.as_user('od');
select is((pg_temp.cur(pg_temp.sd('D', date '2027-03-27'), 'RON') ->> 'bills')::int, 1, 'DST: 03-28 01:30 local (before the gap) is the service day 03-27');
select is((pg_temp.cur(pg_temp.sd('D', date '2027-03-28'), 'RON') ->> 'bills')::int, 3, 'DST: 19:00, 02:30 (outside rows) and 03-29 01:30 (after the change) are 03-28');
select is((pg_temp.cur(pg_temp.sd('D', date '2027-03-28'), 'RON') ->> 'revenue_minor')::int, 9000, 'DST day revenue');
select is((pg_temp.cur(pg_temp.sd('D', date '2027-03-29'), 'RON') ->> 'bills'), null, 'DST: nothing on 03-29');
reset role;

-- ================================================================== the range
select pg_temp.as_user('ma');
select set_config('t.r', pg_temp.sr('A', date '2027-03-10', date '2027-03-11')::text, false);
select is(pg_temp.cur(current_setting('t.r')::jsonb, 'RON') -> 'totals',
  '{"revenue_minor":17500,"tips_minor":600,"bills":6,"covers":14,"avg_bill_minor":2917,"avg_per_cover_minor":1250}'::jsonb,
  'range totals per currency (the currencies are not added)');
select is(pg_temp.cur(current_setting('t.r')::jsonb, 'RON') -> 'days',
  '[{"day":"2027-03-10","revenue_minor":15500,"tips_minor":600,"bills":4,"covers":10,"avg_bill_minor":3875,"avg_per_cover_minor":1550},{"day":"2027-03-11","revenue_minor":2000,"tips_minor":0,"bills":2,"covers":4,"avg_bill_minor":1000,"avg_per_cover_minor":500}]'::jsonb,
  'the days of the range, with the same numbers per day');
select is(pg_temp.cur(current_setting('t.r')::jsonb, 'EUR') -> 'totals' ->> 'revenue_minor', '2000', 'EUR total on its own');
select is(pg_temp.cur(current_setting('t.r')::jsonb, 'RON') -> 'top_items' -> 0, '{"name":"Beer","quantity":5}'::jsonb, 'range top items');
select is(current_setting('t.r')::jsonb ->> 'from', '2027-03-10', 'from is echoed');
select is(pg_temp.sr('A', date '2027-03-01', date '2027-03-31') -> 'currencies' -> 0 -> 'days' -> 0 ->> 'day', '2027-03-10', 'a 31-day range is allowed');
select is(pg_temp.sr('A', date '2027-02-01', date '2027-02-05') -> 'currencies', '[]'::jsonb, 'an empty range: no blocks');
select is(pg_temp.try($$select public.stats_range('23000000-0000-0000-0000-000000000001', date '2027-03-01', date '2027-04-01')$$), '22023/invalid_input/range', 'a 32-day range is refused');
select is(pg_temp.try($$select public.stats_range('23000000-0000-0000-0000-000000000001', date '2027-03-05', date '2027-03-01')$$), '22023/invalid_input/range', 'from after to is refused');
select is(pg_temp.try($$select public.stats_range('23000000-0000-0000-0000-000000000001', null, date '2027-03-01')$$), '22023/invalid_input/range', 'a null from is refused');
select is(pg_temp.try($$select public.stats_day('23000000-0000-0000-0000-000000000001', null)$$), '22023/invalid_input/day', 'a null day is refused');
select is(pg_temp.try($$select public.stats_day('23000000-0000-0000-0000-000000000001', date '5874897-12-31')$$), '22023/invalid_input/day', 'a day near the end of time is refused, not an overflow');
reset role;

-- ================================================================== roles, session, plan, tenants
create temp table calls (k text, sql text);
grant select on calls to public;
insert into calls
select 'day', format($$select public.stats_day(%L, date '2027-03-10')$$, pg_temp.t('A'))
union all select 'range', format($$select public.stats_range(%L, date '2027-03-10', date '2027-03-11')$$, pg_temp.t('A'));

select pg_temp.as_user('oa');
select is((select count(*)::int from calls where pg_temp.try(sql) <> 'ok'), 0, 'owner: both work');
reset role;
select pg_temp.as_user('ma');
select is((select count(*)::int from calls where pg_temp.try(sql) <> 'ok'), 0, 'manager: both work');
reset role;
select pg_temp.as_user('wa');
select is((select count(*)::int from calls where pg_temp.try(sql) not like '42501/forbidden/%'), 0, 'waiter: refused');
reset role;
select pg_temp.as_user('ha');
select is((select count(*)::int from calls where pg_temp.try(sql) not like '42501/forbidden/%'), 0, 'host: refused');
reset role;
select pg_temp.as_user('ka');
select is((select count(*)::int from calls where pg_temp.try(sql) not like '42501/forbidden/%'), 0, 'kitchen: refused');
reset role;
select pg_temp.as_user_nosession('ma');
select is((select count(*)::int from calls where pg_temp.try(sql) <> 'MG017/reauth_required/reauth'), 0, 'a manager without a manage session: MG017 on both');
reset role;
select pg_temp.as_user_nosession('oa');
select is((select count(*)::int from calls where pg_temp.try(sql) <> 'MG017/reauth_required/reauth'), 0, 'an owner without a manage session: MG017 on both');
reset role;
select pg_temp.as_anon();
select is((select count(*)::int from calls where pg_temp.try(sql) not like '42501/permission denied for function stats_%'), 0, 'anonymous: permission denied');
reset role;
-- tenant isolation
select pg_temp.as_user('ob');
select is((select count(*)::int from calls where pg_temp.try(sql) not like '42501/forbidden/%'), 0, 'the owner of tenant B cannot read tenant A');
select is((pg_temp.cur(pg_temp.sd('B', date '2027-03-10'), 'RON') ->> 'revenue_minor')::int, 77700, 'tenant B reads its own numbers');
select is(pg_temp.cur(pg_temp.sd('B', date '2027-03-10'), 'RON') -> 'top_items', '[{"name":"Secret dish","quantity":1}]'::jsonb, 'and only its own items');
select is(pg_temp.try($$select public.stats_day('00000000-0000-0000-0000-00000000dead', date '2027-03-10')$$), '42501/forbidden/', 'an unknown tenant is refused like a foreign one');
reset role;
select pg_temp.as_user('oa');
select is((pg_temp.cur(pg_temp.sd('A', date '2027-03-10'), 'RON') ->> 'revenue_minor')::int, 15500, 'tenant A sees no revenue of B in its numbers');
reset role;
-- plans: Service has stats_basic only; Menu has neither
select pg_temp.as_user('ol');
select is(pg_temp.try(format($$select public.stats_day(%L, date '2027-03-10')$$, pg_temp.t('L'))), 'ok', 'Service plan: stats_day works');
select is((pg_temp.cur(pg_temp.sd('L', date '2027-03-10'), 'RON') ->> 'revenue_minor')::int, 900, 'Service plan: its numbers');
select is(pg_temp.try(format($$select public.stats_range(%L, date '2027-03-10', date '2027-03-11')$$, pg_temp.t('L'))), 'PL001/feature_not_in_plan/stats_full', 'Service plan: Week and Month are PL001 (detail stats_full)');
reset role;
select pg_temp.as_user('om');
select is(pg_temp.try(format($$select public.stats_day(%L, date '2027-03-10')$$, pg_temp.t('M'))), 'PL001/feature_not_in_plan/stats_basic', 'Menu plan: stats_day is PL001 (detail stats_basic)');
select is(pg_temp.try(format($$select public.stats_range(%L, date '2027-03-10', date '2027-03-11')$$, pg_temp.t('M'))), 'PL001/feature_not_in_plan/stats_full', 'Menu plan: stats_range is PL001 (detail stats_full)');
reset role;
-- the gate runs before the input check
select pg_temp.as_user('wa');
select is(pg_temp.try(format($$select public.stats_range(%L, null, null)$$, pg_temp.t('A'))), '42501/forbidden/', 'a waiter with bad input gets forbidden, not invalid_input');
reset role;
-- no direct reads of the rows
select pg_temp.as_user('ma');
select is(pg_temp.try($$select count(*) from private.manage_sessions$$), '42501/permission denied for table manage_sessions/', 'private tables stay closed');
reset role;

-- ================================================================== the demo
create function pg_temp.demo_today() returns date language sql security definer as $$
  select private.service_day_local('10000000-0000-0000-0000-000000000001', now() at time zone 'Europe/Bucharest') $$;
create function pg_temp.demo_manager() returns uuid language sql security definer as $$
  select user_id from public.tenant_members where tenant_id = '10000000-0000-0000-0000-000000000001' and role = 'manager' order by user_id limit 1 $$;
select pg_temp.as_uid(pg_temp.demo_manager());
select set_config('t.demo', public.stats_day('10000000-0000-0000-0000-000000000001', pg_temp.demo_today())::text, false);
reset role;
select is((current_setting('t.demo')::jsonb -> 'currencies' -> 0 ->> 'bills')::int, 5, 'demo: five closed bills in today''s service day');
select is((current_setting('t.demo')::jsonb -> 'currencies' -> 0 ->> 'tips_minor')::int, 2500, 'demo: tips 500 + 1200 + 800');
select cmp_ok((current_setting('t.demo')::jsonb -> 'currencies' -> 0 ->> 'revenue_minor')::int, '>', 0, 'demo: revenue is not zero');
select is(current_setting('t.demo')::jsonb -> 'currencies' -> 0 ->> 'currency', 'RON', 'demo: RON');
select is(jsonb_array_length(current_setting('t.demo')::jsonb -> 'currencies' -> 0 -> 'top_items'), 5, 'demo: five top items');
select is((current_setting('t.demo')::jsonb ->> 'tables_occupied')::int, 4, 'demo: the four open sample orders occupy four tables');
select is((select array_agg(number order by number) from public.orders where tenant_id = '10000000-0000-0000-0000-000000000001' and status = 'open'),
          array[1, 2, 3, 4], 'demo: the open orders keep the numbers 1 to 4');
-- a visitor edits the history, the nightly reset restores it
delete from public.payment_lines where tenant_id = '10000000-0000-0000-0000-000000000001';
delete from public.payments where tenant_id = '10000000-0000-0000-0000-000000000001' and tip_minor > 0;
select lives_ok($$select private.reset_demo_tenant('10000000-0000-0000-0000-000000000001')$$, 'the nightly reset runs');
select pg_temp.as_uid(pg_temp.demo_manager());
select set_config('t.demo2', public.stats_day('10000000-0000-0000-0000-000000000001', pg_temp.demo_today())::text, false);
reset role;
select is(current_setting('t.demo2')::jsonb -> 'currencies' -> 0 ->> 'tips_minor', '2500', 'after the reset the demo has its tips again');
select is(current_setting('t.demo2')::jsonb -> 'currencies' -> 0 ->> 'bills', '5', 'and its five bills (not ten)');
select lives_ok($$select private.seed_demo_orders('10000000-0000-0000-0000-000000000001')$$, 'seeding again is a no-op');
select is((select count(*)::int from public.orders where tenant_id = '10000000-0000-0000-0000-000000000001' and status = 'closed'), 5, 'still five closed orders');
select throws_ok($$select private.seed_demo_closed_orders('23000000-0000-0000-0000-000000000001')$$, 'PL004', 'not_demo_tenant', 'a normal tenant gets no demo orders');
select is((select count(*)::int from public.orders where tenant_id = '10000000-0000-0000-0000-000000000001' and status = 'closed'
           and private.service_day_local(tenant_id, closed_at at time zone 'Europe/Bucharest') = pg_temp.demo_today()), 5, 'all five closed in today''s service day');

select * from finish();
rollback;
