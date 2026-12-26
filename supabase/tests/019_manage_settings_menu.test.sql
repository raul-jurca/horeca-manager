-- Spec 006 (manage), part 006b, task B1: restaurant settings and the menu.
--   profile (owner-only timezone and country, MG008), money display, opening hours (MG001, one whole-week validation,
--   open periods shared with the TypeScript twin through packages/shared/src/hours-cases.ts), the spec 004 and 005
--   amendments (an all-day restaurant), menu categories and items (MG002, archive vs delete, the star), archived
--   exclusions and refusals, the revoked direct grants (Q-X) and the demo reset.
--
-- try(sql) runs a statement as the current persona and returns 'ok' or 'SQLSTATE/message/detail', so one assertion
-- checks the code, the message and the detail. A refused call rolls its own effects back (a sub-transaction).
begin;
select no_plan();

-- ================================================================== fixtures (as postgres)
create temp table ids (k text primary key, id uuid not null);
grant select on ids to public;
-- users: 19110000-...-NNNNNNNNNNNN, tenants: 19000000-...-NNNNNNNNNNNN
insert into ids
select k, ('19110000-0000-0000-0000-' || lpad((row_number() over (order by k))::text, 12, '0'))::uuid
from unnest(array['oa', 'ma', 'ha', 'wa', 'ka', 'ob', 'mb', 'mm', 'oz', 'mz', 'orr', 'stranger']) as k;
insert into ids
select 't_' || k, ('19000000-0000-0000-0000-' || lpad((row_number() over (order by k))::text, 12, '0'))::uuid
from unnest(array['A', 'B', 'M', 'Z', 'H', 'R', 'Q']) as k;
create function pg_temp.u(p_k text) returns uuid language sql stable as $$ select id from ids where k = p_k $$;
create function pg_temp.t(p_k text) returns uuid language sql stable as $$ select id from ids where k = 't_' || p_k $$;

insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at)
select i.id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', i.k || '@ms.local', now()
from ids i where i.k !~ '^t_';

-- H is the scratch tenant of the period cases (UTC, no members); R has bookings, Q the queue
insert into public.tenants (id, slug, name, plan_code, is_demo, timezone) values
  (pg_temp.t('A'), 'ms-a', 'Ms A', 'full', false, 'Europe/Bucharest'),
  (pg_temp.t('B'), 'ms-b', 'Ms B', 'full', false, 'Europe/Bucharest'),
  (pg_temp.t('M'), 'ms-m', 'Ms M', 'menu', false, 'Europe/Bucharest'),
  (pg_temp.t('Z'), 'ms-z', 'Ms Z', 'full', false, 'Europe/Bucharest'),
  (pg_temp.t('H'), 'ms-h', 'Ms H', 'full', false, 'UTC'),
  (pg_temp.t('R'), 'ms-r', 'Ms R', 'full', false, 'UTC'),
  (pg_temp.t('Q'), 'ms-q', 'Ms Q', 'full', false, 'UTC');
insert into public.tenant_members (tenant_id, user_id, role, display_name) values
  (pg_temp.t('A'), pg_temp.u('oa'), 'owner', 'Olga'),
  (pg_temp.t('A'), pg_temp.u('ma'), 'manager', 'Mara'),
  (pg_temp.t('A'), pg_temp.u('ha'), 'host', 'Hana'),
  (pg_temp.t('A'), pg_temp.u('wa'), 'waiter', 'Wanda'),
  (pg_temp.t('A'), pg_temp.u('ka'), 'kitchen', 'Kai'),
  (pg_temp.t('B'), pg_temp.u('ob'), 'owner', 'Bea'),
  (pg_temp.t('B'), pg_temp.u('mb'), 'manager', 'Ben'),
  (pg_temp.t('M'), pg_temp.u('mm'), 'manager', 'Mia'),
  (pg_temp.t('Z'), pg_temp.u('oz'), 'owner', 'Zed'),
  (pg_temp.t('Z'), pg_temp.u('mz'), 'manager', 'Zoe'),
  (pg_temp.t('R'), pg_temp.u('orr'), 'owner', 'Rae');

-- A: two categories, three items, an area and a table with an open order on the soup
insert into public.menu_categories (id, tenant_id, name, sort_order, station) values
  ('19c00000-0000-0000-0000-00000000000a', pg_temp.t('A'), 'Mains', 1, 'kitchen'),
  ('19c00000-0000-0000-0000-00000000000b', pg_temp.t('A'), 'Drinks', 2, 'bar'),
  ('19c00000-0000-0000-0000-00000000000c', pg_temp.t('B'), 'Mains B', 1, 'kitchen');
insert into public.menu_items (id, tenant_id, category_id, name, description, price_minor, sort_order, allergens) values
  ('19e00000-0000-0000-0000-000000000001', pg_temp.t('A'), '19c00000-0000-0000-0000-00000000000a', 'Schnitzel', 'Crumbed', 4500, 1, '{gluten,eggs}'),
  ('19e00000-0000-0000-0000-000000000002', pg_temp.t('A'), '19c00000-0000-0000-0000-00000000000a', 'Soup', null, 1500, 2, '{}'),
  ('19e00000-0000-0000-0000-000000000003', pg_temp.t('A'), '19c00000-0000-0000-0000-00000000000b', 'Cola', null, 600, 1, '{}'),
  ('19e00000-0000-0000-0000-000000000009', pg_temp.t('B'), '19c00000-0000-0000-0000-00000000000c', 'Schnitzel B', null, 4000, 1, '{}');
insert into public.areas (id, tenant_id, name) values
  ('19a00000-0000-0000-0000-000000000001', pg_temp.t('A'), 'Hall'),
  ('19a00000-0000-0000-0000-000000000002', pg_temp.t('Z'), 'Hall Z'),
  ('19a00000-0000-0000-0000-000000000003', pg_temp.t('R'), 'Hall R'),
  ('19a00000-0000-0000-0000-000000000004', pg_temp.t('Q'), 'Hall Q');
insert into public.dining_tables (id, tenant_id, area_id, label, seats) values
  ('19d00000-0000-0000-0000-000000000001', pg_temp.t('A'), '19a00000-0000-0000-0000-000000000001', 'T1', 4),
  ('19d00000-0000-0000-0000-000000000002', pg_temp.t('Z'), '19a00000-0000-0000-0000-000000000002', 'Z1', 4),
  ('19d00000-0000-0000-0000-000000000003', pg_temp.t('Z'), '19a00000-0000-0000-0000-000000000002', 'Z2', 4),
  ('19d00000-0000-0000-0000-000000000004', pg_temp.t('R'), '19a00000-0000-0000-0000-000000000003', 'R1', 4),
  ('19d00000-0000-0000-0000-000000000005', pg_temp.t('Q'), '19a00000-0000-0000-0000-000000000004', 'Q1', 4);
insert into public.orders (id, tenant_id, table_id, guest_count, opened_by) values
  ('19b00000-0000-0000-0000-000000000001', pg_temp.t('A'), '19d00000-0000-0000-0000-000000000001', 2, pg_temp.u('wa'));
insert into public.order_lines (id, tenant_id, order_id, menu_item_id, name, unit_price_minor, currency, station, quantity, client_key) values
  ('19f00000-0000-0000-0000-000000000001', pg_temp.t('A'), '19b00000-0000-0000-0000-000000000001', '19e00000-0000-0000-0000-000000000002', 'Soup', 1500, 'RON', 'kitchen', 2, gen_random_uuid());

-- A's hours: Monday to Friday 11:00-23:00 (B has its own, to prove a replace never reaches another tenant)
insert into public.opening_hours (tenant_id, weekday, opens_at, closes_at)
select pg_temp.t('A'), d, '11:00', '23:00' from generate_series(0, 4) d;
insert into public.opening_hours (tenant_id, weekday, opens_at, closes_at)
select pg_temp.t('B'), d, '10:00', '22:00' from generate_series(0, 6) d;

-- ---- helpers
-- a live manage session (issue #167): one fixed JWT session id per user, opened in every tenant the user belongs to
create function pg_temp.sid(p_user uuid) returns uuid language sql immutable as $$ select md5(p_user::text)::uuid $$;
create function pg_temp.open_manage_session(p_user uuid) returns uuid language sql security definer as $$
  insert into auth.sessions (id, user_id) values (pg_temp.sid(p_user), p_user) on conflict (id) do nothing;
  insert into private.manage_sessions (user_id, tenant_id, session_id)
  select m.user_id, m.tenant_id, pg_temp.sid(p_user) from public.tenant_members m where m.user_id = p_user
  on conflict (user_id, tenant_id, session_id) do update set issued_at = now(), last_seen_at = now(), revoked_at = null;
  select pg_temp.sid(p_user);
$$;
create function pg_temp.as_user(p_k text) returns void language plpgsql as $$
declare v uuid := pg_temp.u(p_k);
begin
  perform pg_temp.open_manage_session(v);
  perform set_config('request.jwt.claims', json_build_object('sub', v, 'role', 'authenticated', 'session_id', pg_temp.sid(v))::text, true);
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
create function pg_temp.tz_of(p_t text) returns text language sql security definer as $$ select timezone from public.tenants where id = pg_temp.t(p_t) $$;
create function pg_temp.hours_of(p_t text) returns text language sql security definer as $$
  select coalesce(string_agg(weekday || ' ' || to_char(opens_at, 'HH24:MI') || '-' || to_char(closes_at, 'HH24:MI'), ', ' order by weekday, opens_at), '')
  from public.opening_hours where tenant_id = pg_temp.t(p_t) $$;
create function pg_temp.hour_ids(p_t text) returns text language sql security definer as $$
  select coalesce(string_agg(id::text, ',' order by id), '') from public.opening_hours where tenant_id = pg_temp.t(p_t) $$;
create function pg_temp.item_names(p_cat uuid) returns text language sql security definer as $$
  select coalesce(string_agg(name, ',' order by sort_order, created_at, id), '') from public.menu_items where category_id = p_cat and archived_at is null $$;
create function pg_temp.cat_names(p_t text) returns text language sql security definer as $$
  select coalesce(string_agg(name, ',' order by sort_order, created_at, id), '') from public.menu_categories where tenant_id = pg_temp.t(p_t) $$;
create function pg_temp.item_id(p_t text, p_name text) returns uuid language sql security definer as $$
  select id from public.menu_items where tenant_id = pg_temp.t(p_t) and name = p_name order by created_at desc limit 1 $$;
create function pg_temp.cat_id(p_t text, p_name text) returns uuid language sql security definer as $$
  select id from public.menu_categories where tenant_id = pg_temp.t(p_t) and name = p_name limit 1 $$;
create function pg_temp.fmt(p_t timestamptz) returns text language sql immutable as $$
  select case when p_t is null then 'null' else to_char(p_t at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') end $$;

-- the demo restaurant as seeded, before anything below touches it (the reset test compares with it)
create function pg_temp.demo_projection() returns text language sql security definer as $$
  select md5(string_agg(x, E'\n' order by x)) || '|' || count(*) from (
    select 't|' || (to_jsonb(t) - 'created_at' - 'updated_at')::text as x from public.tenants t where t.slug = 'bistro'
    union all select 'c|' || (to_jsonb(r) - 'created_at' - 'updated_at')::text from public.menu_categories r where r.tenant_id = '10000000-0000-0000-0000-000000000001'
    union all select 'i|' || (to_jsonb(r) - 'created_at' - 'updated_at')::text from public.menu_items r where r.tenant_id = '10000000-0000-0000-0000-000000000001'
    union all select 'h|' || (to_jsonb(r) - 'created_at' - 'updated_at')::text from public.opening_hours r where r.tenant_id = '10000000-0000-0000-0000-000000000001'
  ) q
$$;
select set_config('t.demo0', pg_temp.demo_projection(), false);

-- ================================================================== grants and shape
select is(
  (select array_agg(p.proname::text order by p.proname) from pg_proc p where p.pronamespace = 'public'::regnamespace
   and p.proname in ('manage_update_profile', 'set_tenant_money_display', 'manage_replace_hours', 'manage_upsert_category',
     'manage_move_category', 'manage_delete_category', 'manage_upsert_item', 'manage_move_item', 'manage_delete_item', 'manage_set_item_featured')
   and p.prosecdef and p.proconfig @> array['search_path=""'] and has_function_privilege('authenticated', p.oid, 'execute')
   and not has_function_privilege('anon', p.oid, 'execute') and not has_function_privilege('public', p.oid, 'execute')),
  array['manage_delete_category', 'manage_delete_item', 'manage_move_category', 'manage_move_item', 'manage_replace_hours', 'manage_set_item_featured',
        'manage_update_profile', 'manage_upsert_category', 'manage_upsert_item', 'set_tenant_money_display'],
  'the ten writers are security definers with an empty search_path, executable by authenticated only');
select is((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace
   and p.proname in ('manage_update_profile', 'set_tenant_money_display', 'manage_replace_hours', 'manage_upsert_category',
     'manage_move_category', 'manage_delete_category', 'manage_upsert_item', 'manage_move_item', 'manage_delete_item', 'manage_set_item_featured')), 10, 'and have no overloads');
select is((select count(*)::int from pg_proc p where p.pronamespace = 'private'::regnamespace
   and p.proname in ('hours_period_end', 'hours_period_end_local', 'hours_overlap_weekday', 'hours_validate', 'menu_begin', 'manage_text_ok')
   and (has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('anon', p.oid, 'execute'))), 0,
  'the private helpers are not executable by clients');
select ok(not (select relforcerowsecurity from pg_class where oid = 'public.menu_items'::regclass) and (select relrowsecurity from pg_class where oid = 'public.menu_items'::regclass), 'RLS stays on for menu_items');
select is((select count(*)::int from pg_policies where schemaname = 'public' and tablename in ('menu_items', 'menu_categories', 'opening_hours') and cmd <> 'SELECT'), 0, 'the three tables have no write policy left (definers only)');
select is((select count(*)::int from pg_policies where schemaname = 'public' and tablename = 'tenants' and cmd <> 'SELECT'), 0, 'nor does tenants');

-- ================================================================== grants revoked (Q-X): every role, every table
create temp table direct_writes (label text, sql text);
grant select on direct_writes to public;
insert into direct_writes values
  ('insert category', $$insert into public.menu_categories (tenant_id, name) values ('19000000-0000-0000-0000-000000000001', 'Direct')$$),
  ('update category', $$update public.menu_categories set name = 'Direct'$$),
  ('delete category', $$delete from public.menu_categories$$),
  ('insert item', $$insert into public.menu_items (tenant_id, category_id, name, price_minor) values ('19000000-0000-0000-0000-000000000001', '19c00000-0000-0000-0000-00000000000a', 'Direct', 1)$$),
  ('update item name', $$update public.menu_items set name = 'Direct'$$),
  ('update item price', $$update public.menu_items set price_minor = 1$$),
  ('update item available', $$update public.menu_items set available = false$$),
  ('update item labels', $$update public.menu_items set allergens = '{}'$$),
  ('update item archived_at', $$update public.menu_items set archived_at = now()$$),
  ('update item featured', $$update public.menu_items set featured = true$$),
  ('update item currency', $$update public.menu_items set currency = 'RON'$$),
  ('delete item', $$delete from public.menu_items$$),
  ('insert hours', $$insert into public.opening_hours (tenant_id, weekday, opens_at, closes_at) values ('19000000-0000-0000-0000-000000000001', 6, '10:00', '12:00')$$),
  ('update hours', $$update public.opening_hours set closes_at = '23:30'$$),
  ('delete hours', $$delete from public.opening_hours$$),
  ('update tenant name', $$update public.tenants set name = 'Direct'$$),
  ('update tenant timezone', $$update public.tenants set timezone = 'UTC'$$),
  ('update tenant phone', $$update public.tenants set phone = '+40 21 555 0100'$$),
  ('update tenant money', $$update public.tenants set currency_symbol = 'X'$$);
select pg_temp.as_user('oa');
select is((select count(*)::int from direct_writes where pg_temp.try(sql) not like '42501/%'), 0, 'owner of A: every direct write is refused with 42501');
reset role; select pg_temp.as_user('ma');
select is((select count(*)::int from direct_writes where pg_temp.try(sql) not like '42501/%'), 0, 'manager of A: every direct write is refused with 42501');
reset role; select pg_temp.as_user('ha');
select is((select count(*)::int from direct_writes where pg_temp.try(sql) not like '42501/%'), 0, 'host of A: every direct write is refused with 42501');
reset role; select pg_temp.as_user('wa');
select is((select count(*)::int from direct_writes where pg_temp.try(sql) not like '42501/%'), 0, 'waiter of A: every direct write is refused with 42501');
reset role; select pg_temp.as_user('ka');
select is((select count(*)::int from direct_writes where pg_temp.try(sql) not like '42501/%'), 0, 'kitchen of A: every direct write is refused with 42501');
reset role; select pg_temp.as_user('mb');
select is((select count(*)::int from direct_writes where pg_temp.try(sql) not like '42501/%'), 0, 'manager of B: every direct write is refused with 42501');
reset role; select pg_temp.as_anon();
select is((select count(*)::int from direct_writes where pg_temp.try(sql) not like '42501/%'), 0, 'anonymous: every direct write is refused with 42501');
reset role;
select is((select count(*)::int from information_schema.role_table_grants where table_schema = 'public' and table_name in ('menu_categories', 'menu_items', 'opening_hours', 'tenants') and grantee in ('anon', 'authenticated') and privilege_type in ('INSERT', 'UPDATE', 'DELETE')), 0, 'no table-level write grant on the four tables');
select is((select count(*)::int from information_schema.column_privileges where table_schema = 'public' and table_name in ('menu_categories', 'menu_items', 'opening_hours', 'tenants') and grantee in ('anon', 'authenticated') and privilege_type in ('INSERT', 'UPDATE')), 0, 'and no column-level one (the hardening update (currency) grant included)');
select is((select count(*)::int from information_schema.role_table_grants where table_schema = 'public' and table_name in ('menu_categories', 'menu_items', 'opening_hours') and grantee in ('anon', 'authenticated') and privilege_type = 'SELECT'), 6, 'reads stay granted (public data)');

-- ================================================================== every writer: roles, tenants, anonymous
create temp table calls (label text, sql text);
grant select on calls to public;
insert into calls values
  ('get_profile', $$select public.manage_get_profile('19000000-0000-0000-0000-000000000001')$$),
  ('update_profile', $$select public.manage_update_profile('19000000-0000-0000-0000-000000000001', 'X', null, null, null)$$),
  ('money_display', $$select public.set_tenant_money_display('19000000-0000-0000-0000-000000000001', 'x', 'suffix', true, ',', '.')$$),
  ('replace_hours', $$select public.manage_replace_hours('19000000-0000-0000-0000-000000000001', '[]')$$),
  ('upsert_category', $$select public.manage_upsert_category('19000000-0000-0000-0000-000000000001', null, 'X', 'bar')$$),
  ('move_category', $$select public.manage_move_category('19000000-0000-0000-0000-000000000001', '19c00000-0000-0000-0000-00000000000a', 1)$$),
  ('delete_category', $$select public.manage_delete_category('19000000-0000-0000-0000-000000000001', '19c00000-0000-0000-0000-00000000000b')$$),
  ('upsert_item', $$select public.manage_upsert_item('19000000-0000-0000-0000-000000000001', null, '19c00000-0000-0000-0000-00000000000a', 'X', null, 1, null, null, null, null)$$),
  ('move_item', $$select public.manage_move_item('19000000-0000-0000-0000-000000000001', '19e00000-0000-0000-0000-000000000001', 1)$$),
  ('set_item_featured', $$select public.manage_set_item_featured('19000000-0000-0000-0000-000000000001', '19e00000-0000-0000-0000-000000000001', true)$$),
  ('delete_item', $$select public.manage_delete_item('19000000-0000-0000-0000-000000000001', '19e00000-0000-0000-0000-000000000003')$$);
select pg_temp.as_user('ha');
select is((select count(*)::int from calls where pg_temp.try(sql) not like '42501/%'), 0, 'host: every writer is refused (42501)');
reset role; select pg_temp.as_user('wa');
select is((select count(*)::int from calls where pg_temp.try(sql) not like '42501/%'), 0, 'waiter: every writer is refused (42501)');
reset role; select pg_temp.as_user('ka');
select is((select count(*)::int from calls where pg_temp.try(sql) not like '42501/%'), 0, 'kitchen: every writer is refused (42501)');
reset role; select pg_temp.as_user('mb');
select is((select count(*)::int from calls where pg_temp.try(sql) not like '42501/%'), 0, 'manager of tenant B: every writer on tenant A is refused (42501)');
reset role; select pg_temp.as_user('ob');
select is((select count(*)::int from calls where pg_temp.try(sql) not like '42501/%'), 0, 'owner of tenant B: every writer on tenant A is refused (42501)');
reset role; select pg_temp.as_user('stranger');
select is((select count(*)::int from calls where pg_temp.try(sql) not like '42501/%'), 0, 'a user with no membership: every writer is refused (42501)');
reset role; select pg_temp.as_anon();
select is((select count(*)::int from calls where pg_temp.try(sql) not like '42501/%'), 0, 'anonymous: every writer is refused (42501)');
reset role;
select is((select count(*)::int from public.menu_categories where tenant_id = pg_temp.t('A')) || '/' || pg_temp.hours_of('A'),
  '2/0 11:00-23:00, 1 11:00-23:00, 2 11:00-23:00, 3 11:00-23:00, 4 11:00-23:00', 'and nothing changed in tenant A');
-- a turned-off owner is refused like a stranger
update public.tenant_members set active = false where tenant_id = pg_temp.t('M') and user_id = pg_temp.u('mm');
select pg_temp.as_user('mm');
select is(pg_temp.try($$select public.manage_replace_hours('19000000-0000-0000-0000-000000000004', '[]')$$), '42501/forbidden/', 'a turned-off manager is refused');
reset role;
update public.tenant_members set active = true where tenant_id = pg_temp.t('M') and user_id = pg_temp.u('mm');
-- the same for every writer in `calls`: a turned-off manager of A, and then a plan without menu_admin (PL001)
update public.tenant_members set active = false where tenant_id = pg_temp.t('A') and user_id = pg_temp.u('ma');
select pg_temp.as_user('ma');
select is((select count(*)::int from calls where pg_temp.try(sql) not like '42501/forbidden/%'), 0, 'a turned-off manager: every writer is refused (42501 forbidden)');
reset role;
update public.tenant_members set active = true where tenant_id = pg_temp.t('A') and user_id = pg_temp.u('ma');
create temp table plan_features_saved as select * from public.plan_features where plan_code = 'full' and feature = 'menu_admin';
delete from public.plan_features where plan_code = 'full' and feature = 'menu_admin';
select pg_temp.as_user('oa');
select is((select count(*)::int from calls where pg_temp.try(sql) not like 'PL001/feature_not_in_plan/menu_admin'), 0, 'a plan without menu_admin: every writer is PL001 (detail menu_admin), even for the owner with a live session');
reset role;
insert into public.plan_features select * from plan_features_saved;

-- ================================================================== profile (AC 6)
select pg_temp.as_user('ma');
select is((select row(name, description, address, phone)::text from public.manage_update_profile(pg_temp.t('A'), '  New name ', 'A cosy place', 'Strada 1', '+40 21 555 0199')),
  '("New name","A cosy place","Strada 1","+40 21 555 0199")', 'a manager edits name, description, address and phone (trimmed)');
select is((select row(slug, timezone, country)::text from public.manage_update_profile(pg_temp.t('A'), 'New name', '  ', null, '')), '(ms-a,Europe/Bucharest,RO)', 'the slug, timezone and country are untouched; a blank description, address and phone become null');
select is(pg_temp.try($$select public.manage_update_profile('19000000-0000-0000-0000-000000000001', 'New name', null, null, null, 'UTC')$$), '42501/forbidden/timezone', 'a manager cannot change the timezone');
select is(pg_temp.try($$select public.manage_update_profile('19000000-0000-0000-0000-000000000001', 'New name', null, null, null, null, 'DE')$$), '42501/forbidden/country', 'nor the country');
select is(pg_temp.try($$select public.manage_update_profile('19000000-0000-0000-0000-000000000001', 'New name', null, null, null, 'Europe/Bucharest', 'RO')$$), 'ok', 'but a form that sends the stored values is fine');
select is(pg_temp.try($$select public.manage_update_profile('19000000-0000-0000-0000-000000000001', '', null, null, null)$$), '22023/invalid_input/name', 'a blank name is refused');
select is(pg_temp.try($$select public.manage_update_profile('19000000-0000-0000-0000-000000000001', repeat('x', 121), null, null, null)$$), '22023/invalid_input/name', 'a name over 120 characters is refused');
select is(pg_temp.try(format($$select public.manage_update_profile('19000000-0000-0000-0000-000000000001', 'x', %L, null, null)$$, repeat('d', 501))), '22023/invalid_input/description', 'a description over 500 characters is refused');
select is(pg_temp.try(format($$select public.manage_update_profile('19000000-0000-0000-0000-000000000001', 'x', repeat('d', 500), %L, null)$$, repeat('a', 201))), '22023/invalid_input/address', 'an address over 200 characters is refused');
select is(pg_temp.try($$select public.manage_update_profile('19000000-0000-0000-0000-000000000001', 'x', null, null, 'call me')$$), '22023/invalid_input/phone', 'a phone in the wrong format is refused');
select is(pg_temp.try($$select public.manage_update_profile('19000000-0000-0000-0000-000000000001', E'x\u202ey', null, null, null)$$), '22023/invalid_input/name', 'a bidirectional override in the name is refused');
select is(pg_temp.try($$select public.manage_update_profile('19000000-0000-0000-0000-000000000001', E'zero\u200bwidth', null, null, null)$$), '22023/invalid_input/name', 'a zero-width space in the name is refused');
select is(pg_temp.try($$select public.manage_update_profile('19000000-0000-0000-0000-000000000001', 'x', E'two\nlines', null, null)$$), 'ok', 'a description may have a line break');
select is((select count(*)::int from public.tenants where name = 'x' or name = 'New name'), 1, 'tenant B was not touched by any of it');
reset role; select pg_temp.as_user('oa');
select is((select country from public.manage_update_profile(pg_temp.t('A'), 'New name', null, null, null, null, 'FR')), 'FR', 'the owner changes the country');
select is(pg_temp.try($$select public.manage_update_profile('19000000-0000-0000-0000-000000000001', 'New name', null, null, null, 'Europe/Paris', 'FR')$$), 'MG008/timezone_blocked/orders', 'and the timezone is blocked by the open order of A');
select is(pg_temp.try($$select public.manage_update_profile('19000000-0000-0000-0000-000000000001', 'New name', null, null, null, 'Mars/Olympus')$$), '22023/invalid_input/timezone', 'an unknown timezone is refused');
select is(pg_temp.try($$select public.manage_update_profile('19000000-0000-0000-0000-000000000001', 'New name', null, null, null, 'EST')$$), '22023/invalid_input/timezone', 'so is an abbreviation');
select is(pg_temp.try($$select public.manage_update_profile('19000000-0000-0000-0000-000000000001', 'New name', null, null, null, null, 'XX')$$), '22023/invalid_input/country', 'an unknown country is refused');
select is(pg_temp.try($$select public.manage_update_profile('19000000-0000-0000-0000-000000000001', 'New name', null, null, null, null, 'FR')$$), 'ok', 'a null timezone and the same country change nothing');
reset role;
select is((select timezone || '/' || country from public.tenants where id = pg_temp.t('A')), 'Europe/Bucharest/FR', 'the change is stored');
-- A's profile is public data: anon reads the new description
select pg_temp.as_anon();
select is((select name from public.tenants where slug = 'ms-a'), 'New name', 'anon reads the saved name');
reset role;

-- ---- MG008: the timezone is refused while something is open (tenant Z)
select pg_temp.as_user('oz');
select is(pg_temp.try($$select public.manage_update_profile('19000000-0000-0000-0000-000000000007', 'Ms Z', null, null, null, 'Europe/Paris')$$), 'ok', 'MG008: with nothing open, the owner changes the timezone');
reset role;
insert into public.orders (id, tenant_id, table_id, guest_count, opened_by) values
  ('19b00000-0000-0000-0000-000000000002', pg_temp.t('Z'), '19d00000-0000-0000-0000-000000000002', 2, pg_temp.u('oz'));
select pg_temp.as_user('oz');
select is(pg_temp.try($$select public.manage_update_profile('19000000-0000-0000-0000-000000000007', 'Ms Z', null, null, null, 'UTC')$$), 'MG008/timezone_blocked/orders', 'MG008: an open order blocks it (detail orders)');
select is(pg_temp.try($$select public.manage_update_profile('19000000-0000-0000-0000-000000000007', 'Ms Z renamed', null, null, null)$$), 'ok', 'but the name can change meanwhile');
reset role;
update public.orders set status = 'closed', closed_at = now() where id = '19b00000-0000-0000-0000-000000000002';
select pg_temp.as_user('oz');
select is(pg_temp.try($$select public.manage_update_profile('19000000-0000-0000-0000-000000000007', 'Ms Z', null, null, null, 'UTC')$$), 'ok', 'a closed order does not block');
select is(pg_temp.try($$select public.manage_update_profile('19000000-0000-0000-0000-000000000007', 'Ms Z', null, null, null, 'Europe/Paris')$$), 'ok', 'back');
reset role;
insert into public.reservations (id, tenant_id, starts_at, ends_at, party, name, phone, notify_channel, status, table_id, source, manage_token_hash) values
  ('19900000-0000-0000-0000-000000000001', pg_temp.t('Z'), now() + interval '3 days', now() + interval '3 days 2 hours', 2, 'Guest', '+40722000011', 'phone', 'booked', '19d00000-0000-0000-0000-000000000002', 'staff', extensions.digest('z1', 'sha256'));
select pg_temp.as_user('oz');
select is(pg_temp.try($$select public.manage_update_profile('19000000-0000-0000-0000-000000000007', 'Ms Z', null, null, null, 'UTC')$$), 'MG008/timezone_blocked/reservations', 'MG008: a future booked reservation blocks it (detail reservations)');
reset role;
update public.reservations set status = 'cancelled' where id = '19900000-0000-0000-0000-000000000001';
insert into public.reservations (id, tenant_id, starts_at, ends_at, party, name, phone, notify_channel, status, source, manage_token_hash) values
  ('19900000-0000-0000-0000-000000000002', pg_temp.t('Z'), now() + interval '3 days', now() + interval '3 days 2 hours', 2, 'Guest', '+40722000012', 'phone', 'requested', 'staff', extensions.digest('z2', 'sha256'));
select pg_temp.as_user('oz');
select is(pg_temp.try($$select public.manage_update_profile('19000000-0000-0000-0000-000000000007', 'Ms Z', null, null, null, 'UTC')$$), 'MG008/timezone_blocked/reservations', 'MG008: so does a future requested one');
reset role;
-- a booking that already started or a seated one, and a cancelled or declined one, do not block
update public.reservations set status = 'declined' where id = '19900000-0000-0000-0000-000000000002';
select pg_temp.as_user('oz');
select is(pg_temp.try($$select public.manage_update_profile('19000000-0000-0000-0000-000000000007', 'Ms Z', null, null, null, 'UTC')$$), 'ok', 'cancelled and declined bookings do not block');
select is(pg_temp.try($$select public.manage_update_profile('19000000-0000-0000-0000-000000000007', 'Ms Z', null, null, null, 'Europe/Paris')$$), 'ok', 'back again');
reset role;
insert into public.queue_entries (id, tenant_id, name, party, source, status, position, joined_at, called_at, expires_at) values
  ('19900000-0000-0000-0000-000000000003', pg_temp.t('Z'), 'Waiting', 2, 'door', 'waiting', 1, now() - interval '5 minutes', null, now() + interval '2 hours');
insert into public.queue_entry_secrets (entry_id, tenant_id, access_token_hash) values ('19900000-0000-0000-0000-000000000003', pg_temp.t('Z'), extensions.digest('q1', 'sha256'));
select pg_temp.as_user('oz');
select is(pg_temp.try($$select public.manage_update_profile('19000000-0000-0000-0000-000000000007', 'Ms Z', null, null, null, 'UTC')$$), 'MG008/timezone_blocked/queue', 'MG008: a waiting queue entry blocks it (detail queue)');
reset role;
update public.queue_entries set status = 'called', called_at = now(), table_id = '19d00000-0000-0000-0000-000000000003' where id = '19900000-0000-0000-0000-000000000003';
select pg_temp.as_user('oz');
select is(pg_temp.try($$select public.manage_update_profile('19000000-0000-0000-0000-000000000007', 'Ms Z', null, null, null, 'UTC')$$), 'MG008/timezone_blocked/queue', 'MG008: so does a called one');
reset role;
-- an entry past its expiry only waits for the lazy write: it does not block
update public.queue_entries set joined_at = now() - interval '3 hours', called_at = now() - interval '2 hours', expires_at = now() - interval '1 minute' where id = '19900000-0000-0000-0000-000000000003';
select pg_temp.as_user('oz');
select is(pg_temp.try($$select public.manage_update_profile('19000000-0000-0000-0000-000000000007', 'Ms Z', null, null, null, 'UTC')$$), 'ok', 'an entry past its expiry does not block');
reset role;
update public.tenants set timezone = 'Europe/Paris' where id = pg_temp.t('Z');
-- everything at once: the detail lists what blocks
insert into public.orders (id, tenant_id, table_id, guest_count, opened_by) values
  ('19b00000-0000-0000-0000-000000000003', pg_temp.t('Z'), '19d00000-0000-0000-0000-000000000002', 2, pg_temp.u('oz'));
update public.reservations set status = 'booked', table_id = '19d00000-0000-0000-0000-000000000003' where id = '19900000-0000-0000-0000-000000000002';
update public.queue_entries set expires_at = now() + interval '1 hour', joined_at = now() - interval '10 minutes', called_at = now() - interval '9 minutes' where id = '19900000-0000-0000-0000-000000000003';
select pg_temp.as_user('oz');
select is(pg_temp.try($$select public.manage_update_profile('19000000-0000-0000-0000-000000000007', 'Ms Z', null, null, null, 'UTC')$$), 'MG008/timezone_blocked/orders,reservations,queue', 'MG008: the detail lists every blocker');
reset role;
select is(pg_temp.tz_of('Z'), 'Europe/Paris', 'and the timezone did not change');
-- the manager of Z may still change the name while the timezone is blocked
select pg_temp.as_user('mz');
select is(pg_temp.try($$select public.manage_update_profile('19000000-0000-0000-0000-000000000007', 'Ms Z by manager', null, null, null)$$), 'ok', 'a manager edits the text fields of Z');
reset role;

-- ---- demo profile (Q-Y)
select is((select count(*)::int from public.tenants where slug = 'bistro' and is_demo), 1, 'the demo restaurant is seeded');
select set_config('t.demo', (select id::text from public.tenants where slug = 'bistro'), false);
select pg_temp.open_manage_session('11111111-0000-0000-0000-000000000001');  -- the demo manager's live manage session
select set_config('request.jwt.claims', '{"sub":"11111111-0000-0000-0000-000000000001","role":"authenticated","session_id":"47f655fb-40af-d90f-150e-b8d0baf51e7f"}', true), set_config('role', 'authenticated', true);
select is(pg_temp.try(format($$select public.manage_update_profile(%L, 'Renamed demo', null, null, null)$$, current_setting('t.demo'))), 'MG014/demo_locked/profile', 'Q-Y: the demo name is read-only');
select is(pg_temp.try(format($$select public.manage_update_profile(%L, 'Bistro Central', 'Hacked', null, null)$$, current_setting('t.demo'))), 'MG014/demo_locked/profile', 'so is the description');
select is(pg_temp.try(format($$select public.manage_update_profile(%L, 'Bistro Central', (select description from public.tenants where slug = 'bistro'), 'Elsewhere 1', null)$$, current_setting('t.demo'))), 'MG014/demo_locked/profile', 'the address');
select is(pg_temp.try(format($$select public.manage_update_profile(%L, 'Bistro Central', (select description from public.tenants where slug = 'bistro'), (select address from public.tenants where slug = 'bistro'), '+40 21 555 0000')$$, current_setting('t.demo'))), 'MG014/demo_locked/profile', 'and the phone');
select is(pg_temp.try(format($$select public.manage_update_profile(%L, 'Bistro Central', (select description from public.tenants where slug = 'bistro'), (select address from public.tenants where slug = 'bistro'), (select phone from public.tenants where slug = 'bistro'))$$, current_setting('t.demo'))), 'ok', 'saving the stored text again is fine');
select is(pg_temp.try(format($$select public.manage_update_profile(%L, 'Bistro Central', (select description from public.tenants where slug = 'bistro'), (select address from public.tenants where slug = 'bistro'), (select phone from public.tenants where slug = 'bistro'), 'UTC')$$, current_setting('t.demo'))), '42501/forbidden/timezone', 'the demo manager is not an owner: no timezone');
reset role;

-- ---- manage_get_profile: the stored profile, country and is_demo included
select pg_temp.as_user('ma');
select is((select row(slug, timezone, country, is_demo)::text from public.manage_get_profile(pg_temp.t('A'))), '(ms-a,Europe/Bucharest,FR,f)', 'a manager reads the stored profile (country included)');
select is((select name from public.manage_get_profile(pg_temp.t('A'))), 'New name', 'with the saved name');
reset role;
select pg_temp.as_user('mm');
select is((select country from public.manage_get_profile(pg_temp.t('M'))), 'RO', 'a manager on the Menu plan reads it too (menu_admin is on every plan)');
reset role;
select set_config('request.jwt.claims', '{"sub":"11111111-0000-0000-0000-000000000001","role":"authenticated","session_id":"47f655fb-40af-d90f-150e-b8d0baf51e7f"}', true), set_config('role', 'authenticated', true);
select is((select is_demo from public.manage_get_profile(current_setting('t.demo')::uuid)), true, 'the demo profile says is_demo');
reset role;

-- ================================================================== money display (AC 8)
select pg_temp.as_user('ma');
select is((select row(currency, currency_symbol, symbol_position, symbol_space, decimal_separator, thousands_separator)::text from public.set_tenant_money_display(pg_temp.t('A'), ' € ', 'prefix', true, ',', '.')), '(RON,€,prefix,t,",",.)', 'a manager sets the symbol (trimmed), position, space and separators; the currency is returned, not written');
select is(pg_temp.try($$select public.set_tenant_money_display('19000000-0000-0000-0000-000000000001', '$', 'suffix', false, '.', ',')$$), 'ok', 'dot and comma swapped');
select is(pg_temp.try($$select public.set_tenant_money_display('19000000-0000-0000-0000-000000000001', '$', 'suffix', false, '.', E'\u00a0')$$), 'ok', 'a no-break space as thousands separator');
select is(pg_temp.try($$select public.set_tenant_money_display('19000000-0000-0000-0000-000000000001', '$', 'suffix', false, ',', '')$$), 'ok', 'no thousands separator');
select is(pg_temp.try($$select public.set_tenant_money_display('19000000-0000-0000-0000-000000000001', '', 'suffix', false, ',', '.')$$), '22023/invalid_input/symbol', 'an empty symbol is refused');
select is(pg_temp.try($$select public.set_tenant_money_display('19000000-0000-0000-0000-000000000001', '   ', 'suffix', false, ',', '.')$$), '22023/invalid_input/symbol', 'so is a blank one');
select is(pg_temp.try($$select public.set_tenant_money_display('19000000-0000-0000-0000-000000000001', '123456789', 'suffix', false, ',', '.')$$), '22023/invalid_input/symbol', 'a 9-character symbol is refused');
select is(pg_temp.try($$select public.set_tenant_money_display('19000000-0000-0000-0000-000000000001', '12345678', 'suffix', false, ',', '.')$$), 'ok', 'an 8-character one is fine');
select is(pg_temp.try($$select public.set_tenant_money_display('19000000-0000-0000-0000-000000000001', E'a\nb', 'suffix', false, ',', '.')$$), '22023/invalid_input/symbol', 'a control character in the symbol is refused');
select is(pg_temp.try($$select public.set_tenant_money_display('19000000-0000-0000-0000-000000000001', 'x', 'left', false, ',', '.')$$), '22023/invalid_input/position', 'an unknown position is refused');
select is(pg_temp.try($$select public.set_tenant_money_display('19000000-0000-0000-0000-000000000001', 'x', null, false, ',', '.')$$), '22023/invalid_input/position', 'a null one too');
select is(pg_temp.try($$select public.set_tenant_money_display('19000000-0000-0000-0000-000000000001', 'x', 'suffix', null, ',', '.')$$), '22023/invalid_input/space', 'a null space flag');
select is(pg_temp.try($$select public.set_tenant_money_display('19000000-0000-0000-0000-000000000001', 'x', 'suffix', false, ';', '.')$$), '22023/invalid_input/decimal_separator', 'an unknown decimal separator');
select is(pg_temp.try($$select public.set_tenant_money_display('19000000-0000-0000-0000-000000000001', 'x', 'suffix', false, ',', ';')$$), '22023/invalid_input/thousands_separator', 'an unknown thousands separator');
select is(pg_temp.try($$select public.set_tenant_money_display('19000000-0000-0000-0000-000000000001', 'x', 'suffix', false, E'\u2009', '.')$$), '22023/invalid_input/decimal_separator', 'a thin space is not a decimal separator');
select is(pg_temp.try($$select public.set_tenant_money_display('19000000-0000-0000-0000-000000000001', 'x', 'suffix', false, '.', '.')$$), '22023/invalid_input/separators', 'the two separators must differ (both dots)');
select is(pg_temp.try($$select public.set_tenant_money_display('19000000-0000-0000-0000-000000000001', 'x', 'suffix', false, ',', ',')$$), '22023/invalid_input/separators', 'both commas');
select is(pg_temp.try($$select public.set_tenant_money_display('19000000-0000-0000-0000-000000000001', 'x', 'suffix', null, ',', null)$$), '22023/invalid_input/space', 'the first bad argument is named');
reset role;
select is((select row(currency, currency_symbol, symbol_position, symbol_space, decimal_separator, thousands_separator)::text from public.tenants where id = pg_temp.t('A')), '(RON,12345678,suffix,f,",",.)', 'only the accepted calls were stored (the last good one)');
select is((select currency_symbol || symbol_position from public.tenants where id = pg_temp.t('B')), 'leisuffix', 'tenant B keeps its own format');
select pg_temp.as_user('oa');
select is(pg_temp.try($$select public.set_tenant_currency(gen_random_uuid(), '19000000-0000-0000-0000-000000000001', 'EUR')$$), '42501/permission denied for function set_tenant_currency/', 'an owner still cannot call set_tenant_currency');
reset role;
-- the demo manager may change the money display (menu, hours, money display stay editable on the demo)
select set_config('request.jwt.claims', '{"sub":"11111111-0000-0000-0000-000000000001","role":"authenticated","session_id":"47f655fb-40af-d90f-150e-b8d0baf51e7f"}', true), set_config('role', 'authenticated', true);
select is(pg_temp.try(format($$select public.set_tenant_money_display(%L, '€', 'prefix', true, ',', '.')$$, current_setting('t.demo'))), 'ok', 'the demo manager sets the money display');
reset role;

-- ================================================================== opening hours: the writer (AC 7)
select pg_temp.as_user('ma');
select is(pg_temp.hours_of('A'), '0 11:00-23:00, 1 11:00-23:00, 2 11:00-23:00, 3 11:00-23:00, 4 11:00-23:00', 'start: Monday to Friday');
select set_config('t.ids_before', (select pg_temp.hour_ids('A')), false);
select is((select string_agg(weekday || ' ' || to_char(opens_at, 'HH24:MI') || '-' || to_char(closes_at, 'HH24:MI'), ', ' order by weekday, opens_at)
           from public.manage_replace_hours(pg_temp.t('A'), '[{"weekday":4,"opens_at":"18:00","closes_at":"02:00"},{"weekday":0,"opens_at":"11:00","closes_at":"15:00"},{"weekday":0,"opens_at":"15:00","closes_at":"23:00"},{"weekday":5,"opens_at":"12:00:00","closes_at":"00:00"}]')),
  '0 11:00-15:00, 0 15:00-23:00, 4 18:00-02:00, 5 12:00-00:00', 'a manager replaces the week (an overnight row, two touching rows, a row to 00:00); the result is the new week');
reset role;
select is(pg_temp.hours_of('A'), '0 11:00-15:00, 0 15:00-23:00, 4 18:00-02:00, 5 12:00-00:00', 'the old rows are gone');
select isnt(pg_temp.hour_ids('A'), current_setting('t.ids_before'), 'with new ids');
select is(pg_temp.hours_of('B'), '0 10:00-22:00, 1 10:00-22:00, 2 10:00-22:00, 3 10:00-22:00, 4 10:00-22:00, 5 10:00-22:00, 6 10:00-22:00', 'tenant B''s hours are untouched');
-- the same week again: new ids on every save, and the validation looks at the whole week after the insert
select set_config('t.ids_before', pg_temp.hour_ids('A'), false);
select pg_temp.as_user('ma');
select is(pg_temp.try($$select public.manage_replace_hours('19000000-0000-0000-0000-000000000001', '[{"weekday":4,"opens_at":"18:00","closes_at":"02:00"},{"weekday":0,"opens_at":"11:00","closes_at":"15:00"},{"weekday":0,"opens_at":"15:00","closes_at":"23:00"},{"weekday":5,"opens_at":"12:00","closes_at":"00:00"}]')$$), 'ok', 'saving the same week again is accepted (nothing is validated against the rows being replaced)');
reset role;
select isnt(pg_temp.hour_ids('A'), current_setting('t.ids_before'), 'and gets new ids again');
select pg_temp.as_user('ma');
select is(pg_temp.try($$select public.manage_replace_hours('19000000-0000-0000-0000-000000000001', '[{"weekday":1,"opens_at":"10:00","closes_at":"14:00"},{"weekday":1,"opens_at":"13:45","closes_at":"18:00"}]')$$), 'MG001/hours_overlap/1', 'MG001: two rows of one day that overlap (detail: the weekday)');
select is(pg_temp.try($$select public.manage_replace_hours('19000000-0000-0000-0000-000000000001', '[{"weekday":2,"opens_at":"10:00","closes_at":"14:00"},{"weekday":2,"opens_at":"10:00","closes_at":"14:00"}]')$$), 'MG001/hours_overlap/2', 'MG001: the same row twice');
select is(pg_temp.try($$select public.manage_replace_hours('19000000-0000-0000-0000-000000000001', '[{"weekday":2,"opens_at":"10:00","closes_at":"18:00"},{"weekday":2,"opens_at":"12:00","closes_at":"14:00"}]')$$), 'MG001/hours_overlap/2', 'MG001: a row inside another');
select is(pg_temp.try($$select public.manage_replace_hours('19000000-0000-0000-0000-000000000001', '[{"weekday":0,"opens_at":"18:00","closes_at":"02:00"},{"weekday":1,"opens_at":"01:45","closes_at":"06:00"}]')$$), 'MG001/hours_overlap/0', 'MG001: an overnight row against the next day''s first row (detail: the day that starts first)');
select is(pg_temp.try($$select public.manage_replace_hours('19000000-0000-0000-0000-000000000001', '[{"weekday":6,"opens_at":"22:00","closes_at":"02:00"},{"weekday":0,"opens_at":"01:00","closes_at":"05:00"}]')$$), 'MG001/hours_overlap/6', 'MG001: Sunday''s overnight row against Monday''s first row (the wrap of the week)');
select is(pg_temp.try($$select public.manage_replace_hours('19000000-0000-0000-0000-000000000001', '[{"weekday":6,"opens_at":"22:00","closes_at":"00:00"},{"weekday":6,"opens_at":"23:00","closes_at":"01:00"}]')$$), 'MG001/hours_overlap/6', 'MG001: a row to 00:00 against a later row of the same day');
select is(pg_temp.try($$select public.manage_replace_hours('19000000-0000-0000-0000-000000000001', '[{"weekday":6,"opens_at":"20:00","closes_at":"00:00"},{"weekday":0,"opens_at":"00:00","closes_at":"02:00"},{"weekday":0,"opens_at":"02:00","closes_at":"10:00"},{"weekday":1,"opens_at":"10:00","closes_at":"23:45"}]')$$), 'ok', 'touching is allowed, also from Sunday to Monday');
select is(pg_temp.try($$select public.manage_replace_hours('19000000-0000-0000-0000-000000000001', '[{"weekday":6,"opens_at":"20:00","closes_at":"02:00"},{"weekday":0,"opens_at":"02:00","closes_at":"05:00"}]')$$), 'ok', 'Sunday''s overnight row touching Monday''s first row is allowed');
select is(pg_temp.try($$select public.manage_replace_hours('19000000-0000-0000-0000-000000000001', '[{"weekday":0,"opens_at":"00:00","closes_at":"12:00"},{"weekday":0,"opens_at":"12:00","closes_at":"00:00"}]')$$), 'ok', 'Open all day = two touching rows');
select is(pg_temp.try($$select public.manage_replace_hours('19000000-0000-0000-0000-000000000001', '[{"weekday":0,"opens_at":"00:00","closes_at":"12:00"},{"weekday":0,"opens_at":"11:45","closes_at":"00:00"}]')$$), 'MG001/hours_overlap/0', 'two rows that overlap by 15 minutes are not an all-day week');
reset role;
select is(pg_temp.hours_of('A'), '0 00:00-12:00, 0 12:00-00:00', 'a refused save changes nothing (the last good week stays)');
select pg_temp.as_user('ma');
select is(pg_temp.try($$select public.manage_replace_hours('19000000-0000-0000-0000-000000000001', '[{"weekday":7,"opens_at":"10:00","closes_at":"12:00"}]')$$), '22023/invalid_input/weekday', 'weekday 7 is refused');
select is(pg_temp.try($$select public.manage_replace_hours('19000000-0000-0000-0000-000000000001', '[{"weekday":"1","opens_at":"10:00","closes_at":"12:00"}]')$$), '22023/invalid_input/weekday', 'a weekday that is a string is refused');
select is(pg_temp.try($$select public.manage_replace_hours('19000000-0000-0000-0000-000000000001', '[{"opens_at":"10:00","closes_at":"12:00"}]')$$), '22023/invalid_input/weekday', 'a missing weekday');
select is(pg_temp.try($$select public.manage_replace_hours('19000000-0000-0000-0000-000000000001', '[{"weekday":1,"opens_at":"25:00","closes_at":"12:00"}]')$$), '22023/invalid_input/opens_at', 'opens_at 25:00');
select is(pg_temp.try($$select public.manage_replace_hours('19000000-0000-0000-0000-000000000001', '[{"weekday":1,"opens_at":"10:10","closes_at":"12:00"}]')$$), '22023/invalid_input/opens_at', 'opens_at not on a 15-minute step');
select is(pg_temp.try($$select public.manage_replace_hours('19000000-0000-0000-0000-000000000001', '[{"weekday":1,"opens_at":"10:00","closes_at":"12:05"}]')$$), '22023/invalid_input/closes_at', 'closes_at not on a 15-minute step');
select is(pg_temp.try($$select public.manage_replace_hours('19000000-0000-0000-0000-000000000001', '[{"weekday":1,"opens_at":"10:00","closes_at":"24:00"}]')$$), '22023/invalid_input/closes_at', '24:00 is not a time (there is no 24-hour row)');
select is(pg_temp.try($$select public.manage_replace_hours('19000000-0000-0000-0000-000000000001', '[{"weekday":1,"opens_at":"10:00","closes_at":"10:00"}]')$$), '22023/invalid_input/closes_at', 'opens_at = closes_at');
select is(pg_temp.try($$select public.manage_replace_hours('19000000-0000-0000-0000-000000000001', '[{"weekday":1,"opens_at":null,"closes_at":"10:00"}]')$$), '22023/invalid_input/opens_at', 'a null time');
select is(pg_temp.try($$select public.manage_replace_hours('19000000-0000-0000-0000-000000000001', '{"weekday":1}')$$), '22023/invalid_input/rows', 'rows must be an array');
select is(pg_temp.try($$select public.manage_replace_hours('19000000-0000-0000-0000-000000000001', null)$$), '22023/invalid_input/rows', 'a null week');
select is(pg_temp.try($$select public.manage_replace_hours('19000000-0000-0000-0000-000000000001', '[1]')$$), '22023/invalid_input/rows', 'a row must be an object');
select is(pg_temp.try(format($$select public.manage_replace_hours('19000000-0000-0000-0000-000000000001', %L)$$, (select jsonb_agg(jsonb_build_object('weekday', 1, 'opens_at', '10:00', 'closes_at', '12:00')) from generate_series(1, 71)))), '22023/invalid_input/rows', 'more than 70 rows are refused');
select is((select count(*)::int from public.manage_replace_hours(pg_temp.t('A'), '[]')), 0, 'an empty array is a week of "Closed"');
reset role;
select is(pg_temp.hours_of('A'), '', 'and leaves no rows');
select is((select count(*)::int from public.tenants t where private.hours_overlap_weekday(t.id) is not null), 0, 'no seeded or fixture tenant has an overlapping week');

-- ================================================================== open periods: the shared case table (AC 7)
-- The table is packages/shared/src/hours-cases.ts; hours-cases.test.ts fails when this copy and that file differ.
create temp table hours_cases as
select e.ord, e.j->>'name' as name, e.j->>'timezone' as timezone, e.j->'rows' as rows, (e.j->>'at')::timestamptz as at, e.j->>'end' as "end"
from jsonb_array_elements($cases$[{"name":"single row: inside it, the period ends at its closing time","timezone":"UTC","rows":[{"weekday":0,"opens_at":"11:00","closes_at":"23:00"}],"at":"2027-03-01T12:00:00Z","end":"2027-03-01T23:00:00Z"},{"name":"half-open: the opening instant is inside","timezone":"UTC","rows":[{"weekday":0,"opens_at":"11:00","closes_at":"23:00"}],"at":"2027-03-01T11:00:00Z","end":"2027-03-01T23:00:00Z"},{"name":"half-open: the closing instant is outside (closed: end = at)","timezone":"UTC","rows":[{"weekday":0,"opens_at":"11:00","closes_at":"23:00"}],"at":"2027-03-01T23:00:00Z","end":"2027-03-01T23:00:00Z"},{"name":"before opening is closed (end = at)","timezone":"UTC","rows":[{"weekday":0,"opens_at":"11:00","closes_at":"23:00"}],"at":"2027-03-01T09:00:00Z","end":"2027-03-01T09:00:00Z"},{"name":"a day with no row is closed (end = at)","timezone":"UTC","rows":[{"weekday":0,"opens_at":"11:00","closes_at":"23:00"}],"at":"2027-03-02T12:00:00Z","end":"2027-03-02T12:00:00Z"},{"name":"no rows at all is closed (end = at)","timezone":"UTC","rows":[],"at":"2027-03-02T12:00:00Z","end":"2027-03-02T12:00:00Z"},{"name":"overnight row, the evening part","timezone":"UTC","rows":[{"weekday":4,"opens_at":"18:00","closes_at":"02:00"}],"at":"2027-03-05T20:00:00Z","end":"2027-03-06T02:00:00Z"},{"name":"overnight row, the part after midnight belongs to the day before","timezone":"UTC","rows":[{"weekday":4,"opens_at":"18:00","closes_at":"02:00"}],"at":"2027-03-06T01:00:00Z","end":"2027-03-06T02:00:00Z"},{"name":"a row ending at 00:00 closes at 24:00 of its own day","timezone":"UTC","rows":[{"weekday":0,"opens_at":"12:00","closes_at":"00:00"}],"at":"2027-03-01T13:00:00Z","end":"2027-03-02T00:00:00Z"},{"name":"touching rows on one day are one period","timezone":"UTC","rows":[{"weekday":0,"opens_at":"11:00","closes_at":"15:00"},{"weekday":0,"opens_at":"15:00","closes_at":"23:00"}],"at":"2027-03-01T12:00:00Z","end":"2027-03-01T23:00:00Z"},{"name":"touching rows: the instant a row closes and the next opens is inside","timezone":"UTC","rows":[{"weekday":0,"opens_at":"11:00","closes_at":"15:00"},{"weekday":0,"opens_at":"15:00","closes_at":"23:00"}],"at":"2027-03-01T15:00:00Z","end":"2027-03-01T23:00:00Z"},{"name":"three touching rows chain","timezone":"UTC","rows":[{"weekday":0,"opens_at":"14:00","closes_at":"16:00"},{"weekday":0,"opens_at":"10:00","closes_at":"12:00"},{"weekday":0,"opens_at":"12:00","closes_at":"14:00"}],"at":"2027-03-01T10:30:00Z","end":"2027-03-01T16:00:00Z"},{"name":"touching across midnight (a row to 00:00, the next day from 00:00)","timezone":"UTC","rows":[{"weekday":0,"opens_at":"18:00","closes_at":"00:00"},{"weekday":1,"opens_at":"00:00","closes_at":"03:00"}],"at":"2027-03-01T19:00:00Z","end":"2027-03-02T03:00:00Z"},{"name":"touching across midnight (an overnight row and the next day's first row)","timezone":"UTC","rows":[{"weekday":0,"opens_at":"18:00","closes_at":"02:00"},{"weekday":1,"opens_at":"02:00","closes_at":"06:00"}],"at":"2027-03-01T20:00:00Z","end":"2027-03-02T06:00:00Z"},{"name":"Sunday into Monday (a row to 00:00)","timezone":"UTC","rows":[{"weekday":6,"opens_at":"20:00","closes_at":"00:00"},{"weekday":0,"opens_at":"00:00","closes_at":"02:00"}],"at":"2027-03-07T21:00:00Z","end":"2027-03-08T02:00:00Z"},{"name":"Sunday into Monday (Sunday's overnight row and Monday's first row)","timezone":"UTC","rows":[{"weekday":6,"opens_at":"20:00","closes_at":"02:00"},{"weekday":0,"opens_at":"02:00","closes_at":"10:00"}],"at":"2027-03-07T22:00:00Z","end":"2027-03-08T10:00:00Z"},{"name":"a gap of one minute is a gap","timezone":"UTC","rows":[{"weekday":0,"opens_at":"10:00","closes_at":"12:00"},{"weekday":0,"opens_at":"12:01","closes_at":"14:00"}],"at":"2027-03-01T11:00:00Z","end":"2027-03-01T12:00:00Z"},{"name":"open all day (two rows) on one day ends at 24:00","timezone":"UTC","rows":[{"weekday":2,"opens_at":"00:00","closes_at":"12:00"},{"weekday":2,"opens_at":"12:00","closes_at":"00:00"}],"at":"2027-03-03T11:00:00Z","end":"2027-03-04T00:00:00Z"},{"name":"open all day on Monday and Tuesday is one period","timezone":"UTC","rows":[{"weekday":0,"opens_at":"00:00","closes_at":"12:00"},{"weekday":0,"opens_at":"12:00","closes_at":"00:00"},{"weekday":1,"opens_at":"00:00","closes_at":"12:00"},{"weekday":1,"opens_at":"12:00","closes_at":"00:00"}],"at":"2027-03-01T11:00:00Z","end":"2027-03-03T00:00:00Z"},{"name":"open all day on Sunday and Monday is one period across the week's edge","timezone":"UTC","rows":[{"weekday":6,"opens_at":"00:00","closes_at":"12:00"},{"weekday":6,"opens_at":"12:00","closes_at":"00:00"},{"weekday":0,"opens_at":"00:00","closes_at":"12:00"},{"weekday":0,"opens_at":"12:00","closes_at":"00:00"}],"at":"2027-03-07T05:00:00Z","end":"2027-03-09T00:00:00Z"},{"name":"all day Monday to Saturday, closed Sunday: the period ends when Sunday starts","timezone":"UTC","rows":[{"weekday":0,"opens_at":"00:00","closes_at":"12:00"},{"weekday":0,"opens_at":"12:00","closes_at":"00:00"},{"weekday":1,"opens_at":"00:00","closes_at":"12:00"},{"weekday":1,"opens_at":"12:00","closes_at":"00:00"},{"weekday":2,"opens_at":"00:00","closes_at":"12:00"},{"weekday":2,"opens_at":"12:00","closes_at":"00:00"},{"weekday":3,"opens_at":"00:00","closes_at":"12:00"},{"weekday":3,"opens_at":"12:00","closes_at":"00:00"},{"weekday":4,"opens_at":"00:00","closes_at":"12:00"},{"weekday":4,"opens_at":"12:00","closes_at":"00:00"},{"weekday":5,"opens_at":"00:00","closes_at":"12:00"},{"weekday":5,"opens_at":"12:00","closes_at":"00:00"}],"at":"2027-03-01T11:00:00Z","end":"2027-03-07T00:00:00Z"},{"name":"a whole week of touching rows has no end","timezone":"UTC","rows":[{"weekday":0,"opens_at":"00:00","closes_at":"12:00"},{"weekday":0,"opens_at":"12:00","closes_at":"00:00"},{"weekday":1,"opens_at":"00:00","closes_at":"12:00"},{"weekday":1,"opens_at":"12:00","closes_at":"00:00"},{"weekday":2,"opens_at":"00:00","closes_at":"12:00"},{"weekday":2,"opens_at":"12:00","closes_at":"00:00"},{"weekday":3,"opens_at":"00:00","closes_at":"12:00"},{"weekday":3,"opens_at":"12:00","closes_at":"00:00"},{"weekday":4,"opens_at":"00:00","closes_at":"12:00"},{"weekday":4,"opens_at":"12:00","closes_at":"00:00"},{"weekday":5,"opens_at":"00:00","closes_at":"12:00"},{"weekday":5,"opens_at":"12:00","closes_at":"00:00"},{"weekday":6,"opens_at":"00:00","closes_at":"12:00"},{"weekday":6,"opens_at":"12:00","closes_at":"00:00"}],"at":"2027-03-03T11:00:00Z","end":null},{"name":"a whole week of touching rows has no end, whatever the cut (06:00-02:00 and 02:00-06:00 every day)","timezone":"UTC","rows":[{"weekday":0,"opens_at":"06:00","closes_at":"02:00"},{"weekday":0,"opens_at":"02:00","closes_at":"06:00"},{"weekday":1,"opens_at":"06:00","closes_at":"02:00"},{"weekday":1,"opens_at":"02:00","closes_at":"06:00"},{"weekday":2,"opens_at":"06:00","closes_at":"02:00"},{"weekday":2,"opens_at":"02:00","closes_at":"06:00"},{"weekday":3,"opens_at":"06:00","closes_at":"02:00"},{"weekday":3,"opens_at":"02:00","closes_at":"06:00"},{"weekday":4,"opens_at":"06:00","closes_at":"02:00"},{"weekday":4,"opens_at":"02:00","closes_at":"06:00"},{"weekday":5,"opens_at":"06:00","closes_at":"02:00"},{"weekday":5,"opens_at":"02:00","closes_at":"06:00"},{"weekday":6,"opens_at":"06:00","closes_at":"02:00"},{"weekday":6,"opens_at":"02:00","closes_at":"06:00"}],"at":"2027-03-02T07:00:00Z","end":null},{"name":"a week that misses one minute has an end","timezone":"UTC","rows":[{"weekday":0,"opens_at":"00:00","closes_at":"12:00"},{"weekday":0,"opens_at":"12:00","closes_at":"00:00"},{"weekday":1,"opens_at":"00:00","closes_at":"12:00"},{"weekday":1,"opens_at":"12:00","closes_at":"00:00"},{"weekday":2,"opens_at":"00:00","closes_at":"12:00"},{"weekday":2,"opens_at":"12:00","closes_at":"00:00"},{"weekday":3,"opens_at":"00:00","closes_at":"12:00"},{"weekday":3,"opens_at":"12:00","closes_at":"00:00"},{"weekday":4,"opens_at":"00:00","closes_at":"12:00"},{"weekday":4,"opens_at":"12:00","closes_at":"00:00"},{"weekday":5,"opens_at":"00:00","closes_at":"12:00"},{"weekday":5,"opens_at":"12:00","closes_at":"00:00"},{"weekday":6,"opens_at":"00:00","closes_at":"12:00"},{"weekday":6,"opens_at":"12:00","closes_at":"23:59"}],"at":"2027-03-03T11:00:00Z","end":"2027-03-07T23:59:00Z"},{"name":"spring change (Bucharest, 2027-03-28 03:00 to 04:00): a row closing at 04:00 ends at 01:00Z","timezone":"Europe/Bucharest","rows":[{"weekday":5,"opens_at":"18:00","closes_at":"04:00"}],"at":"2027-03-27T20:00:00Z","end":"2027-03-28T01:00:00Z"},{"name":"spring change: a closing time that does not exist (03:30) closes one hour earlier","timezone":"Europe/Bucharest","rows":[{"weekday":5,"opens_at":"18:00","closes_at":"03:30"}],"at":"2027-03-27T20:00:00Z","end":"2027-03-28T00:30:00Z"},{"name":"spring change: touching rows across the change merge","timezone":"Europe/Bucharest","rows":[{"weekday":5,"opens_at":"18:00","closes_at":"00:00"},{"weekday":6,"opens_at":"00:00","closes_at":"05:00"}],"at":"2027-03-27T20:00:00Z","end":"2027-03-28T02:00:00Z"},{"name":"autumn change (Bucharest, 2027-10-31 04:00 to 03:00): a closing time that happens twice is its first occurrence","timezone":"Europe/Bucharest","rows":[{"weekday":5,"opens_at":"18:00","closes_at":"03:30"}],"at":"2027-10-30T20:00:00Z","end":"2027-10-31T00:30:00Z"},{"name":"autumn change: an instant in the repeated hour (its second occurrence) ends at the later occurrence of the closing time","timezone":"Europe/Bucharest","rows":[{"weekday":5,"opens_at":"18:00","closes_at":"03:45"}],"at":"2027-10-31T01:30:00Z","end":"2027-10-31T01:45:00Z"},{"name":"another timezone: New York, an overnight row","timezone":"America/New_York","rows":[{"weekday":4,"opens_at":"18:00","closes_at":"02:00"}],"at":"2027-03-05T23:30:00Z","end":"2027-03-06T07:00:00Z"},{"name":"another timezone's spring change (New York, 2027-03-14 02:00 to 03:00): a closing at 04:00 is 08:00Z","timezone":"America/New_York","rows":[{"weekday":5,"opens_at":"20:00","closes_at":"04:00"}],"at":"2027-03-14T02:00:00Z","end":"2027-03-14T08:00:00Z"}]$cases$::jsonb) with ordinality as e(j, ord);
create function pg_temp.case_end(p_timezone text, p_rows jsonb, p_at timestamptz) returns text language plpgsql as $$
begin
  update public.tenants set timezone = p_timezone where id = pg_temp.t('H');
  delete from public.opening_hours where tenant_id = pg_temp.t('H');
  insert into public.opening_hours (tenant_id, weekday, opens_at, closes_at)
  select pg_temp.t('H'), (r->>'weekday')::int, (r->>'opens_at')::time, (r->>'closes_at')::time from jsonb_array_elements(p_rows) r;
  return pg_temp.fmt(private.hours_period_end(pg_temp.t('H'), p_at));
end $$;
select is(pg_temp.case_end(c.timezone, c.rows, c.at), coalesce(c."end", 'null'), 'period case: ' || c.name)
from hours_cases c order by c.ord;
select cmp_ok((select count(*)::int from hours_cases), '>=', 25, 'the case table has the cases of the plan (overnight, touching, all day, Sunday to Monday, a whole week, a gap of a minute, DST)');
select is(pg_temp.fmt(private.hours_period_end(gen_random_uuid(), '2027-03-01T12:00:00Z')), '2027-03-01T12:00:00Z', 'an unknown tenant has no period (closed: end = at)');
select is((select count(*)::int from hours_cases where "end" is null), 2, 'two cases have no end (a whole week of touching rows)');
select pg_temp.case_end('UTC', '[]', now());  -- leave H without rows

-- ================================================================== the 004 amendment: an all-day restaurant (AC 7, spec 004 AC 2)
-- Tenant R, UTC, one table of 4 seats, default settings (duration 120). p_now is long before the day, no lead time.
create function pg_temp.slot_reason(p_t text, p_start timestamptz, p_day date default null) returns text language sql as $$
  select coalesce((select coalesce(s.reason, 'free') from private.res_slots(pg_temp.t(p_t), coalesce(p_day, (p_start at time zone 'UTC')::date), 2, '2027-03-01T00:00:00Z', false) s where s.starts_at = p_start), 'no slot')
$$;
create function pg_temp.set_hours(p_t text, p_rows jsonb) returns void language sql as $$
  delete from public.opening_hours where tenant_id = pg_temp.t(p_t);
  insert into public.opening_hours (tenant_id, weekday, opens_at, closes_at)
  select pg_temp.t(p_t), (r->>'weekday')::int, (r->>'opens_at')::time, (r->>'closes_at')::time from jsonb_array_elements(p_rows) r;
$$;
-- Wednesday 2027-03-03 is weekday 2. One row 00:00-12:00: the old rule.
select pg_temp.set_hours('R', '[{"weekday":2,"opens_at":"00:00","closes_at":"12:00"}]');
select is(pg_temp.slot_reason('R', '2027-03-03T10:00:00Z'), 'free', 'one row 00:00-12:00: a 10:00 booking (ends 12:00) is offered');
select is(pg_temp.slot_reason('R', '2027-03-03T11:00:00Z'), 'closed', 'but an 11:00 booking of 120 minutes ends after the row: closed');
-- All day: two touching rows
select pg_temp.set_hours('R', '[{"weekday":2,"opens_at":"00:00","closes_at":"12:00"},{"weekday":2,"opens_at":"12:00","closes_at":"00:00"}]');
select is(pg_temp.slot_reason('R', '2027-03-03T11:00:00Z'), 'free', 'all day: the 11:00 booking of 120 minutes is offered (spec 004 amendment 1)');
select is(pg_temp.slot_reason('R', '2027-03-03T22:00:00Z'), 'free', 'a 22:00 booking ends at 24:00 exactly: offered');
select is(pg_temp.slot_reason('R', '2027-03-03T22:15:00Z'), 'closed', 'a 22:15 booking would end after the period (Thursday is closed)');
select is((select count(*)::int from private.res_slots(pg_temp.t('R'), '2027-03-03', 2, '2027-03-01T00:00:00Z', false)), 96, 'the grid still belongs to the rows: 96 quarter-hour slots on an all-day Wednesday');
-- all day on Wednesday and Thursday: a late booking runs into Thursday
select pg_temp.set_hours('R', '[{"weekday":2,"opens_at":"00:00","closes_at":"12:00"},{"weekday":2,"opens_at":"12:00","closes_at":"00:00"},{"weekday":3,"opens_at":"00:00","closes_at":"12:00"},{"weekday":3,"opens_at":"12:00","closes_at":"00:00"}]');
select is(pg_temp.slot_reason('R', '2027-03-03T23:00:00Z'), 'free', 'Wednesday and Thursday all day: a 23:00 booking runs into Thursday and is offered');
select is(pg_temp.slot_reason('R', '2027-03-04T22:15:00Z'), 'closed', 'but Thursday''s last quarter hours end after the period');
-- all-day Monday to Saturday, Sunday closed
select pg_temp.set_hours('R', (select jsonb_agg(r) from (select d as weekday, '00:00' as opens_at, '12:00' as closes_at from generate_series(0, 5) d union all select d, '12:00', '00:00' from generate_series(0, 5) d) r));
select is(pg_temp.slot_reason('R', '2027-03-06T22:00:00Z'), 'free', 'all day Monday to Saturday: a Saturday 22:00 booking ends at 24:00: offered');
select is(pg_temp.slot_reason('R', '2027-03-06T23:00:00Z'), 'closed', 'a Saturday 23:00 booking would end into the closed Sunday');
-- a whole week open: a booking only needs to fit its duration
select pg_temp.set_hours('R', (select jsonb_agg(r) from (select d as weekday, '00:00' as opens_at, '12:00' as closes_at from generate_series(0, 6) d union all select d, '12:00', '00:00' from generate_series(0, 6) d) r));
select is(pg_temp.slot_reason('R', '2027-03-07T23:45:00Z'), 'free', 'every day all day: a Sunday 23:45 booking is offered (the period has no end)');
select is(pg_temp.slot_reason('R', '2027-03-03T23:00:00Z'), 'free', 'and so is any other late one');
-- an overnight row on the old rule still works (Friday 18:00-02:00: a 00:30 slot is the evening before)
select pg_temp.set_hours('R', '[{"weekday":4,"opens_at":"18:00","closes_at":"02:00"}]');
select is(pg_temp.slot_reason('R', '2027-03-06T00:00:00Z', '2027-03-05'), 'free', 'overnight row: 00:00 (ends 02:00) is offered');
select is(pg_temp.slot_reason('R', '2027-03-06T00:15:00Z', '2027-03-05'), 'closed', 'and 00:15 (ends 02:15) is closed');
-- touching rows on one day: lunch and dinner with no gap merge
select pg_temp.set_hours('R', '[{"weekday":2,"opens_at":"11:00","closes_at":"15:00"},{"weekday":2,"opens_at":"15:00","closes_at":"23:00"}]');
select is(pg_temp.slot_reason('R', '2027-03-03T14:00:00Z'), 'free', 'touching rows: a 14:00 booking running to 16:00 across the join is offered');
select pg_temp.set_hours('R', '[{"weekday":2,"opens_at":"11:00","closes_at":"15:00"},{"weekday":2,"opens_at":"15:30","closes_at":"23:00"}]');
select is(pg_temp.slot_reason('R', '2027-03-03T14:00:00Z'), 'closed', 'a half-hour gap between the rows is a gap: closed');

-- ================================================================== the 005 amendment: the stored end of a queue entry
-- Tenant Q (UTC) is open all day today and tomorrow: the period ends the day after tomorrow at 00:00, whatever time it is now.
select pg_temp.set_hours('Q', (select jsonb_agg(r) from (
  select (extract(isodow from d)::int - 1) as weekday, '00:00' as opens_at, '12:00' as closes_at from (values (current_date), (current_date + 1)) v(d)
  union all select (extract(isodow from d)::int - 1), '12:00', '00:00' from (values (current_date), (current_date + 1)) v(d)) r));
select is(pg_temp.fmt(private.qu_service_end(pg_temp.t('Q'), now())), pg_temp.fmt((current_date + 2)::timestamp at time zone 'UTC'), 'queue: the service end of an all-day restaurant is the end of the merged period, not 12:00 or 24:00 of today');
select is((select open_now from public.queue_status('ms-q')), true, 'queue_status: open now');
select set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true), set_config('role', 'service_role', true);
select lives_ok($$select public.queue_join('ms-q', 'Dana', 2)$$, 'a guest joins the queue of the all-day restaurant');
reset role;
select is(pg_temp.fmt((select expires_at from public.queue_entries where tenant_id = pg_temp.t('Q') and name = 'Dana')), pg_temp.fmt((current_date + 2)::timestamp at time zone 'UTC'), 'the entry stores that end at join (expires_at is the spec''s service_ends_at)');
select is((select count(*)::int from public.queue_entries where tenant_id = pg_temp.t('Q') and name = 'Dana' and expires_at > now() + interval '12 hours'), 1, 'it does not expire at 12:00 or at 00:00 of today');
select lives_ok($$select private.qu_expire('19000000-0000-0000-0000-000000000005')$$, 'the lazy expiry runs');
select is((select status from public.queue_entries where tenant_id = pg_temp.t('Q') and name = 'Dana'), 'waiting', 'and leaves the entry waiting');
-- a whole week open all day: no end, joined_at + 12 hours
select pg_temp.set_hours('Q', (select jsonb_agg(r) from (select d as weekday, '00:00' as opens_at, '12:00' as closes_at from generate_series(0, 6) d union all select d, '12:00', '00:00' from generate_series(0, 6) d) r));
select is(pg_temp.fmt(private.qu_service_end(pg_temp.t('Q'), '2027-03-03T10:00:00Z')), '2027-03-03T22:00:00Z', 'a whole week of touching rows has no end: the service end is the instant + 12 hours');
select set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true), set_config('role', 'service_role', true);
select lives_ok($$select public.queue_join('ms-q', 'Eli', 2)$$, 'a guest joins when the restaurant is open all week, all day');
reset role;
select is((select expires_at - joined_at from public.queue_entries where tenant_id = pg_temp.t('Q') and name = 'Eli'), interval '12 hours', 'service_ends_at = joined_at + 12 hours');
-- outside the hours: closed
select pg_temp.set_hours('Q', '[]');
select is(private.qu_service_end(pg_temp.t('Q'), now()), null, 'with no hours there is no service end (closed)');
select is((select open_now from public.queue_status('ms-q')), false, 'queue_status: not open');
-- nothing in the queue or reservations references opening_hours
select is((select count(*)::int from pg_constraint c where c.contype = 'f' and c.confrelid = 'public.opening_hours'::regclass), 0, 'no foreign key points at opening_hours (rows get new ids on every save)');
select is((select count(*)::int from information_schema.columns where table_schema = 'public' and table_name in ('queue_entries', 'reservations', 'queue_settings', 'reservation_settings') and column_name ~ 'hour'), 0, 'and no booking or queue column names an hours row');

-- ================================================================== menu categories (AC 9)
select pg_temp.as_user('ma');
select is((select row(name, station, sort_order)::text from public.manage_upsert_category(pg_temp.t('A'), null, '  Desserts ', 'kitchen')), '(Desserts,kitchen,3)', 'a manager creates a category (trimmed, last place)');
select is(pg_temp.cat_names('A'), 'Mains,Drinks,Desserts', 'in order');
select is((select row(name, station)::text from public.manage_upsert_category(pg_temp.t('A'), pg_temp.cat_id('A', 'Desserts'), 'Sweets', 'bar')), '(Sweets,bar)', 'renames it and sets the station');
select is(pg_temp.try($$select public.manage_upsert_category('19000000-0000-0000-0000-000000000001', null, '', 'bar')$$), '22023/invalid_input/name', 'a blank name is refused');
select is(pg_temp.try(format($$select public.manage_upsert_category('19000000-0000-0000-0000-000000000001', null, %L, 'bar')$$, repeat('n', 121))), '22023/invalid_input/name', 'a name over 120 characters');
select is(pg_temp.try($$select public.manage_upsert_category('19000000-0000-0000-0000-000000000001', null, 'X', 'patio')$$), '22023/invalid_input/station', 'an unknown station');
select is(pg_temp.try($$select public.manage_upsert_category('19000000-0000-0000-0000-000000000001', null, 'X', null)$$), '22023/invalid_input/station', 'a null station');
select is(pg_temp.try(format($$select public.manage_upsert_category('19000000-0000-0000-0000-000000000001', %L, 'Hijack', 'bar')$$, pg_temp.cat_id('B', 'Mains B'))), 'MG010/not_found/', 'a category of another tenant is not found (MG010)');
select is(pg_temp.try($$select public.manage_upsert_category('19000000-0000-0000-0000-000000000001', gen_random_uuid(), 'Ghost', 'bar')$$), 'MG010/not_found/', 'so is an unknown one');
select is(pg_temp.cat_names('B'), 'Mains B', 'tenant B''s categories are untouched');
-- a station change reaches only later lines: the open order keeps its line's station
select is((select station from public.manage_upsert_category(pg_temp.t('A'), pg_temp.cat_id('A', 'Mains'), 'Mains', 'bar')), 'bar', 'the category Mains moves to the bar');
select is((select station from public.order_lines where id = '19f00000-0000-0000-0000-000000000001'), 'kitchen', 'the line already on the open order keeps its station');
select is((select station from public.manage_upsert_category(pg_temp.t('A'), pg_temp.cat_id('A', 'Mains'), 'Mains', 'kitchen')), 'kitchen', 'back to the kitchen');
-- reorder
select is((select string_agg(name, ',' order by sort_order) from public.manage_move_category(pg_temp.t('A'), pg_temp.cat_id('A', 'Sweets'), 0)), 'Sweets,Mains,Drinks', 'move a category to the top');
select is((select string_agg(name || sort_order, ',' order by sort_order) from public.manage_move_category(pg_temp.t('A'), pg_temp.cat_id('A', 'Sweets'), 99)), 'Mains1,Drinks2,Sweets3', 'an index past the end is clamped, and the order is renumbered 1..n');
select is((select string_agg(name, ',' order by sort_order) from public.manage_move_category(pg_temp.t('A'), pg_temp.cat_id('A', 'Sweets'), -5)), 'Sweets,Mains,Drinks', 'a negative index is clamped to the top');
select is((select string_agg(name, ',' order by sort_order) from public.manage_move_category(pg_temp.t('A'), pg_temp.cat_id('A', 'Sweets'), 1)), 'Mains,Sweets,Drinks', 'down one place');
select is(pg_temp.try($$select public.manage_move_category('19000000-0000-0000-0000-000000000001', '19c00000-0000-0000-0000-00000000000a', null)$$), '22023/invalid_input/to_index', 'a null index');
select is(pg_temp.try(format($$select public.manage_move_category('19000000-0000-0000-0000-000000000001', %L, 0)$$, pg_temp.cat_id('B', 'Mains B'))), 'MG010/not_found/', 'a category of another tenant cannot be moved');
-- delete
select is(pg_temp.try(format($$select public.manage_delete_category('19000000-0000-0000-0000-000000000001', %L)$$, pg_temp.cat_id('A', 'Mains'))), 'MG002/category_not_empty/items', 'MG002: a category with items cannot be deleted');
select is(pg_temp.try(format($$select public.manage_delete_category('19000000-0000-0000-0000-000000000001', %L)$$, pg_temp.cat_id('B', 'Mains B'))), 'MG010/not_found/', 'another tenant''s category is not found');
select is(pg_temp.try(format($$select public.manage_delete_category('19000000-0000-0000-0000-000000000001', %L)$$, pg_temp.cat_id('A', 'Sweets'))), 'ok', 'an empty one is deleted');
select is(pg_temp.cat_names('A'), 'Mains,Drinks', 'and is gone');
select is(pg_temp.try($$select public.manage_delete_category('19000000-0000-0000-0000-000000000001', gen_random_uuid())$$), 'MG010/not_found/', 'an unknown one is not found');
reset role;

-- ================================================================== menu items (AC 10)
select pg_temp.as_user('ma');
select is((select row(name, description, price_minor, currency, available, featured, sort_order, allergens, dietary)::text from public.manage_upsert_item(
  pg_temp.t('A'), null, pg_temp.cat_id('A', 'Mains'), ' Goulash ', 'Beef stew', 3900, '{milk,gluten,milk}', '{spicy}', null, null)),
  '(Goulash,"Beef stew",3900,RON,t,f,3,"{gluten,milk}",{spicy})', 'a manager creates an item: trimmed name, price in minor units, the tenant''s currency, last place, labels deduplicated and sorted, available by default, not starred');
select is((select row(price_minor, featured, available)::text from public.manage_upsert_item(
  pg_temp.t('A'), pg_temp.item_id('A', 'Goulash'), pg_temp.cat_id('A', 'Mains'), 'Goulash', 'Beef stew', 4100, null, null, false, true)), '(4100,t,f)', 'edits the price, stars it and marks it unavailable');
select is((select row(featured, available, allergens)::text from public.manage_upsert_item(
  pg_temp.t('A'), pg_temp.item_id('A', 'Goulash'), pg_temp.cat_id('A', 'Mains'), 'Goulash', null, 4100, null, null, null, null)), '(t,f,{})', 'a null available and a null featured leave them as they are; null labels clear them');
select is((select price_minor from public.manage_upsert_item(pg_temp.t('A'), null, pg_temp.cat_id('A', 'Mains'), 'Free sample', null, 0, null, null, null, null)), 0, 'a price of 0 is allowed');
select is((select price_minor from public.manage_upsert_item(pg_temp.t('A'), null, pg_temp.cat_id('A', 'Mains'), 'Gold plate', null, 100000000, null, null, null, null)), 100000000, 'the maximum is 1.000.000,00');
select is(pg_temp.try($$select public.manage_upsert_item('19000000-0000-0000-0000-000000000001', null, '19c00000-0000-0000-0000-00000000000a', 'Too dear', null, 100000001, null, null, null, null)$$), '22023/invalid_input/price_minor', 'one minor unit more is refused');
select is(pg_temp.try($$select public.manage_upsert_item('19000000-0000-0000-0000-000000000001', null, '19c00000-0000-0000-0000-00000000000a', 'Negative', null, -1, null, null, null, null)$$), '22023/invalid_input/price_minor', 'a negative price');
select is(pg_temp.try($$select public.manage_upsert_item('19000000-0000-0000-0000-000000000001', null, '19c00000-0000-0000-0000-00000000000a', 'No price', null, null, null, null, null, null)$$), '22023/invalid_input/price_minor', 'a null price');
select is(pg_temp.try($$select public.manage_upsert_item('19000000-0000-0000-0000-000000000001', null, '19c00000-0000-0000-0000-00000000000a', '  ', null, 100, null, null, null, null)$$), '22023/invalid_input/name', 'a blank name');
select is(pg_temp.try(format($$select public.manage_upsert_item('19000000-0000-0000-0000-000000000001', null, '19c00000-0000-0000-0000-00000000000a', %L, null, 100, null, null, null, null)$$, repeat('n', 121))), '22023/invalid_input/name', 'a name over 120 characters');
select is(pg_temp.try(format($$select public.manage_upsert_item('19000000-0000-0000-0000-000000000001', null, '19c00000-0000-0000-0000-00000000000a', 'x', %L, 100, null, null, null, null)$$, repeat('d', 1001))), '22023/invalid_input/description', 'a description over 1000 characters');
select is(pg_temp.try($$select public.manage_upsert_item('19000000-0000-0000-0000-000000000001', null, '19c00000-0000-0000-0000-00000000000a', 'x', null, 100, '{kryptonite}', null, null, null)$$), '22023/invalid_input/allergens', 'an unknown allergen');
select is(pg_temp.try($$select public.manage_upsert_item('19000000-0000-0000-0000-000000000001', null, '19c00000-0000-0000-0000-00000000000a', 'x', null, 100, null, '{keto}', null, null)$$), '22023/invalid_input/dietary', 'an unknown dietary tag');
select is(pg_temp.try(format($$select public.manage_upsert_item('19000000-0000-0000-0000-000000000001', null, %L, 'x', null, 100, null, null, null, null)$$, pg_temp.cat_id('B', 'Mains B'))), '22023/invalid_input/category_id', 'a category of another tenant');
select is(pg_temp.try($$select public.manage_upsert_item('19000000-0000-0000-0000-000000000001', null, null, 'x', null, 100, null, null, null, null)$$), '22023/invalid_input/category_id', 'a null category');
select is(pg_temp.try(format($$select public.manage_upsert_item('19000000-0000-0000-0000-000000000001', %L, '19c00000-0000-0000-0000-00000000000a', 'Hijack', null, 1, null, null, null, null)$$, pg_temp.item_id('B', 'Schnitzel B'))), 'MG010/not_found/', 'an item of another tenant is not found (MG010)');
select is(pg_temp.try($$select public.manage_upsert_item('19000000-0000-0000-0000-000000000001', gen_random_uuid(), '19c00000-0000-0000-0000-00000000000a', 'Ghost', null, 1, null, null, null, null)$$), 'MG010/not_found/', 'an unknown one');
select is((select price_minor from public.menu_items where id = pg_temp.item_id('B', 'Schnitzel B')), 4000, 'tenant B''s item is untouched');
-- the currency is the tenant's
reset role;
update public.tenants set currency = 'EUR', currency_symbol = 'EUR' where id = pg_temp.t('A');
update public.menu_items set currency = 'EUR' where tenant_id = pg_temp.t('A');
select pg_temp.as_user('ma');
select is((select currency from public.manage_upsert_item(pg_temp.t('A'), null, pg_temp.cat_id('A', 'Mains'), 'Euro dish', null, 1200, null, null, null, null)), 'EUR', 'a new item gets the tenant''s currency (EUR now)');
select is((select currency from public.manage_upsert_item(pg_temp.t('A'), pg_temp.item_id('A', 'Euro dish'), pg_temp.cat_id('A', 'Mains'), 'Euro dish', null, 1250, null, null, null, null)), 'EUR', 'and an edit keeps it');
reset role;
-- moving to another category: last place there
select pg_temp.as_user('ma');
select is((select sort_order from public.manage_upsert_item(pg_temp.t('A'), pg_temp.item_id('A', 'Free sample'), pg_temp.cat_id('A', 'Drinks'), 'Free sample', null, 0, null, null, null, null)), 2, 'an item moved to another category is last there');
-- reorder inside a category
select is(pg_temp.item_names(pg_temp.cat_id('A', 'Mains')), 'Schnitzel,Soup,Goulash,Gold plate,Euro dish', 'the order of Mains');
select is((select string_agg(name, ',' order by sort_order) from public.manage_move_item(pg_temp.t('A'), pg_temp.item_id('A', 'Euro dish'), 0)), 'Euro dish,Schnitzel,Soup,Goulash,Gold plate', 'move an item to the top');
select is((select string_agg(name || sort_order, ',' order by sort_order) from public.manage_move_item(pg_temp.t('A'), pg_temp.item_id('A', 'Euro dish'), 99)), 'Schnitzel1,Soup2,Goulash3,Gold plate4,Euro dish5', 'past the end is clamped; renumbered 1..n');
select is(pg_temp.try($$select public.manage_move_item('19000000-0000-0000-0000-000000000001', '19e00000-0000-0000-0000-000000000001', null)$$), '22023/invalid_input/to_index', 'a null index');
select is(pg_temp.try(format($$select public.manage_move_item('19000000-0000-0000-0000-000000000001', %L, 0)$$, pg_temp.item_id('B', 'Schnitzel B'))), 'MG010/not_found/', 'an item of another tenant cannot be moved');
reset role;

-- ---- the star on its own (manage_set_item_featured)
select pg_temp.as_user('ma');
select is((select featured from public.manage_set_item_featured(pg_temp.t('A'), pg_temp.item_id('A', 'Schnitzel'), true)), true, 'a manager stars an item');
reset role;
update public.menu_items set name = 'Schnitzel XL', price_minor = 4800 where id = pg_temp.item_id('A', 'Schnitzel');
select pg_temp.as_user('ma');
select is((select row(name, price_minor, featured)::text from public.manage_set_item_featured(pg_temp.t('A'), pg_temp.item_id('A', 'Schnitzel XL'), false)), '("Schnitzel XL",4800,f)', 'taking the star off keeps a concurrent edit of name and price');
select is(pg_temp.try(format($$select public.manage_set_item_featured('19000000-0000-0000-0000-000000000001', %L, null)$$, pg_temp.item_id('A', 'Schnitzel XL'))), '22023/invalid_input/featured', 'a null flag is refused');
select is(pg_temp.try(format($$select public.manage_set_item_featured('19000000-0000-0000-0000-000000000001', %L, true)$$, pg_temp.item_id('B', 'Schnitzel B'))), 'MG010/not_found/', 'another tenant''s item is not found');
select is(pg_temp.try($$select public.manage_set_item_featured('19000000-0000-0000-0000-000000000001', gen_random_uuid(), true)$$), 'MG010/not_found/', 'an unknown item is not found');
reset role;
update public.menu_items set name = 'Schnitzel' where id = pg_temp.item_id('A', 'Schnitzel XL');
update public.menu_items set price_minor = 4500 where id = pg_temp.item_id('A', 'Schnitzel');

-- ================================================================== archive or delete (Q-W, AC 10-11)
-- Soup is on an open order: it is archived. Goulash never was ordered: it is deleted.
select set_config('t.line_before', (select md5(row(name, unit_price_minor, currency, station, quantity, status, menu_item_id)::text) from public.order_lines where id = '19f00000-0000-0000-0000-000000000001'), false);
select pg_temp.as_user('ma');
select is((select public.manage_delete_item(pg_temp.t('A'), pg_temp.item_id('A', 'Goulash'))), 'deleted', 'an item with no history is deleted');
select is((select public.manage_delete_item(pg_temp.t('A'), pg_temp.item_id('A', 'Soup'))), 'archived', 'an item an order line references is archived (the order is still open)');
select is(pg_temp.try(format($$select public.manage_delete_item('19000000-0000-0000-0000-000000000001', %L)$$, pg_temp.item_id('A', 'Soup'))), 'MG010/not_found/', 'an archived item cannot be deleted again (no restore either)');
select is(pg_temp.try(format($$select public.manage_upsert_item('19000000-0000-0000-0000-000000000001', %L, '19c00000-0000-0000-0000-00000000000a', 'Soup', null, 1, null, null, null, null)$$, pg_temp.item_id('A', 'Soup'))), 'MG010/not_found/', 'nor edited');
select is(pg_temp.try(format($$select public.manage_move_item('19000000-0000-0000-0000-000000000001', %L, 0)$$, pg_temp.item_id('A', 'Soup'))), 'MG010/not_found/', 'nor moved');
select is(pg_temp.try(format($$select public.manage_set_item_featured('19000000-0000-0000-0000-000000000001', %L, true)$$, pg_temp.item_id('A', 'Soup'))), 'MG010/not_found/', 'nor starred');
select is(pg_temp.try(format($$select public.manage_delete_item('19000000-0000-0000-0000-000000000001', %L)$$, pg_temp.item_id('B', 'Schnitzel B'))), 'MG010/not_found/', 'an item of another tenant is not found');
reset role;
select is((select count(*)::int from public.menu_items where tenant_id = pg_temp.t('A') and name = 'Goulash'), 0, 'the deleted item is gone');
select is((select (archived_at is not null)::text || '/' || featured::text from public.menu_items where id = '19e00000-0000-0000-0000-000000000002'), 'true/false', 'the archived row stays, archived_at set, never starred');
select is((select md5(row(name, unit_price_minor, currency, station, quantity, status, menu_item_id)::text) from public.order_lines where id = '19f00000-0000-0000-0000-000000000001'), current_setting('t.line_before'), 'the open order''s line is unchanged (name, price, station, link)');
-- archived items are invisible to every client read
select pg_temp.as_anon();
select is((select count(*)::int from public.menu_items where tenant_id = pg_temp.t('A') and name = 'Soup'), 0, 'anon does not see the archived item (public menu and QR menu)');
select is((select count(*)::int from public.menu_items where tenant_id = pg_temp.t('A')), 5, 'and sees the others');
reset role;
select pg_temp.as_user('wa');
select is((select count(*)::int from public.menu_items where tenant_id = pg_temp.t('A') and name = 'Soup'), 0, 'a waiter does not see it (POS menu)');
select is(pg_temp.try(format($$select public.pos_add_line('19000000-0000-0000-0000-000000000001', '19b00000-0000-0000-0000-000000000001', %L, 1, null, gen_random_uuid())$$, '19e00000-0000-0000-0000-000000000002')), 'POS08/unavailable_item/archived', 'pos_add_line refuses an archived item (POS08, detail archived)');
select is(pg_temp.try($$select public.set_menu_item_available('19e00000-0000-0000-0000-000000000002', false)$$), '42501/forbidden/', 'the sold-out switch answers an archived item like an unknown one');
select is(pg_temp.try(format($$select public.pos_add_line('19000000-0000-0000-0000-000000000001', '19b00000-0000-0000-0000-000000000001', %L, 1, null, gen_random_uuid())$$, pg_temp.item_id('A', 'Schnitzel'))), 'ok', 'a live item can still be added');
reset role;
select pg_temp.as_user('ma');
select is((select count(*)::int from public.menu_items where tenant_id = pg_temp.t('A') and name = 'Soup'), 0, 'a manager''s own reads do not list it either');
select is(pg_temp.item_names(pg_temp.cat_id('A', 'Mains')), 'Schnitzel,Gold plate,Euro dish', 'the archived item is not in the category list');
-- a line replayed with its client key still returns the original row (the replay comes before the archived check)
reset role;
select is((select count(*)::int from public.order_lines where order_id = '19b00000-0000-0000-0000-000000000001'), 2, 'the order has the old Soup line and the new Schnitzel line');
-- category with only archived items can be deleted; the archived item goes with it, its order line keeps its snapshot
select pg_temp.as_user('ma');
select is(pg_temp.try(format($$select public.manage_delete_category('19000000-0000-0000-0000-000000000001', %L)$$, pg_temp.cat_id('A', 'Mains'))), 'MG002/category_not_empty/items', 'MG002 counts only non-archived items: Mains still has some');
reset role;
-- archive every live item of Drinks and Mains by hand, then the category can go
update public.menu_items set archived_at = now() where tenant_id = pg_temp.t('A') and category_id = pg_temp.cat_id('A', 'Mains');
select pg_temp.as_user('ma');
select is(pg_temp.try(format($$select public.manage_delete_category('19000000-0000-0000-0000-000000000001', %L)$$, pg_temp.cat_id('A', 'Mains'))), 'ok', 'a category with only archived items is deleted');
reset role;
select is((select name || '/' || (menu_item_id is null)::text from public.order_lines where id = '19f00000-0000-0000-0000-000000000001'), 'Soup/true', 'its archived item went with it: the order line keeps its name, only the link is cleared');

-- ================================================================== demo: the nightly reset restores what a demo member changed (AC 37)
select is((select count(*)::int from public.menu_items where tenant_id = '10000000-0000-0000-0000-000000000001' and featured), 3, 'the seeded demo menu has three starred dishes');
select is((select count(*)::int from public.menu_items where tenant_id = '10000000-0000-0000-0000-000000000001' and archived_at is not null), 1, 'and one archived dish');
select pg_temp.as_anon();
select is((select count(*)::int from public.menu_items where tenant_id = '10000000-0000-0000-0000-000000000001'), 28, 'which the public does not see (28 dishes)');
reset role;
select set_config('request.jwt.claims', '{"sub":"11111111-0000-0000-0000-000000000001","role":"authenticated","session_id":"47f655fb-40af-d90f-150e-b8d0baf51e7f"}', true), set_config('role', 'authenticated', true);
select lives_ok(format($$select public.set_tenant_money_display(%L, '€', 'prefix', false, '.', ',')$$, current_setting('t.demo')), 'the demo manager changes the money display');
select lives_ok(format($$select public.manage_replace_hours(%L, '[{"weekday":0,"opens_at":"08:00","closes_at":"09:00"}]')$$, current_setting('t.demo')), 'the hours');
select lives_ok(format($$select public.manage_upsert_category(%L, 'c0000000-0000-0000-0001-000000000005', 'Drinks renamed', 'kitchen')$$, current_setting('t.demo')), 'a category');
select lives_ok(format($$select public.manage_upsert_item(%L, 'e0000000-0000-0000-0001-000000000001', 'c0000000-0000-0000-0001-000000000001', 'Burtă changed', 'x', 1, null, null, true, false)$$, current_setting('t.demo')), 'an item (and its star taken off)');
select lives_ok(format($$select public.manage_delete_item(%L, 'e0000000-0000-0000-0001-000000000002')$$, current_setting('t.demo')), 'an item is deleted');
reset role;
update public.tenants set country = 'DE', timezone = 'UTC', name = 'Vandalised' where slug = 'bistro';
update public.menu_items set archived_at = null where id = 'e0000000-0000-0000-0001-000000000029';
select isnt(pg_temp.demo_projection(), current_setting('t.demo0'), 'the demo restaurant differs from the seed now');
select lives_ok($$select private.reset_demo_tenant('10000000-0000-0000-0000-000000000001')$$, 'the nightly reset runs');
select is(pg_temp.demo_projection(), current_setting('t.demo0'), 'profile, country, timezone, money display, hours, categories, items, stars and the archived dish are back exactly (same ids)');
select is((select row(currency_symbol, symbol_position, symbol_space, decimal_separator, thousands_separator, country)::text from public.tenants where slug = 'bistro'), '(lei,suffix,t,",",.,RO)', 'including the money display and the country');
select is((select count(*)::int from public.opening_hours where tenant_id = '10000000-0000-0000-0000-000000000001'), 7, 'and the seven seeded hour rows');

select * from finish();
rollback;
