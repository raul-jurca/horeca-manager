-- Spec 006 (manage), part 006c, task C1: tables. Areas, tables and map elements through the nine manage definers
-- (migration 20270110000100): isolation, roles, the plan feature (PL001) and the manage session (MG017), every error code,
-- max_areas (PL002), seats under a booking, tables in use, archive vs delete, the optimistic version, the exclusions of
-- archived tables in the POS, the reservations and the queue (20270110000200), the :tables Realtime topic, the revoked
-- direct grants (Q-X) and the demo reset.
--
-- try(sql) runs a statement as the current persona and returns 'ok' or 'SQLSTATE/message/detail', so one assertion
-- checks the code, the message and the detail. A refused call rolls its own effects back (a sub-transaction).
-- NOTE: now() is the start of this one transaction, so updated_at never changes between two calls here. A concurrent
-- change is simulated with pg_temp.bump (it moves updated_at forward with the trigger switched off).
begin;
select no_plan();

-- ================================================================== fixtures (as postgres)
create temp table ids (k text primary key, id uuid not null);
grant select on ids to public;
-- users: 22110000-...-NNNNNNNNNNNN, tenants: 22000000-...-NNNNNNNNNNNN
insert into ids
select k, ('22110000-0000-0000-0000-' || lpad((row_number() over (order by k))::text, 12, '0'))::uuid
from unnest(array['oa', 'ma', 'ha', 'wa', 'ka', 'ob', 'mm', 'ol', 'ou', 'orr', 'oq', 'stranger']) as k;
insert into ids
select 't_' || k, ('22000000-0000-0000-0000-' || lpad((row_number() over (order by k))::text, 12, '0'))::uuid
from unnest(array['A', 'B', 'M', 'L', 'U', 'R', 'Q']) as k;
create function pg_temp.u(p_k text) returns uuid language sql stable as $$ select id from ids where k = p_k $$;
create function pg_temp.t(p_k text) returns uuid language sql stable as $$ select id from ids where k = 't_' || p_k $$;

insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at)
select i.id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', i.k || '@mt.local', now()
from ids i where i.k !~ '^t_';

insert into public.tenants (id, slug, name, plan_code, is_demo, timezone) values
  (pg_temp.t('A'), 'mt-a', 'Mt A', 'full', false, 'UTC'),
  (pg_temp.t('B'), 'mt-b', 'Mt B', 'full', false, 'UTC'),
  (pg_temp.t('M'), 'mt-m', 'Mt M', 'menu', false, 'UTC'),
  (pg_temp.t('L'), 'mt-l', 'Mt L', 'service', false, 'UTC'),
  (pg_temp.t('U'), 'mt-u', 'Mt U', 'full', false, 'UTC'),
  (pg_temp.t('R'), 'mt-r', 'Mt R', 'full', false, 'UTC'),
  (pg_temp.t('Q'), 'mt-q', 'Mt Q', 'full', false, 'UTC');
insert into public.tenant_members (tenant_id, user_id, role, display_name) values
  (pg_temp.t('A'), pg_temp.u('oa'), 'owner', 'Olga'),
  (pg_temp.t('A'), pg_temp.u('ma'), 'manager', 'Mara'),
  (pg_temp.t('A'), pg_temp.u('ha'), 'host', 'Hana'),
  (pg_temp.t('A'), pg_temp.u('wa'), 'waiter', 'Wanda'),
  (pg_temp.t('A'), pg_temp.u('ka'), 'kitchen', 'Kai'),
  (pg_temp.t('B'), pg_temp.u('ob'), 'owner', 'Bea'),
  (pg_temp.t('M'), pg_temp.u('mm'), 'manager', 'Mia'),
  (pg_temp.t('L'), pg_temp.u('ol'), 'owner', 'Lena'),
  (pg_temp.t('U'), pg_temp.u('ou'), 'owner', 'Uma'),
  (pg_temp.t('R'), pg_temp.u('orr'), 'owner', 'Rae'),
  (pg_temp.t('Q'), pg_temp.u('oq'), 'owner', 'Quin');

-- L is over its plan's limit on purpose (Service allows 3 areas): four areas, one table, one element
insert into public.areas (id, tenant_id, name, sort_order) values
  ('22a00000-0000-0000-0000-00000000000a', pg_temp.t('L'), 'L1', 1),
  ('22a00000-0000-0000-0000-00000000000b', pg_temp.t('L'), 'L2', 2),
  ('22a00000-0000-0000-0000-00000000000c', pg_temp.t('L'), 'L3', 3),
  ('22a00000-0000-0000-0000-00000000000d', pg_temp.t('L'), 'L4', 4);

-- U: the tables in use. Hall (20x14) holds U1..U10; Annex is a second, empty area.
insert into public.areas (id, tenant_id, name, sort_order) values
  ('22a00000-0000-0000-0000-000000000001', pg_temp.t('U'), 'Hall', 1),
  ('22a00000-0000-0000-0000-000000000002', pg_temp.t('U'), 'Annex', 2);
insert into public.dining_tables (id, tenant_id, area_id, label, seats, pos_x, pos_y) values
  ('22d00000-0000-0000-0000-000000000001', pg_temp.t('U'), '22a00000-0000-0000-0000-000000000001', 'U1', 4, 0, 0),
  ('22d00000-0000-0000-0000-000000000002', pg_temp.t('U'), '22a00000-0000-0000-0000-000000000001', 'U2', 6, 3, 0),
  ('22d00000-0000-0000-0000-000000000003', pg_temp.t('U'), '22a00000-0000-0000-0000-000000000001', 'U3', 4, 6, 0),
  ('22d00000-0000-0000-0000-000000000004', pg_temp.t('U'), '22a00000-0000-0000-0000-000000000001', 'U4', 4, 9, 0),
  ('22d00000-0000-0000-0000-000000000005', pg_temp.t('U'), '22a00000-0000-0000-0000-000000000001', 'U5', 4, 12, 0),
  ('22d00000-0000-0000-0000-000000000006', pg_temp.t('U'), '22a00000-0000-0000-0000-000000000001', 'U6', 4, 0, 3),
  ('22d00000-0000-0000-0000-000000000007', pg_temp.t('U'), '22a00000-0000-0000-0000-000000000001', 'U7', 4, 3, 3),
  ('22d00000-0000-0000-0000-000000000008', pg_temp.t('U'), '22a00000-0000-0000-0000-000000000001', 'U8', 4, 6, 3),
  ('22d00000-0000-0000-0000-000000000009', pg_temp.t('U'), '22a00000-0000-0000-0000-000000000001', 'U9', 4, 9, 3),
  ('22d00000-0000-0000-0000-00000000000a', pg_temp.t('U'), '22a00000-0000-0000-0000-000000000001', 'U10', 4, 12, 3),
  ('22d00000-0000-0000-0000-00000000000b', pg_temp.t('U'), '22a00000-0000-0000-0000-000000000001', 'U11', 6, 16, 0);
create function pg_temp.ins_res(p_id uuid, p_table uuid, p_start timestamptz, p_end timestamptz, p_status text, p_party int)
returns void language sql as $$
  insert into public.reservations (id, tenant_id, starts_at, ends_at, party, name, phone, email, notify_channel, status, table_id, source, manage_token_hash)
  select p_id, d.tenant_id, p_start, p_end, p_party, 'Guest', '+40722000001', 'g@example.com', 'email', p_status, p_table, 'staff',
         extensions.digest(p_id::text, 'sha256')
  from public.dining_tables d where d.id = p_table;
$$;
create function pg_temp.ins_q(p_id uuid, p_table uuid, p_status text, p_pos int, p_joined timestamptz, p_closed timestamptz default null)
returns void language sql as $$
  insert into public.queue_entries (id, tenant_id, name, party, source, status, position, table_id, joined_at, called_at, closed_at, expires_at)
  select p_id, d.tenant_id, 'Guest', 2, 'door', p_status, p_pos, p_table, p_joined,
         case when p_status = 'called' then p_joined end, p_closed, now() + interval '5 hours'
  from public.dining_tables d where d.id = p_table;
$$;
-- U1: an open order
insert into public.orders (id, tenant_id, table_id, guest_count, opened_by) values
  ('22b00000-0000-0000-0000-000000000001', pg_temp.t('U'), '22d00000-0000-0000-0000-000000000001', 2, pg_temp.u('ou'));
-- U2 (6 seats): a booking of 4 in two days
select pg_temp.ins_res('22c00000-0000-0000-0000-000000000002', '22d00000-0000-0000-0000-000000000002',
  now() + interval '2 days', now() + interval '2 days 2 hours', 'booked', 4);
-- U3: a seated booking that ends in 90 minutes
select pg_temp.ins_res('22c00000-0000-0000-0000-000000000003', '22d00000-0000-0000-0000-000000000003',
  now() - interval '30 minutes', now() + interval '90 minutes', 'seated', 2);
-- U4: a called queue entry
select pg_temp.ins_q('22e00000-0000-0000-0000-000000000004', '22d00000-0000-0000-0000-000000000004', 'called', 1, now() - interval '1 hour');
-- U5: a queue entry seated in the current period, no order
select pg_temp.ins_q('22e00000-0000-0000-0000-000000000005', '22d00000-0000-0000-0000-000000000005', 'seated', 2, now() - interval '1 hour', now() - interval '10 minutes');
-- U6: history only (a closed order)
insert into public.orders (id, tenant_id, table_id, guest_count, opened_by, status, closed_at) values
  ('22b00000-0000-0000-0000-000000000006', pg_temp.t('U'), '22d00000-0000-0000-0000-000000000006', 2, pg_temp.u('ou'), 'closed', now() - interval '1 day');
-- U7: no history at all
-- U8: history only (a booking that ended yesterday)
select pg_temp.ins_res('22c00000-0000-0000-0000-000000000008', '22d00000-0000-0000-0000-000000000008',
  now() - interval '1 day 2 hours', now() - interval '1 day', 'seated', 2);
-- U9: a queue entry seated 10 minutes ago, then the party paid: an order closed 5 minutes ago (they have left)
select pg_temp.ins_q('22e00000-0000-0000-0000-000000000009', '22d00000-0000-0000-0000-000000000009', 'seated', 3, now() - interval '1 hour', now() - interval '10 minutes');
insert into public.orders (id, tenant_id, table_id, guest_count, opened_by, status, closed_at) values
  ('22b00000-0000-0000-0000-000000000009', pg_temp.t('U'), '22d00000-0000-0000-0000-000000000009', 2, pg_temp.u('ou'), 'closed', now() - interval '5 minutes');
-- U10: nothing (spare, used to open an order through the POS)
-- U11 (6 seats): a late guest: booked for 5 minutes ago, not arrived, not a no-show yet
select pg_temp.ins_res('22c00000-0000-0000-0000-00000000000b', '22d00000-0000-0000-0000-00000000000b',
  now() - interval '5 minutes', now() + interval '115 minutes', 'booked', 5);

-- R: reservations. One 4-seat table and one ARCHIVED 10-seat table; open every day 10:00-22:00 (UTC)
insert into public.areas (id, tenant_id, name) values ('22a00000-0000-0000-0000-0000000000a1', pg_temp.t('R'), 'Hall R');
insert into public.dining_tables (id, tenant_id, area_id, label, seats, pos_x, pos_y, archived_at) values
  ('22d00000-0000-0000-0000-0000000000a1', pg_temp.t('R'), '22a00000-0000-0000-0000-0000000000a1', 'R1', 4, 0, 0, null),
  ('22d00000-0000-0000-0000-0000000000a2', pg_temp.t('R'), '22a00000-0000-0000-0000-0000000000a1', 'RB', 10, 4, 0, now());
insert into public.opening_hours (tenant_id, weekday, opens_at, closes_at)
select pg_temp.t('R'), d, '10:00', '22:00' from generate_series(0, 6) d;
-- Q: the queue. A 4-seat table and an ARCHIVED 10-seat one, one waiting entry
insert into public.areas (id, tenant_id, name) values ('22a00000-0000-0000-0000-0000000000b1', pg_temp.t('Q'), 'Hall Q');
insert into public.dining_tables (id, tenant_id, area_id, label, seats, pos_x, pos_y, archived_at) values
  ('22d00000-0000-0000-0000-0000000000b1', pg_temp.t('Q'), '22a00000-0000-0000-0000-0000000000b1', 'Q1', 4, 0, 0, null),
  ('22d00000-0000-0000-0000-0000000000b2', pg_temp.t('Q'), '22a00000-0000-0000-0000-0000000000b1', 'QB', 10, 4, 0, now());
insert into public.queue_entries (id, tenant_id, name, party, source, status, position, joined_at, expires_at) values
  ('22e00000-0000-0000-0000-0000000000b1', pg_temp.t('Q'), 'Waiting', 2, 'door', 'waiting', 1, now() - interval '5 minutes', now() + interval '5 hours');

-- ---- helpers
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
-- a member whose manage session is not open (any earlier one is dropped)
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

-- values kept between statements (written by the personas, so open to everybody)
create temp table kv (k text primary key, v text not null);
grant all on kv to public;
create function pg_temp.id(p_k text) returns uuid language sql as $$ select v::uuid from kv where k = p_k $$;
create function pg_temp.ver(p_k text) returns text language sql as $$ select v from kv where k = p_k || '_v' $$;

-- security definer lookups (the personas cannot read everything)
create function pg_temp.d(p_t text, p_label text) returns uuid language sql security definer as $$
  select id from public.dining_tables where tenant_id = pg_temp.t(p_t) and label = p_label and archived_at is null $$;
create function pg_temp.d_any(p_t text, p_label text) returns uuid language sql security definer as $$
  select id from public.dining_tables where tenant_id = pg_temp.t(p_t) and label = p_label order by archived_at nulls first limit 1 $$;
create function pg_temp.a(p_t text, p_name text) returns uuid language sql security definer as $$
  select id from public.areas where tenant_id = pg_temp.t(p_t) and name = p_name $$;
create function pg_temp.v_of(p_table text, p_id uuid) returns timestamptz language plpgsql security definer as $$
declare v timestamptz;
begin execute format('select updated_at from public.%I where id = $1', p_table) into v using p_id; return v; end $$;
-- someone else saved it meanwhile: updated_at moves forward (trigger off for the statement)
create function pg_temp.bump(p_table text, p_id uuid) returns void language plpgsql security definer as $$
begin
  execute format('alter table public.%I disable trigger set_updated_at', p_table);
  execute format('update public.%I set updated_at = updated_at + interval ''5 seconds'' where id = $1', p_table) using p_id;
  execute format('alter table public.%I enable trigger set_updated_at', p_table);
end $$;
create function pg_temp.floor_of(p_t text) returns text language sql security definer as $$
  select coalesce(string_agg(label || ':' || seats || '@' || coalesce(a.name, '-') || '(' || pos_x || ',' || pos_y || ' ' || width || 'x' || height || ')'
                             || case when archived_at is not null then '!' else '' end, ' ' order by label), '')
  from public.dining_tables d left join public.areas a on a.id = d.area_id where d.tenant_id = pg_temp.t(p_t) $$;
create function pg_temp.n_msgs(p_t text) returns int language sql security definer as $$
  select count(*)::int from realtime.messages where topic = 'tenant:' || pg_temp.t(p_t) || ':tables' $$;

-- the nine writers, with arguments that are valid in shape (the gate answers before the arguments are looked at)
create function pg_temp.calls_for(p_t uuid) returns setof text language sql as $$
  select format(f, p_t) from unnest(array[
    $q$select public.manage_upsert_area(%L, null, null, 'X', 20, 14)$q$,
    $q$select public.manage_move_area(%L, gen_random_uuid(), 0)$q$,
    $q$select public.manage_delete_area(%L, gen_random_uuid())$q$,
    $q$select public.manage_upsert_table(%L, null, null, gen_random_uuid(), 'X', 2, 'square', 2, 2, 0, 0)$q$,
    $q$select public.manage_move_table(%L, gen_random_uuid(), now(), 0, 0, null)$q$,
    $q$select public.manage_delete_table(%L, gen_random_uuid())$q$,
    $q$select public.manage_upsert_map_element(%L, null, null, gen_random_uuid(), 'wall', null, 1, 1, 0, 0)$q$,
    $q$select public.manage_move_map_element(%L, gen_random_uuid(), now(), 0, 0, null)$q$,
    $q$select public.manage_delete_map_element(%L, gen_random_uuid())$q$]) f;
$$;
create temp table calls_a (sql text);
grant select on calls_a to public;
insert into calls_a select pg_temp.calls_for(pg_temp.t('A'));
create temp table calls_m (sql text);
grant select on calls_m to public;
insert into calls_m select pg_temp.calls_for(pg_temp.t('M'));

-- the demo floor as seeded (the reset test compares with it). supabase/seed-fixtures.sql adds an "E2E" area to the demo
-- on a local database; the reset never restores it, so it is left out of the comparison.
create function pg_temp.demo_floor() returns text language sql security definer as $$
  select md5(string_agg(x, E'\n' order by x)) || '|' || count(*) from (
    select 'a|' || (to_jsonb(r) - 'created_at' - 'updated_at')::text as x from public.areas r where r.tenant_id = '10000000-0000-0000-0000-000000000001' and r.id <> 'a0000000-0000-0000-0001-000000000003'
    union all select 'd|' || (to_jsonb(r) - 'created_at' - 'updated_at')::text from public.dining_tables r where r.tenant_id = '10000000-0000-0000-0000-000000000001' and r.area_id is distinct from 'a0000000-0000-0000-0001-000000000003'
    union all select 'm|' || (to_jsonb(r) - 'created_at' - 'updated_at')::text from public.map_elements r where r.tenant_id = '10000000-0000-0000-0000-000000000001'
  ) q
$$;
select set_config('t.floor0', pg_temp.demo_floor(), false);

-- ================================================================== shape, grants, policies (Q-X)
select is((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prosecdef
           and array_to_string(p.proconfig, ',') like '%search_path=""%'
           and p.proname in ('manage_upsert_area', 'manage_move_area', 'manage_delete_area', 'manage_upsert_table', 'manage_move_table',
                             'manage_delete_table', 'manage_upsert_map_element', 'manage_move_map_element', 'manage_delete_map_element')),
  9, 'the nine writers are security definer with an empty search_path (no overloads)');
select is((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace
           and p.proname in ('manage_upsert_area', 'manage_move_area', 'manage_delete_area', 'manage_upsert_table', 'manage_move_table',
                             'manage_delete_table', 'manage_upsert_map_element', 'manage_move_map_element', 'manage_delete_map_element')
           and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('public', p.oid, 'execute')
                or not has_function_privilege('authenticated', p.oid, 'execute'))),
  0, 'only authenticated may execute them (not anon, not public)');
select is((select count(*)::int from pg_proc p where p.pronamespace = 'private'::regnamespace
           and p.proname in ('tables_begin', 'tables_notify', 'tables_check_fit', 'tables_check_position', 'table_in_use', 'table_has_history', 'table_booking_over')
           and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))),
  0, 'the private helpers are not callable by clients');
select table_privs_are('public', 'areas', 'authenticated', array['SELECT'], 'authenticated holds select only on areas');
select table_privs_are('public', 'dining_tables', 'authenticated', array['SELECT'], 'authenticated holds select only on dining_tables');
select table_privs_are('public', 'map_elements', 'authenticated', array['SELECT'], 'authenticated holds select only on map_elements');
select table_privs_are('public', 'areas', 'anon', array[]::text[], 'anon holds nothing on areas');
select table_privs_are('public', 'dining_tables', 'anon', array[]::text[], 'anon holds nothing on dining_tables');
select is((select count(*)::int from information_schema.column_privileges where table_schema = 'public'
           and table_name in ('areas', 'dining_tables', 'map_elements') and grantee in ('anon', 'authenticated')
           and privilege_type in ('INSERT', 'UPDATE')),
  0, 'no column-level insert or update grant remains (hardening''s and phase 3''s are gone)');
select is((select count(*)::int from pg_policies where schemaname = 'public' and tablename in ('areas', 'dining_tables', 'map_elements') and cmd <> 'SELECT'),
  0, 'the three tables have no write policy');
select is((select count(*)::int from pg_policies where schemaname = 'public' and tablename in ('areas', 'dining_tables', 'map_elements') and cmd = 'SELECT'),
  3, 'and keep one read policy each');
select is((select count(*)::int from pg_tables where schemaname = 'public' and tablename in ('areas', 'dining_tables', 'map_elements') and rowsecurity), 3, 'RLS is on for all three');
select is((select count(*)::int from pg_indexes where schemaname = 'public' and tablename = 'dining_tables'
           and indexname = 'dining_tables_active_label_key' and indexdef like '%(tenant_id, label)%archived_at IS NULL%'), 1,
  'the label is unique among active tables only (partial unique index)');
select is((select count(*)::int from pg_constraint where conrelid = 'public.dining_tables'::regclass and contype = 'u'
           and conkey = array[(select attnum from pg_attribute where attrelid = 'public.dining_tables'::regclass and attname = 'tenant_id'),
                              (select attnum from pg_attribute where attrelid = 'public.dining_tables'::regclass and attname = 'label')]::smallint[]),
  0, 'the full unique (tenant_id, label) is gone');
select is((select count(*)::int from pg_indexes where schemaname = 'public' and tablename = 'dining_tables' and indexdef like '%tenant_id%' and indexname like 'dining_tables_%idx'), 2,
  'the tenant-first indexes of dining_tables exist');

-- every role, direct writes: permission denied (the hardening test of 006c)
create temp table direct (sql text);
grant select on direct to public;
insert into direct values
  ($$insert into public.areas (tenant_id, name) values ('22000000-0000-0000-0000-000000000001', 'D')$$),
  ($$update public.areas set name = 'D'$$),
  ($$delete from public.areas$$),
  ($$insert into public.dining_tables (tenant_id, area_id, label, seats) values ('22000000-0000-0000-0000-000000000001', gen_random_uuid(), 'D', 2)$$),
  ($$update public.dining_tables set label = 'D'$$),
  ($$update public.dining_tables set archived_at = now()$$),
  ($$delete from public.dining_tables$$),
  ($$insert into public.map_elements (tenant_id, area_id, kind, pos_x, pos_y, width, height) values ('22000000-0000-0000-0000-000000000001', gen_random_uuid(), 'wall', 0, 0, 1, 1)$$),
  ($$update public.map_elements set label = 'D'$$),
  ($$delete from public.map_elements$$),
  ($$truncate public.areas$$), ($$truncate public.dining_tables$$);
select pg_temp.as_user('oa');
select is((select count(*)::int from direct where pg_temp.try(sql) not like '42501/%'), 0, 'owner: every direct write on areas, dining_tables and map_elements is permission denied');
reset role;
select pg_temp.as_user('ma');
select is((select count(*)::int from direct where pg_temp.try(sql) not like '42501/%'), 0, 'manager: the same');
reset role;
select pg_temp.as_user('wa');
select is((select count(*)::int from direct where pg_temp.try(sql) not like '42501/%'), 0, 'waiter: the same');
reset role;
select pg_temp.as_user('ha');
select is((select count(*)::int from direct where pg_temp.try(sql) not like '42501/%'), 0, 'host: the same');
reset role;
select pg_temp.as_user('ka');
select is((select count(*)::int from direct where pg_temp.try(sql) not like '42501/%'), 0, 'kitchen: the same');
reset role;
select pg_temp.as_anon();
select is((select count(*)::int from direct where pg_temp.try(sql) not like '42501/%'), 0, 'anon: the same');
select is(pg_temp.try('select count(*) from public.dining_tables'), '42501/permission denied for table dining_tables/', 'anon cannot read the tables either');
reset role;

-- ================================================================== the gate: session, role, plan, tenant
select pg_temp.as_user_nosession('ma');
select is((select count(*)::int from calls_a where pg_temp.try(sql) not like 'MG017/reauth_required/reauth'), 0, 'a manager without a manage session: every writer is MG017');
reset role;
select pg_temp.as_user('ha');
select is((select count(*)::int from calls_a where pg_temp.try(sql) not like '42501/forbidden/%'), 0, 'host: every writer is refused (42501)');
reset role;
select pg_temp.as_user('wa');
select is((select count(*)::int from calls_a where pg_temp.try(sql) not like '42501/forbidden/%'), 0, 'waiter: every writer is refused');
reset role;
select pg_temp.as_user('ka');
select is((select count(*)::int from calls_a where pg_temp.try(sql) not like '42501/forbidden/%'), 0, 'kitchen: every writer is refused');
reset role;
select pg_temp.as_user('stranger');
select is((select count(*)::int from calls_a where pg_temp.try(sql) not like '42501/forbidden/%'), 0, 'a user with no membership: every writer is refused');
reset role;
select pg_temp.as_user('ob');
select is((select count(*)::int from calls_a where pg_temp.try(sql) not like '42501/forbidden/%'), 0, 'tenant B''s owner: every writer is refused on tenant A');
reset role;
select pg_temp.as_anon();
select is((select count(*)::int from calls_a where pg_temp.try(sql) not like '42501/%'), 0, 'anon cannot execute any writer');
reset role;
select pg_temp.as_user('mm');
select is((select count(*)::int from calls_m where pg_temp.try(sql) not like 'PL001/feature_not_in_plan/tables_admin'), 0, 'a Menu-plan manager: every writer is PL001 (detail tables_admin)');
reset role;

-- a member turned off loses the gate at once
update public.tenant_members set active = false where tenant_id = pg_temp.t('A') and user_id = pg_temp.u('wa');
select pg_temp.as_user('wa');
select is((select count(*)::int from calls_a where pg_temp.try(sql) not like '42501/%'), 0, 'a turned-off member: refused');
reset role;
update public.tenant_members set active = true where tenant_id = pg_temp.t('A') and user_id = pg_temp.u('wa');

-- ================================================================== areas
select pg_temp.as_user('oa');
with r as (select * from public.manage_upsert_area(pg_temp.t('A'), null, null, '  Salon  ', 24, 16))
insert into kv select 'a_salon', id::text from r union all select 'a_salon_v', updated_at::text from r;
select is((select (name, grid_width, grid_height, sort_order)::text from public.areas where id = pg_temp.id('a_salon')), '(Salon,24,16,1)', 'an owner creates an area (name trimmed, last place)');
reset role;
select pg_temp.as_user('ma');
with r as (select * from public.manage_upsert_area(pg_temp.t('A'), null, null, 'Terrace', 10, 8))
insert into kv select 'a_terr', id::text from r union all select 'a_terr_v', updated_at::text from r;
select is((select sort_order from public.areas where id = pg_temp.id('a_terr')), 2, 'a manager creates the next one');
select is((select string_agg(name, ',' order by sort_order) from public.manage_move_area(pg_temp.t('A'), pg_temp.id('a_terr'), 0)), 'Terrace,Salon', 'move_area reorders and returns the list');
select is((select string_agg(name, ',' order by sort_order) from public.manage_move_area(pg_temp.t('A'), pg_temp.id('a_terr'), 99)), 'Salon,Terrace', 'an index past the end is clamped');
select is(pg_temp.try(format($$select public.manage_move_area(%L, %L, null)$$, pg_temp.t('A'), pg_temp.id('a_terr'))), '22023/invalid_input/to_index', 'move_area: to_index null');
select is(pg_temp.try(format($$select public.manage_move_area(%L, gen_random_uuid(), 0)$$, pg_temp.t('A'))), 'MG010/not_found/', 'move_area: unknown area is MG010');
select is(pg_temp.try(format($$select public.manage_upsert_area(%L, null, null, '', 20, 14)$$, pg_temp.t('A'))), '22023/invalid_input/name', 'area name: empty');
select is(pg_temp.try(format($$select public.manage_upsert_area(%L, null, null, repeat('x', 121), 20, 14)$$, pg_temp.t('A'))), '22023/invalid_input/name', 'area name: 121 characters');
select is(pg_temp.try(format($$select public.manage_upsert_area(%L, null, null, E'a\nb', 20, 14)$$, pg_temp.t('A'))), '22023/invalid_input/name', 'area name: a control character');
select is(pg_temp.try(format($$select public.manage_upsert_area(%L, null, null, 'G', 3, 14)$$, pg_temp.t('A'))), '22023/invalid_input/grid_width', 'grid width 3');
select is(pg_temp.try(format($$select public.manage_upsert_area(%L, null, null, 'G', 201, 14)$$, pg_temp.t('A'))), '22023/invalid_input/grid_width', 'grid width 201');
select is(pg_temp.try(format($$select public.manage_upsert_area(%L, null, null, 'G', 20, null)$$, pg_temp.t('A'))), '22023/invalid_input/grid_height', 'grid height null');
select is(pg_temp.try(format($$select public.manage_upsert_area(%L, null, null, 'G', 4, 200)$$, pg_temp.t('A'))), 'ok', 'the grid may be 4 by 200');
select is(pg_temp.try(format($$select public.manage_upsert_area(%L, %L, null, 'G', 20, 14)$$, pg_temp.t('A'), pg_temp.id('a_terr'))), '22023/invalid_input/version', 'an update without a version');
-- unlimited on Full: five areas are fine
select is(pg_temp.try(format($$select public.manage_upsert_area(%L, null, null, 'Extra 1', 6, 6)$$, pg_temp.t('A'))), 'ok', 'Full: a third area');
select is(pg_temp.try(format($$select public.manage_upsert_area(%L, null, null, 'Extra 2', 6, 6)$$, pg_temp.t('A'))), 'ok', 'a fourth');
select is(pg_temp.try(format($$select public.manage_upsert_area(%L, null, null, 'Extra 3', 6, 6)$$, pg_temp.t('A'))), 'ok', 'and a fifth: no limit on Full');
reset role;

-- rename with a version, and a stale one
select pg_temp.as_user('oa');
select is((select name from public.manage_upsert_area(pg_temp.t('A'), pg_temp.id('a_terr'), pg_temp.ver('a_terr')::timestamptz, 'Patio', 10, 8)), 'Patio', 'rename with the version that was read');
select pg_temp.bump('areas', pg_temp.id('a_terr'));
select is(pg_temp.try(format($$select public.manage_upsert_area(%L, %L, %L, 'Late', 10, 8)$$, pg_temp.t('A'), pg_temp.id('a_terr'), pg_temp.ver('a_terr'))),
  'MG005/stale_version/', 'a stale area save is MG005');
select is((select name from public.areas where id = pg_temp.id('a_terr')), 'Patio', 'and changed nothing');
reset role;

-- ================================================================== tables and map elements: validation and fit
select pg_temp.as_user('ma');
with r as (select * from public.manage_upsert_table(pg_temp.t('A'), null, null, pg_temp.id('a_salon'), '  T1 ', 4, 'square', 2, 2, 2, 2))
insert into kv select 't1', id::text from r union all select 't1_v', updated_at::text from r;
select is((select (label, seats, shape, width, height, pos_x, pos_y, archived_at is null)::text from public.dining_tables where id = pg_temp.id('t1')),
  '(T1,4,square,2,2,2,2,t)', 'a manager creates a table (label trimmed)');
with r as (select * from public.manage_upsert_table(pg_temp.t('A'), null, null, pg_temp.id('a_salon'), 'T2', 2, 'rectangle', 3, 2, 6, 2))
insert into kv select 't2', id::text from r union all select 't2_v', updated_at::text from r;
select is(pg_temp.try(format($$select public.manage_upsert_table(%L, null, null, %L, 'T1', 2, 'square', 2, 2, 12, 2)$$, pg_temp.t('A'), pg_temp.id('a_salon'))), '22023/invalid_input/label_taken', 'a label already used by an active table');
select is(pg_temp.try(format($$select public.manage_upsert_table(%L, null, null, %L, '', 2, 'square', 2, 2, 12, 2)$$, pg_temp.t('A'), pg_temp.id('a_salon'))), '22023/invalid_input/label', 'label: empty');
select is(pg_temp.try(format($$select public.manage_upsert_table(%L, null, null, %L, repeat('x', 41), 2, 'square', 2, 2, 12, 2)$$, pg_temp.t('A'), pg_temp.id('a_salon'))), '22023/invalid_input/label', 'label: 41 characters');
select is(pg_temp.try(format($$select public.manage_upsert_table(%L, null, null, %L, 'X', 0, 'square', 2, 2, 12, 2)$$, pg_temp.t('A'), pg_temp.id('a_salon'))), '22023/invalid_input/seats', 'seats: 0');
select is(pg_temp.try(format($$select public.manage_upsert_table(%L, null, null, %L, 'X', 100, 'square', 2, 2, 12, 2)$$, pg_temp.t('A'), pg_temp.id('a_salon'))), '22023/invalid_input/seats', 'seats: 100');
select is(pg_temp.try(format($$select public.manage_upsert_table(%L, null, null, %L, 'X', 2, 'round', 2, 2, 12, 2)$$, pg_temp.t('A'), pg_temp.id('a_salon'))), '22023/invalid_input/shape', 'shape: round');
select is(pg_temp.try(format($$select public.manage_upsert_table(%L, null, null, %L, 'X', 2, 'square', 3, 2, 12, 2)$$, pg_temp.t('A'), pg_temp.id('a_salon'))), '22023/invalid_input/height', 'a square must have equal sides');
select is(pg_temp.try(format($$select public.manage_upsert_table(%L, null, null, %L, 'X', 2, 'rectangle', 21, 2, 12, 2)$$, pg_temp.t('A'), pg_temp.id('a_salon'))), '22023/invalid_input/width', 'width 21');
select is(pg_temp.try(format($$select public.manage_upsert_table(%L, null, null, %L, 'X', 2, 'rectangle', 2, 0, 12, 2)$$, pg_temp.t('A'), pg_temp.id('a_salon'))), '22023/invalid_input/height', 'height 0');
select is(pg_temp.try(format($$select public.manage_upsert_table(%L, null, null, %L, 'X', 1, 'stool', 2, 1, 12, 2)$$, pg_temp.t('A'), pg_temp.id('a_salon'))), '22023/invalid_input/width', 'a stool is 1x1');
select is(pg_temp.try(format($$select public.manage_upsert_table(%L, null, null, %L, 'X', 2, 'stool', 1, 1, 12, 2)$$, pg_temp.t('A'), pg_temp.id('a_salon'))), '22023/invalid_input/seats', 'a stool has one seat');
select is(pg_temp.try(format($$select public.manage_upsert_table(%L, null, null, %L, 'S1', 1, 'stool', 1, 1, 12, 2)$$, pg_temp.t('A'), pg_temp.id('a_salon'))), 'ok', 'a stool: 1x1, one seat');
select is(pg_temp.try(format($$select public.manage_upsert_table(%L, null, null, %L, 'X', 2, 'square', 2, 2, null, 2)$$, pg_temp.t('A'), pg_temp.id('a_salon'))), '22023/invalid_input/pos_x', 'pos_x null');
select is(pg_temp.try(format($$select public.manage_upsert_table(%L, null, null, %L, 'X', 2, 'square', 2, 2, 2, -1)$$, pg_temp.t('A'), pg_temp.id('a_salon'))), '22023/invalid_input/pos_y', 'pos_y negative');
select is(pg_temp.try(format($$select public.manage_upsert_table(%L, null, null, null, 'X', 2, 'square', 2, 2, 12, 2)$$, pg_temp.t('A'))), '22023/invalid_input/area_id', 'area_id null');
select is(pg_temp.try(format($$select public.manage_upsert_table(%L, null, null, gen_random_uuid(), 'X', 2, 'square', 2, 2, 12, 2)$$, pg_temp.t('A'))), '22023/invalid_input/area_id', 'area_id unknown');
select is(pg_temp.try(format($$select public.manage_upsert_table(%L, null, null, %L, 'X', 2, 'square', 2, 2, 12, 2)$$, pg_temp.t('A'), pg_temp.a('B', 'zz'))), '22023/invalid_input/area_id', 'area_id of nothing');
-- fit (MG004)
select is(pg_temp.try(format($$select public.manage_upsert_table(%L, null, null, %L, 'X', 2, 'square', 2, 2, 3, 3)$$, pg_temp.t('A'), pg_temp.id('a_salon'))), 'MG004/map_conflict/overlap', 'a table on another table: MG004 overlap');
select is(pg_temp.try(format($$select public.manage_upsert_table(%L, null, null, %L, 'X', 2, 'square', 2, 2, 23, 2)$$, pg_temp.t('A'), pg_temp.id('a_salon'))), 'MG004/map_conflict/bounds', 'off the grid to the right: MG004 bounds');
select is(pg_temp.try(format($$select public.manage_upsert_table(%L, null, null, %L, 'X', 2, 'square', 2, 2, 2, 15)$$, pg_temp.t('A'), pg_temp.id('a_salon'))), 'MG004/map_conflict/bounds', 'off the grid at the bottom');
select is(pg_temp.try(format($$select public.manage_upsert_table(%L, null, null, %L, 'X', 2, 'square', 2, 2, 22, 14)$$, pg_temp.t('A'), pg_temp.id('a_salon'))), 'ok', 'the last cell of a 24x16 grid fits (x 22-23, y 14-15)');
select is(pg_temp.try(format($$select public.manage_upsert_table(%L, null, null, %L, 'X2', 2, 'square', 2, 2, 4, 2)$$, pg_temp.t('A'), pg_temp.id('a_salon'))), 'ok', 'touching edges is not an overlap (T1 ends at x 3, this starts at 4)');
with r as (select * from public.manage_upsert_map_element(pg_temp.t('A'), null, null, pg_temp.id('a_salon'), 'wall', '  ', 24, 1, 0, 0))
insert into kv select 'e_wall', id::text from r union all select 'e_wall_v', updated_at::text from r;
select is((select (kind, label, width, height)::text from public.map_elements where id = pg_temp.id('e_wall')), '(wall,,24,1)', 'a wall; a blank label is none');
with r as (select * from public.manage_upsert_map_element(pg_temp.t('A'), null, null, pg_temp.id('a_salon'), 'bar', 'Bar', 4, 2, 10, 10))
insert into kv select 'e_bar', id::text from r union all select 'e_bar_v', updated_at::text from r;
select is(pg_temp.try(format($$select public.manage_upsert_map_element(%L, null, null, %L, 'entrance', 'Door', 2, 1, 11, 11)$$, pg_temp.t('A'), pg_temp.id('a_salon'))), 'MG004/map_conflict/overlap', 'an element on an element');
select is(pg_temp.try(format($$select public.manage_upsert_map_element(%L, null, null, %L, 'entrance', 'Door', 2, 1, 2, 2)$$, pg_temp.t('A'), pg_temp.id('a_salon'))), 'MG004/map_conflict/overlap', 'an element on a table');
select is(pg_temp.try(format($$select public.manage_upsert_table(%L, null, null, %L, 'X', 2, 'square', 2, 2, 10, 9)$$, pg_temp.t('A'), pg_temp.id('a_salon'))), 'MG004/map_conflict/overlap', 'a table on an element');
select is(pg_temp.try(format($$select public.manage_upsert_map_element(%L, null, null, %L, 'wall', null, 25, 1, 0, 5)$$, pg_temp.t('A'), pg_temp.id('a_salon'))), 'MG004/map_conflict/bounds', 'an element wider than the grid');
select is(pg_temp.try(format($$select public.manage_upsert_map_element(%L, null, null, %L, 'door', null, 1, 1, 0, 5)$$, pg_temp.t('A'), pg_temp.id('a_salon'))), '22023/invalid_input/kind', 'kind: door');
select is(pg_temp.try(format($$select public.manage_upsert_map_element(%L, null, null, %L, 'wall', repeat('x', 41), 1, 1, 0, 5)$$, pg_temp.t('A'), pg_temp.id('a_salon'))), '22023/invalid_input/label', 'element label: 41 characters');
select is(pg_temp.try(format($$select public.manage_upsert_map_element(%L, null, null, %L, 'wall', null, 0, 1, 0, 5)$$, pg_temp.t('A'), pg_temp.id('a_salon'))), '22023/invalid_input/width', 'element width 0');
select is(pg_temp.try(format($$select public.manage_upsert_map_element(%L, null, null, %L, 'wall', null, 1, 201, 0, 5)$$, pg_temp.t('A'), pg_temp.id('a_salon'))), '22023/invalid_input/height', 'element height 201');
reset role;

-- ================================================================== drag, versions, area change
select pg_temp.as_user('ma');
select is((select (pos_x, pos_y, label, seats, width, height)::text from public.manage_move_table(pg_temp.t('A'), pg_temp.id('t1'), pg_temp.ver('t1')::timestamptz, 2, 6, null)),
  '(2,6,T1,4,2,2)', 'a drag writes the position only');
select pg_temp.bump('dining_tables', pg_temp.id('t1'));
select is(pg_temp.try(format($$select public.manage_move_table(%L, %L, %L, 2, 8, null)$$, pg_temp.t('A'), pg_temp.id('t1'), pg_temp.ver('t1'))), 'MG005/stale_version/', 'a drag with a stale version is MG005');
select is((select pos_y from public.dining_tables where id = pg_temp.id('t1')), 6, 'and moved nothing');
select is(pg_temp.try(format($$select public.manage_move_table(%L, %L, %L, 2, 8, null)$$, pg_temp.t('A'), pg_temp.id('t1'), pg_temp.v_of('dining_tables', pg_temp.id('t1')))), 'ok', 'with the current version it saves');
select is(pg_temp.try(format($$select public.manage_move_table(%L, %L, null, 2, 8, null)$$, pg_temp.t('A'), pg_temp.id('t1'))), '22023/invalid_input/version', 'a drag without a version');
select is(pg_temp.try(format($$select public.manage_move_table(%L, %L, now(), -1, 8, null)$$, pg_temp.t('A'), pg_temp.id('t1'))), '22023/invalid_input/pos_x', 'a drag to x -1');
select is(pg_temp.try(format($$select public.manage_move_table(%L, %L, %L, 5, 2, null)$$, pg_temp.t('A'), pg_temp.id('t1'), pg_temp.v_of('dining_tables', pg_temp.id('t1')))), 'MG004/map_conflict/overlap', 'a drag onto T2 (x 6-8): MG004');
select is(pg_temp.try(format($$select public.manage_move_table(%L, %L, %L, 23, 2, null)$$, pg_temp.t('A'), pg_temp.id('t1'), pg_temp.v_of('dining_tables', pg_temp.id('t1')))), 'MG004/map_conflict/bounds', 'a drag off the grid');
select is(pg_temp.try(format($$select public.manage_move_table(%L, gen_random_uuid(), now(), 2, 2, null)$$, pg_temp.t('A'))), 'MG010/not_found/', 'a drag of an unknown table');
-- another area (not in use): fits there or not
select is(pg_temp.try(format($$select public.manage_move_table(%L, %L, %L, 20, 2, %L)$$, pg_temp.t('A'), pg_temp.id('t1'), pg_temp.v_of('dining_tables', pg_temp.id('t1')), pg_temp.id('a_terr'))), 'MG004/map_conflict/bounds', 'moved to Patio (10 wide) at x 20: bounds');
select is((select a.name from public.manage_move_table(pg_temp.t('A'), pg_temp.id('t1'), pg_temp.v_of('dining_tables', pg_temp.id('t1')), 1, 1, pg_temp.id('a_terr')) t join public.areas a on a.id = t.area_id), 'Patio', 'a table that is not in use moves to another area');
select is(pg_temp.try(format($$select public.manage_move_table(%L, %L, %L, 1, 1, gen_random_uuid())$$, pg_temp.t('A'), pg_temp.id('t1'), pg_temp.v_of('dining_tables', pg_temp.id('t1')))), '22023/invalid_input/area_id', 'to an unknown area');
-- elements
select is((select (pos_x, pos_y, kind)::text from public.manage_move_map_element(pg_temp.t('A'), pg_temp.id('e_bar'), pg_temp.ver('e_bar')::timestamptz, 12, 10, null)), '(12,10,bar)', 'an element drag writes the position');
select pg_temp.bump('map_elements', pg_temp.id('e_bar'));
select is(pg_temp.try(format($$select public.manage_move_map_element(%L, %L, %L, 12, 12, null)$$, pg_temp.t('A'), pg_temp.id('e_bar'), pg_temp.ver('e_bar'))), 'MG005/stale_version/', 'a stale element drag is MG005');
select is(pg_temp.try(format($$select public.manage_upsert_map_element(%L, %L, %L, %L, 'bar', 'Bar', 4, 2, 12, 12)$$, pg_temp.t('A'), pg_temp.id('e_bar'), pg_temp.ver('e_bar'), pg_temp.id('a_salon'))), 'MG005/stale_version/', 'and a stale element edit');
select is((select label from public.manage_upsert_map_element(pg_temp.t('A'), pg_temp.id('e_bar'), pg_temp.v_of('map_elements', pg_temp.id('e_bar')), pg_temp.id('a_salon'), 'bar', 'Cocktail bar', 4, 2, 12, 10)), 'Cocktail bar', 'an element edit with the current version');
select is(pg_temp.try(format($$select public.manage_move_map_element(%L, %L, %L, 3, 3, %L)$$, pg_temp.t('A'), pg_temp.id('e_bar'), pg_temp.v_of('map_elements', pg_temp.id('e_bar')), pg_temp.id('a_terr'))), 'ok', 'an element moves to another area');
-- table edits through the side panel
select pg_temp.bump('dining_tables', pg_temp.id('t2'));
select is(pg_temp.try(format($$select public.manage_upsert_table(%L, %L, %L, %L, 'T2', 2, 'rectangle', 3, 2, 6, 2)$$, pg_temp.t('A'), pg_temp.id('t2'), pg_temp.ver('t2'), pg_temp.id('a_salon'))), 'MG005/stale_version/', 'a stale table edit is MG005');
select is((select (label, seats, width)::text from public.manage_upsert_table(pg_temp.t('A'), pg_temp.id('t2'), pg_temp.v_of('dining_tables', pg_temp.id('t2')), pg_temp.id('a_salon'), 'T2b', 3, 'rectangle', 4, 2, 6, 2)), '(T2b,3,4)', 'the edit with the current version');
select is(pg_temp.try(format($$select public.manage_upsert_table(%L, %L, %L, %L, 'S1', 2, 'rectangle', 4, 2, 6, 2)$$, pg_temp.t('A'), pg_temp.id('t2'), pg_temp.v_of('dining_tables', pg_temp.id('t2')), pg_temp.id('a_salon'))), '22023/invalid_input/label_taken', 'renaming onto another active table''s label');
select is(pg_temp.try(format($$select public.manage_upsert_table(%L, %L, %L, %L, 'T2b', 3, 'rectangle', 4, 2, 6, 3)$$, pg_temp.t('A'), pg_temp.id('t2'), pg_temp.v_of('dining_tables', pg_temp.id('t2')), pg_temp.id('a_salon'))), 'ok', 'keeping its own label is not a clash (and the table is saved at its new spot)');
reset role;

-- ================================================================== resizing and deleting areas
select pg_temp.as_user('oa');
select is(pg_temp.try(format($$select public.manage_upsert_area(%L, %L, %L, 'Salon', 8, 8)$$, pg_temp.t('A'), pg_temp.id('a_salon'), pg_temp.v_of('areas', pg_temp.id('a_salon')))), 'MG004/map_conflict/bounds', 'shrinking the grid under an item: MG004 bounds');
select is(pg_temp.try(format($$select public.manage_upsert_area(%L, %L, %L, 'Salon', 30, 20)$$, pg_temp.t('A'), pg_temp.id('a_salon'), pg_temp.v_of('areas', pg_temp.id('a_salon')))), 'ok', 'growing it is fine');
select is(pg_temp.try(format($$select public.manage_delete_area(%L, %L)$$, pg_temp.t('A'), pg_temp.id('a_salon'))), 'MG003/area_not_empty/tables', 'an area with tables: MG003 (tables)');
select is(pg_temp.try(format($$select public.manage_delete_area(%L, %L)$$, pg_temp.t('A'), pg_temp.id('a_terr'))), 'MG003/area_not_empty/tables', 'Patio has T1 now: MG003');
select is(pg_temp.try(format($$select public.manage_delete_area(%L, gen_random_uuid())$$, pg_temp.t('A'))), 'MG010/not_found/', 'an unknown area: MG010');
select is(pg_temp.try(format($$select public.manage_delete_area(%L, %L)$$, pg_temp.t('A'), pg_temp.a('B', 'none'))), 'MG010/not_found/', 'a foreign area: MG010');
-- an area with only an element
select is((select count(*)::int from public.manage_upsert_area(pg_temp.t('A'), null, null, 'Cellar', 6, 6)), 1, 'a fresh area');
select is((select count(*)::int from public.manage_upsert_map_element(pg_temp.t('A'), null, null, pg_temp.a('A', 'Cellar'), 'wall', null, 2, 1, 0, 0)), 1, 'with a wall');
select is(pg_temp.try(format($$select public.manage_delete_area(%L, %L)$$, pg_temp.t('A'), pg_temp.a('A', 'Cellar'))), 'MG003/area_not_empty/map_elements', 'an area with only a map element: MG003 (map_elements)');
select is((select count(*)::int from public.manage_delete_map_element(pg_temp.t('A'), (select id from public.map_elements where area_id = pg_temp.a('A', 'Cellar')))), 1, 'the element is deleted');
select is(pg_temp.try(format($$select public.manage_delete_map_element(%L, %L)$$, pg_temp.t('A'), pg_temp.id('e_wall') )), 'ok', 'another element is deleted');
select is(pg_temp.try(format($$select public.manage_delete_map_element(%L, %L)$$, pg_temp.t('A'), pg_temp.id('e_wall') )), 'MG010/not_found/', 'twice: MG010');
select is(pg_temp.try(format($$select public.manage_delete_area(%L, %L)$$, pg_temp.t('A'), pg_temp.a('A', 'Cellar'))), 'ok', 'an empty area is deleted');
select is((select count(*)::int from public.areas where tenant_id = pg_temp.t('A') and name = 'Cellar'), 0, 'and gone');
reset role;

-- ================================================================== max_areas (PL002)
select pg_temp.as_user('ol');
select is(pg_temp.try(format($$select public.manage_upsert_area(%L, null, null, 'L5', 10, 10)$$, pg_temp.t('L'))), 'PL002/limit_reached/max_areas', 'Service has 3 areas and L has 4: a new one is PL002 (detail max_areas)');
select is((select name from public.manage_upsert_area(pg_temp.t('L'), '22a00000-0000-0000-0000-00000000000a', pg_temp.v_of('areas', '22a00000-0000-0000-0000-00000000000a'), 'L1 renamed', 20, 14)), 'L1 renamed', 'over the limit the existing areas can still be edited (data is never deleted)');
select is(pg_temp.try(format($$select public.manage_delete_area(%L, '22a00000-0000-0000-0000-00000000000d')$$, pg_temp.t('L'))), 'ok', 'and deleted');
select is(pg_temp.try(format($$select public.manage_upsert_area(%L, null, null, 'L5', 10, 10)$$, pg_temp.t('L'))), 'PL002/limit_reached/max_areas', 'three left: at the limit, still refused');
select is(pg_temp.try(format($$select public.manage_delete_area(%L, '22a00000-0000-0000-0000-00000000000c')$$, pg_temp.t('L'))), 'ok', 'delete one more');
select is(pg_temp.try(format($$select public.manage_upsert_area(%L, null, null, 'L5', 10, 10)$$, pg_temp.t('L'))), 'ok', 'two left: a third is allowed');
reset role;

-- ================================================================== tenant isolation
select pg_temp.as_user('ob');
select is((select count(*)::int from public.areas where tenant_id = pg_temp.t('A')), 0, 'B cannot read A''s areas');
select is((select count(*)::int from public.dining_tables where tenant_id = pg_temp.t('A')), 0, 'nor A''s tables');
select is((select count(*)::int from public.map_elements where tenant_id = pg_temp.t('A')), 0, 'nor A''s map elements');
select is(pg_temp.try(format($$select public.manage_upsert_area(%L, %L, now(), 'Mine now', 10, 10)$$, pg_temp.t('B'), pg_temp.id('a_salon'))), 'MG010/not_found/', 'B''s owner naming A''s area under B''s id: MG010');
select is(pg_temp.try(format($$select public.manage_move_table(%L, %L, now(), 0, 0, null)$$, pg_temp.t('B'), pg_temp.id('t2'))), 'MG010/not_found/', 'moving A''s table: MG010');
select is(pg_temp.try(format($$select public.manage_delete_table(%L, %L)$$, pg_temp.t('B'), pg_temp.id('t2'))), 'MG010/not_found/', 'deleting A''s table: MG010');
select is(pg_temp.try(format($$select public.manage_upsert_table(%L, %L, now(), %L, 'T9', 2, 'square', 2, 2, 0, 0)$$, pg_temp.t('B'), pg_temp.id('t2'), pg_temp.id('a_salon'))), '22023/invalid_input/area_id', 'a table in A''s area under B''s id: the area is not B''s');
select is(pg_temp.try(format($$select public.manage_delete_map_element(%L, %L)$$, pg_temp.t('B'), pg_temp.id('e_bar'))), 'MG010/not_found/', 'deleting A''s element: MG010');
select is(pg_temp.try(format($$select public.manage_move_map_element(%L, %L, now(), 0, 0, null)$$, pg_temp.t('B'), pg_temp.id('e_bar'))), 'MG010/not_found/', 'moving A''s element: MG010');
select is(pg_temp.try(format($$select public.manage_move_area(%L, %L, 0)$$, pg_temp.t('B'), pg_temp.id('a_salon'))), 'MG010/not_found/', 'reordering A''s area: MG010');
reset role;
select is(pg_temp.floor_of('B'), '', 'B has no table, and A''s were not touched by it');
select is((select count(*)::int from public.areas where tenant_id = pg_temp.t('B')), 0, 'B has no area either');

-- ================================================================== tables in use, archive and delete
select pg_temp.as_user('ou');
select is(pg_temp.try(format($$select public.manage_delete_table(%L, %L)$$, pg_temp.t('U'), pg_temp.d('U', 'U1'))),
  'MG006/table_in_use/order:22b00000-0000-0000-0000-000000000001', 'an open order: delete is MG006 (order)');
select is(pg_temp.try(format($$select public.manage_move_table(%L, %L, %L, 0, 0, %L)$$, pg_temp.t('U'), pg_temp.d('U', 'U1'), pg_temp.v_of('dining_tables', pg_temp.d('U', 'U1')), pg_temp.a('U', 'Annex'))),
  'MG006/table_in_use/order:22b00000-0000-0000-0000-000000000001', 'and so is moving it to another area');
select is(pg_temp.try(format($$select public.manage_upsert_table(%L, %L, %L, %L, 'U1', 4, 'square', 2, 2, 0, 0)$$, pg_temp.t('U'), pg_temp.d('U', 'U1'), pg_temp.v_of('dining_tables', pg_temp.d('U', 'U1')), pg_temp.a('U', 'Annex'))),
  'MG006/table_in_use/order:22b00000-0000-0000-0000-000000000001', 'and the side panel changing its area');
select is(pg_temp.try(format($$select public.manage_move_table(%L, %L, %L, 0, 6, null)$$, pg_temp.t('U'), pg_temp.d('U', 'U1'), pg_temp.v_of('dining_tables', pg_temp.d('U', 'U1')))),
  'ok', 'but a table in use can be dragged inside its own area');
select is(pg_temp.try(format($$select public.manage_upsert_table(%L, %L, %L, %L, 'U1 window', 4, 'square', 2, 2, 0, 6)$$, pg_temp.t('U'), pg_temp.d('U', 'U1'), pg_temp.v_of('dining_tables', pg_temp.d('U', 'U1')), pg_temp.a('U', 'Hall'))),
  'ok', 'and renamed');
-- U2: a future booking of 4 on a 6-seat table
select is(pg_temp.try(format($$select public.manage_upsert_table(%L, %L, %L, %L, 'U2', 3, 'square', 2, 2, 3, 0)$$, pg_temp.t('U'), pg_temp.d('U', 'U2'), pg_temp.v_of('dining_tables', pg_temp.d('U', 'U2')), pg_temp.a('U', 'Hall'))),
  'MG006/table_in_use/seats:22c00000-0000-0000-0000-000000000002', 'seats 6 to 3 under a booking of 4: MG006 (seats:<booking>)');
select is(pg_temp.try(format($$select public.manage_upsert_table(%L, %L, %L, %L, 'U2', 4, 'square', 2, 2, 3, 0)$$, pg_temp.t('U'), pg_temp.d('U', 'U2'), pg_temp.v_of('dining_tables', pg_temp.d('U', 'U2')), pg_temp.a('U', 'Hall'))),
  'ok', 'seats 6 to 4 still seats the party of 4');
select is(pg_temp.try(format($$select public.manage_upsert_table(%L, %L, %L, %L, 'U2', 9, 'square', 2, 2, 3, 0)$$, pg_temp.t('U'), pg_temp.d('U', 'U2'), pg_temp.v_of('dining_tables', pg_temp.d('U', 'U2')), pg_temp.a('U', 'Hall'))),
  'ok', 'more seats are always fine');
select is(pg_temp.try(format($$select public.manage_delete_table(%L, %L)$$, pg_temp.t('U'), pg_temp.d('U', 'U2'))),
  'MG006/table_in_use/booking:22c00000-0000-0000-0000-000000000002', 'a future booking: delete is MG006 (booking)');
select is(pg_temp.try(format($$select public.manage_move_table(%L, %L, %L, 0, 0, %L)$$, pg_temp.t('U'), pg_temp.d('U', 'U2'), pg_temp.v_of('dining_tables', pg_temp.d('U', 'U2')), pg_temp.a('U', 'Annex'))),
  'MG006/table_in_use/booking:22c00000-0000-0000-0000-000000000002', 'and so is moving it to another area');
select is(pg_temp.try(format($$select public.manage_delete_table(%L, %L)$$, pg_temp.t('U'), pg_temp.d('U', 'U3'))),
  'MG006/table_in_use/seated:22c00000-0000-0000-0000-000000000003', 'a seated booking that ends in the future: MG006 (seated)');
select is(pg_temp.try(format($$select public.manage_move_table(%L, %L, %L, 0, 0, %L)$$, pg_temp.t('U'), pg_temp.d('U', 'U3'), pg_temp.v_of('dining_tables', pg_temp.d('U', 'U3')), pg_temp.a('U', 'Annex'))),
  'MG006/table_in_use/seated:22c00000-0000-0000-0000-000000000003', 'also for an area move');
select is(pg_temp.try(format($$select public.manage_delete_table(%L, %L)$$, pg_temp.t('U'), pg_temp.d('U', 'U4'))),
  'MG006/table_in_use/called:22e00000-0000-0000-0000-000000000004', 'a called queue entry: MG006 (called)');
select is(pg_temp.try(format($$select public.manage_move_table(%L, %L, %L, 0, 0, %L)$$, pg_temp.t('U'), pg_temp.d('U', 'U4'), pg_temp.v_of('dining_tables', pg_temp.d('U', 'U4')), pg_temp.a('U', 'Annex'))),
  'MG006/table_in_use/called:22e00000-0000-0000-0000-000000000004', 'also for an area move');
select is(pg_temp.try(format($$select public.manage_delete_table(%L, %L)$$, pg_temp.t('U'), pg_temp.d('U', 'U5'))),
  'MG006/table_in_use/queue_seated:22e00000-0000-0000-0000-000000000005', 'a queue entry seated in the current period, no order: MG006 (queue_seated)');
select is(pg_temp.try(format($$select public.manage_move_table(%L, %L, %L, 0, 0, %L)$$, pg_temp.t('U'), pg_temp.d('U', 'U5'), pg_temp.v_of('dining_tables', pg_temp.d('U', 'U5')), pg_temp.a('U', 'Annex'))),
  'MG006/table_in_use/queue_seated:22e00000-0000-0000-0000-000000000005', 'also for an area move');
-- U11: the booking started 5 minutes ago and the guest has not arrived: the table is still held
select is(pg_temp.try(format($$select public.manage_delete_table(%L, %L)$$, pg_temp.t('U'), pg_temp.d('U', 'U11'))),
  'MG006/table_in_use/booking:22c00000-0000-0000-0000-00000000000b', 'a booking that started but has not ended: MG006 (booking), so Arrived can never meet an archived table');
select is(pg_temp.try(format($$select public.manage_upsert_table(%L, %L, %L, %L, 'U11', 4, 'square', 2, 2, 16, 0)$$, pg_temp.t('U'), pg_temp.d('U', 'U11'), pg_temp.v_of('dining_tables', pg_temp.d('U', 'U11')), pg_temp.a('U', 'Hall'))),
  'MG006/table_in_use/seats:22c00000-0000-0000-0000-00000000000b', 'and the seats cannot drop under its party of 5');
-- not in use: archive or delete
select is(pg_temp.try(format($$select public.manage_delete_table(%L, %L)$$, pg_temp.t('U'), pg_temp.d('U', 'U9'))), 'ok', 'a party seated by the queue that has paid and left does not hold the table');
reset role;
select is((select archived_at is not null from public.dining_tables where id = '22d00000-0000-0000-0000-000000000009'), true, 'U9 (history: an order and a queue entry) is archived');
select pg_temp.as_user('ou');
select is((select public.manage_delete_table(pg_temp.t('U'), pg_temp.d('U', 'U6'))), 'archived', 'a table with a closed order is archived (returns archived)');
select is((select public.manage_delete_table(pg_temp.t('U'), pg_temp.d('U', 'U8'))), 'archived', 'a table with a past booking is archived');
select is((select public.manage_delete_table(pg_temp.t('U'), pg_temp.d('U', 'U7'))), 'deleted', 'a table nothing references is deleted (returns deleted)');
reset role;
select is((select count(*)::int from public.dining_tables where id = '22d00000-0000-0000-0000-000000000007'), 0, 'and the row is gone');
select is((select count(*)::int from public.dining_tables where tenant_id = pg_temp.t('U') and archived_at is not null), 3, 'the three archived rows stay for history (U6, U8, U9)');
select is((select count(*)::int from public.orders where table_id = '22d00000-0000-0000-0000-000000000006'), 1, 'with their order');
select pg_temp.as_user('ou');
select is(pg_temp.try(format($$select public.manage_delete_table(%L, '22d00000-0000-0000-0000-000000000006')$$, pg_temp.t('U'))), 'MG010/not_found/', 'an archived table is not found by the writers (no second archive)');
select is(pg_temp.try(format($$select public.manage_move_table(%L, '22d00000-0000-0000-0000-000000000006', now(), 0, 0, null)$$, pg_temp.t('U'))), 'MG010/not_found/', 'nor moved');
select is(pg_temp.try(format($$select public.manage_upsert_table(%L, '22d00000-0000-0000-0000-000000000006', now(), %L, 'Zombie', 2, 'square', 2, 2, 0, 9)$$, pg_temp.t('U'), pg_temp.a('U', 'Hall'))), 'MG010/not_found/', 'nor edited, so it cannot be restored');
-- the label is free again, and the archived table does not count in the fit
select is(pg_temp.try(format($$select public.manage_upsert_table(%L, null, null, %L, 'U6', 2, 'square', 2, 2, 0, 3)$$, pg_temp.t('U'), pg_temp.a('U', 'Hall'))), 'ok', 'a new table takes the archived U6''s label, on the same spot');
select is((select count(*)::int from public.dining_tables where tenant_id = pg_temp.t('U') and label = 'U6'), 2, 'one archived and one active U6');
select is((select count(*)::int from public.dining_tables where tenant_id = pg_temp.t('U') and label = 'U6' and archived_at is null), 1, 'only one is active');
select is(pg_temp.try(format($$select public.manage_upsert_table(%L, null, null, %L, 'U6', 2, 'square', 2, 2, 15, 3)$$, pg_temp.t('U'), pg_temp.a('U', 'Hall'))), '22023/invalid_input/label_taken', 'but not two active ones');
select is((select name from public.manage_upsert_area(pg_temp.t('U'), null, null, 'Old', 6, 6)), 'Old', 'an area for the next case');
select is((select count(*)::int from public.manage_upsert_table(pg_temp.t('U'), null, null, pg_temp.a('U', 'Old'), 'O1', 2, 'square', 2, 2, 0, 0)), 1, 'with a table');
reset role;
-- give O1 history, archive it, then the area can go and the table stays (without an area)
insert into public.orders (id, tenant_id, table_id, guest_count, opened_by, status, closed_at)
select '22b00000-0000-0000-0000-0000000000a1', d.tenant_id, d.id, 2, pg_temp.u('ou'), 'closed', now() - interval '2 days'
from public.dining_tables d where d.tenant_id = pg_temp.t('U') and d.label = 'O1';
select pg_temp.as_user('ou');
select is(pg_temp.try(format($$select public.manage_delete_area(%L, %L)$$, pg_temp.t('U'), pg_temp.a('U', 'Old'))), 'MG003/area_not_empty/tables', 'the area still has an active table');
select is((select public.manage_delete_table(pg_temp.t('U'), pg_temp.d('U', 'O1'))), 'archived', 'O1 has an order: archived');
select is(pg_temp.try(format($$select public.manage_delete_area(%L, %L)$$, pg_temp.t('U'), pg_temp.a('U', 'Old'))), 'ok', 'an area with only archived tables can be deleted');
reset role;
select is((select (area_id is null and archived_at is not null)::text from public.dining_tables where tenant_id = pg_temp.t('U') and label = 'O1'), 'true', 'its archived table stays, detached from the area');
select ok(pg_temp.try(format($$insert into public.dining_tables (tenant_id, area_id, label, seats) values (%L, null, 'NoArea', 2)$$, pg_temp.t('U'))) like '23514/%dining_tables_active_has_area%', 'the database refuses an active table without an area');

-- ================================================================== archived tables are excluded
-- POS (spec 003 amendment 6 AC 2)
select pg_temp.as_user('ou');
select is(pg_temp.try(format($$select public.pos_open_order(%L, '22d00000-0000-0000-0000-000000000006', 2)$$, pg_temp.t('U'))), 'POS10/not_found/archived', 'pos_open_order on an archived table: POS10 not_found, detail archived');
select is(pg_temp.try(format($$select public.pos_open_order(%L, %L, 2)$$, pg_temp.t('U'), pg_temp.d('U', 'U10'))), 'ok', 'an active table opens an order as before');
select is(pg_temp.try(format($$select public.pos_open_order(%L, gen_random_uuid(), 2)$$, pg_temp.t('U'))), 'POS10/not_found/', 'an unknown table is the same code without the detail');
reset role;
-- reservations (spec 004 amendment 1)
select cmp_ok((select count(*)::int from private.res_slots(pg_temp.t('R'), (now() + interval '3 days')::date, 2, now(), false) where reason is null), '>', 0, 'availability: a party of 2 is offered on the active 4-seat table');
select is((select count(*)::int from private.res_slots(pg_temp.t('R'), (now() + interval '3 days')::date, 8, now(), false) where reason is null), 0, 'availability: a party of 8 fits only the archived 10-seat table: never offered');
select cmp_ok((select count(*)::int from private.res_slots(pg_temp.t('R'), (now() + interval '3 days')::date, 8, now(), false) where reason = 'full'), '>', 0, 'their reason is full (the rest are after closing)');
select is(private.res_pick_table(pg_temp.t('R'), now() + interval '3 days', now() + interval '3 days 2 hours', 8), null, 'assignment: the archived table is never picked');
select is(private.res_pick_table(pg_temp.t('R'), now() + interval '3 days', now() + interval '3 days 2 hours', 2), '22d00000-0000-0000-0000-0000000000a1'::uuid, 'while the active one is');
select is(pg_temp.try(format($$select private.res_check_table(%L, '22d00000-0000-0000-0000-0000000000a2', now() + interval '3 days', now() + interval '3 days 2 hours', 2)$$, pg_temp.t('R'))),
  'RS005/table_unavailable/archived', 'staff choosing the archived table: table_unavailable (detail archived)');
select is(pg_temp.try(format($$select private.res_check_table(%L, '22d00000-0000-0000-0000-0000000000a1', now() + interval '3 days', now() + interval '3 days 2 hours', 2)$$, pg_temp.t('R'))), 'ok', 'the active table passes');
select pg_temp.as_user('orr');
select is((select string_agg(label, ',') from public.reservation_free_tables(pg_temp.t('R'), now() + interval '3 days', 2)), 'R1', 'the free-tables picker lists only the active table');
select is((select count(*)::int from public.reservation_free_tables(pg_temp.t('R'), now() + interval '3 days', 8)), 0, 'and none for a party of 8');
reset role;
select is((select biggest_table from public.reservation_public_config('mt-r')), 4, 'the public booking page''s biggest table ignores the archived one');
-- Arrived on an archived table is refused too (a booking cannot normally be left on one: MG006 above)
select pg_temp.ins_res('22c00000-0000-0000-0000-0000000000a1', '22d00000-0000-0000-0000-0000000000a2', now() - interval '5 minutes', now() + interval '115 minutes', 'booked', 2);
select pg_temp.as_user('orr');
select is(pg_temp.try(format($$select public.reservation_arrived(%L, '22c00000-0000-0000-0000-0000000000a1')$$, pg_temp.t('R'))), 'RS005/table_unavailable/archived', 'reservation_arrived on an archived table: table_unavailable (archived)');
reset role;
-- queue (spec 005 amendment 1)
select is((select jsonb_array_length(tables) from public.queue_eta_inputs('mt-q')), 1, 'queue_eta_inputs: one table (the archived one is not counted)');
select is((select (tables->0->>'capacity')::int from public.queue_eta_inputs('mt-q')), 4, 'its capacity is 4');
select pg_temp.as_user('oq');
select is((select string_agg(label, ',') from public.queue_free_tables(pg_temp.t('Q'), 2)), 'Q1', 'queue_free_tables lists only the active table');
select is((select count(*)::int from public.queue_free_tables(pg_temp.t('Q'), 8)), 0, 'and none for a party of 8');
select is(pg_temp.try(format($$select public.queue_call(%L, '22e00000-0000-0000-0000-0000000000b1', '22d00000-0000-0000-0000-0000000000b2')$$, pg_temp.t('Q'))), 'QU006/table_unavailable/archived', 'Call with an archived table: table_unavailable');
select is(pg_temp.try(format($$select public.queue_seat(%L, '22e00000-0000-0000-0000-0000000000b1', '22d00000-0000-0000-0000-0000000000b2')$$, pg_temp.t('Q'))), 'QU006/table_unavailable/archived', 'Seat on an archived table: table_unavailable');
select is(pg_temp.try(format($$select public.queue_call(%L, '22e00000-0000-0000-0000-0000000000b1', '22d00000-0000-0000-0000-0000000000b1')$$, pg_temp.t('Q'))), 'ok', 'Call with the active table works');
select is(pg_temp.try(format($$select public.queue_seat(%L, '22e00000-0000-0000-0000-0000000000b1', '22d00000-0000-0000-0000-0000000000b1')$$, pg_temp.t('Q'))), 'ok', 'and Seat');
reset role;
select is((select status from public.queue_entries where id = '22e00000-0000-0000-0000-0000000000b1'), 'seated', 'the entry is seated');

-- ================================================================== Realtime (:tables, AC 18)
select is((select count(*)::int from realtime.messages where event = 'tables' and topic !~ '^tenant:[0-9a-f-]{36}:tables$'), 0, 'every tables event uses a tenant:<id>:tables topic');
select is((select count(*)::int from realtime.messages where event = 'tables' and private is not true), 0, 'every one is private');
select is((select count(*)::int from realtime.messages where event = 'tables'
           and (select array_agg(k order by k) from jsonb_object_keys(payload) k) is distinct from array['action', 'id', 'kind']::text[]), 0, 'the payload is exactly { id, kind, action }: ids only');
select is((select count(*)::int from realtime.messages where event = 'tables' and payload->>'kind' not in ('area', 'table', 'map_element')), 0, 'kind is area, table or map_element');
select is((select string_agg(distinct payload->>'action', ',' order by payload->>'action') from realtime.messages where event = 'tables'), 'archived,created,deleted,moved,updated', 'the actions seen: created, updated, moved, deleted, archived');
select is((select count(*)::int from realtime.messages where event = 'tables' and topic = 'tenant:' || pg_temp.t('A') || ':tables' and payload = jsonb_build_object('id', pg_temp.id('t1'), 'kind', 'table', 'action', 'created')), 1, 'creating T1 sent its id once');
select is((select count(*)::int from realtime.messages where event = 'tables' and topic = 'tenant:' || pg_temp.t('A') || ':tables' and payload = jsonb_build_object('id', pg_temp.id('t1'), 'kind', 'table', 'action', 'moved')), 3, 'and each of its drags (to (2,6), to (2,8), to Patio) sent one');
select is((select count(*)::int from realtime.messages where event = 'tables' and topic = 'tenant:' || pg_temp.t('B') || ':tables'), 0, 'refused writes by B''s owner sent nothing on B''s topic');
select is((select count(*)::int from realtime.messages where event = 'tables' and topic = 'tenant:' || pg_temp.t('U') || ':tables' and payload->>'action' = 'archived'), 4, 'four archives on U''s topic (U9, U6, U8, O1)');
create function pg_temp.n_tables_msgs() returns int language sql security definer as $$ select count(*)::int from realtime.messages where event = 'tables' $$;
select set_config('t.msgs', pg_temp.n_tables_msgs()::text, false);
select pg_temp.as_user('ma');
select is(pg_temp.try(format($$select public.manage_upsert_table(%L, null, null, %L, 'X', 0, 'square', 2, 2, 12, 2)$$, pg_temp.t('A'), pg_temp.id('a_salon'))), '22023/invalid_input/seats', 'a refused write');
reset role;
select is(pg_temp.n_tables_msgs()::text, current_setting('t.msgs'), 'sends nothing');
-- authorization of the topic
select pg_temp.as_user('ob');
select set_config('realtime.topic', 'tenant:' || pg_temp.t('B') || ':tables', true);
select is((select count(*)::int from realtime.messages), 0, 'B has no messages yet');
select is((select public.manage_upsert_area(pg_temp.t('B'), null, null, 'B hall', 10, 10)) is not null, true, 'B''s owner makes an area');
select cmp_ok((select count(*)::int from realtime.messages where extension = 'broadcast'), '>', 0, 'B''s owner reads B''s topic');
select set_config('realtime.topic', 'tenant:' || pg_temp.t('A') || ':tables', true);
select is((select count(*)::int from realtime.messages), 0, 'B''s owner cannot read A''s topic');
reset role;
select pg_temp.as_user('wa');
select set_config('realtime.topic', 'tenant:' || pg_temp.t('A') || ':tables', true);
select cmp_ok((select count(*)::int from realtime.messages where extension = 'broadcast'), '>', 0, 'a waiter of A reads A''s topic');
select set_config('realtime.topic', 'tenant:' || pg_temp.t('B') || ':tables', true);
select is((select count(*)::int from realtime.messages), 0, 'and not B''s');
select set_config('realtime.topic', 'tenant:' || pg_temp.t('A') || ':tables:extra', true);
select is((select count(*)::int from realtime.messages), 0, 'a topic with a suffix reads nothing');
select set_config('realtime.topic', 'tenant:not-a-uuid:tables', true);
select is((select count(*)::int from realtime.messages), 0, 'a malformed topic reads nothing and does not error on the uuid cast');
select set_config('realtime.topic', 'tenant:' || pg_temp.t('A') || ':tables', true);
select throws_ok(format($$insert into realtime.messages (topic, extension, payload, event, private) values (%L, 'broadcast', '{}', 'tables', true)$$, 'tenant:' || pg_temp.t('A') || ':tables'),
  '42501', null, 'a member cannot publish on it');
reset role;
select pg_temp.as_user('ka');
select set_config('realtime.topic', 'tenant:' || pg_temp.t('A') || ':tables', true);
select cmp_ok((select count(*)::int from realtime.messages where extension = 'broadcast'), '>', 0, 'every active member reads it, the kitchen too (ids only)');
reset role;
select pg_temp.as_anon();
select set_config('realtime.topic', 'tenant:' || pg_temp.t('A') || ':tables', true);
select is((select count(*)::int from realtime.messages), 0, 'anon reads nothing');
reset role;
update public.tenant_members set active = false where tenant_id = pg_temp.t('A') and user_id = pg_temp.u('ha');
select pg_temp.as_user('ha');
select set_config('realtime.topic', 'tenant:' || pg_temp.t('A') || ':tables', true);
select is((select count(*)::int from realtime.messages), 0, 'a turned-off member reads nothing');
reset role;
update public.tenant_members set active = true where tenant_id = pg_temp.t('A') and user_id = pg_temp.u('ha');

-- ================================================================== abuse caps
-- Tenant X: 99 active tables (and an archived one, which does not count): a 100th is fine, the 101st is refused.
-- Elements: 100 per area.
insert into public.tenants (id, slug, name, plan_code, timezone) values ('22000000-0000-0000-0000-0000000000f1', 'mt-x', 'Mt X', 'full', 'UTC');
insert into public.tenant_members (tenant_id, user_id, role, display_name) values ('22000000-0000-0000-0000-0000000000f1', pg_temp.u('ou'), 'owner', 'Uma X');
insert into public.areas (id, tenant_id, name, grid_width, grid_height) values
  ('22a00000-0000-0000-0000-0000000000f1', '22000000-0000-0000-0000-0000000000f1', 'Big', 200, 200),
  ('22a00000-0000-0000-0000-0000000000f2', '22000000-0000-0000-0000-0000000000f1', 'Big 2', 200, 200);
insert into public.dining_tables (tenant_id, area_id, label, seats, pos_x, pos_y)
select '22000000-0000-0000-0000-0000000000f1', '22a00000-0000-0000-0000-0000000000f1', 'X' || g, 2, (g % 50) * 3, (g / 50) * 3 from generate_series(1, 99) g;
insert into public.dining_tables (tenant_id, area_id, label, seats, pos_x, pos_y, archived_at)
values ('22000000-0000-0000-0000-0000000000f1', '22a00000-0000-0000-0000-0000000000f1', 'Xold', 2, 0, 190, now());
insert into public.map_elements (tenant_id, area_id, kind, pos_x, pos_y, width, height)
select '22000000-0000-0000-0000-0000000000f1', '22a00000-0000-0000-0000-0000000000f1', 'wall', (g % 50) * 3, 100 + (g / 50) * 3, 1, 1 from generate_series(1, 100) g;
insert into public.map_elements (tenant_id, area_id, kind, pos_x, pos_y, width, height)
select '22000000-0000-0000-0000-0000000000f1', '22a00000-0000-0000-0000-0000000000f2', 'wall', g * 3, 0, 1, 1 from generate_series(1, 99) g;
select pg_temp.as_user('ou');
-- areas: X has 2; add 18 (the 20th is fine), the 21st is too_many_areas whatever the plan (Full is unlimited)
select is((select count(*)::int from (select public.manage_upsert_area('22000000-0000-0000-0000-0000000000f1', null, null, 'A' || g, 4, 4) from generate_series(1, 18) g) x), 18, 'the 20th area is allowed on Full');
select is(pg_temp.try($$select public.manage_upsert_area('22000000-0000-0000-0000-0000000000f1', null, null, 'A21', 4, 4)$$), '22023/invalid_input/too_many_areas', 'the 21st is refused: too_many_areas, even though Full is unlimited');
select is(pg_temp.try($$select public.manage_upsert_area('22000000-0000-0000-0000-0000000000f1', '22a00000-0000-0000-0000-0000000000f1', (select updated_at from public.areas where name = 'Big' and tenant_id = '22000000-0000-0000-0000-0000000000f1'), 'Big renamed', 200, 200)$$), 'ok', 'editing an existing area is unaffected');
select is(pg_temp.try($$select public.manage_upsert_table('22000000-0000-0000-0000-0000000000f1', null, null, '22a00000-0000-0000-0000-0000000000f1', 'X100', 2, 'square', 2, 2, 150, 150)$$), 'ok', 'the 100th active table is allowed (the archived one does not count)');
select is(pg_temp.try($$select public.manage_upsert_table('22000000-0000-0000-0000-0000000000f1', null, null, '22a00000-0000-0000-0000-0000000000f1', 'X101', 2, 'square', 2, 2, 160, 160)$$), '22023/invalid_input/too_many_tables', 'the 101st is refused: too_many_tables');
select is(pg_temp.try($$select public.manage_upsert_map_element('22000000-0000-0000-0000-0000000000f1', null, null, '22a00000-0000-0000-0000-0000000000f1', 'bar', null, 1, 1, 190, 190)$$), '22023/invalid_input/too_many_map_elements', 'a 101st element in an area: too_many_map_elements');
select is(pg_temp.try($$select public.manage_upsert_map_element('22000000-0000-0000-0000-0000000000f1', null, null, '22a00000-0000-0000-0000-0000000000f2', 'bar', null, 1, 1, 190, 190)$$), 'ok', 'another area has its own count (the 100th there)');
select is(pg_temp.try(format($$select public.manage_move_map_element('22000000-0000-0000-0000-0000000000f1', %L, %L, 190, 191, '22a00000-0000-0000-0000-0000000000f1')$$,
  (select id from public.map_elements where area_id = '22a00000-0000-0000-0000-0000000000f2' order by id limit 1), (select updated_at from public.map_elements where area_id = '22a00000-0000-0000-0000-0000000000f2' order by id limit 1))),
  '22023/invalid_input/too_many_map_elements', 'moving an element into a full area is refused too');
reset role;

-- ================================================================== lock order
select is((select position('order_counters' in d) < position('from public.dining_tables' in d)
           from (select pg_get_functiondef('public.pos_open_order(uuid,uuid,int,uuid)'::regprocedure) d) x), true,
  'pos_open_order reads the table after it took the order-counter lock (so an archive made under that lock is seen)');
select is((select position('private.qu_lock' in d) < position('private.res_lock' in d)
                  and position('private.res_lock' in d) < position('private.order_counters' in d)
                  and position('private.order_counters' in d) < position('''tables:''' in d)
           from (select pg_get_functiondef('private.tables_begin(uuid,boolean)'::regprocedure) d) x), true,
  'lock order: the heavy gate takes queue, reservations, the order counter, then the tables lock (as queue_seat does, then ours)');
select is((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'manage\_%'
           and p.proname in ('manage_upsert_table', 'manage_move_table', 'manage_delete_table')
           and pg_get_functiondef(p.oid) ~ 'tables_begin\(p_tenant_id(, true|, v_heavy)\)'), 3, 'the three table writers use the heavy gate');

-- ================================================================== the demo
select is((select archived_at is not null from public.dining_tables where tenant_id = '10000000-0000-0000-0000-000000000001' and label = 'S7'), true, 'the seeded demo has an archived table S7');
select is((select count(*)::int from public.dining_tables where tenant_id = '10000000-0000-0000-0000-000000000001' and archived_at is null and label = 'S7'), 0, 'which is on no map');
-- a demo manager edits the floor through the definers (tables stay editable, Q-Y)
select pg_temp.as_uid('11111111-0000-0000-0000-000000000001');
select is(pg_temp.try($$select public.manage_move_table('10000000-0000-0000-0000-000000000001', 'd0000000-0000-0000-0001-000000000001',
  (select updated_at from public.dining_tables where id = 'd0000000-0000-0000-0001-000000000001'), 2, 4, null)$$), 'ok', 'a demo manager drags a table');
select is(pg_temp.try($$select public.manage_upsert_table('10000000-0000-0000-0000-000000000001', null, null, 'a0000000-0000-0000-0001-000000000001', 'S7', 2, 'square', 2, 2, 11, 6)$$), 'ok', 'and creates one with the archived table''s label');
select is(pg_temp.try($$select public.manage_upsert_area('10000000-0000-0000-0000-000000000001', null, null, 'Rooftop', 10, 10)$$), 'ok', 'and an area');
reset role;
-- and a plain change by postgres of each kind
update public.map_elements set width = 3 where id = 'e0000000-0000-0000-0001-000000000006';
delete from public.dining_tables where tenant_id = '10000000-0000-0000-0000-000000000001' and label = 'S7' and archived_at is null;
update public.dining_tables set archived_at = null where id = 'd0000000-0000-0000-0001-000000000030';
update public.areas set name = 'Renamed', grid_width = 30 where id = 'a0000000-0000-0000-0001-000000000002';
select isnt(pg_temp.demo_floor(), current_setting('t.floor0'), 'the demo floor differs from the seed now');
select lives_ok($$select private.reset_demo_tenant('10000000-0000-0000-0000-000000000001')$$, 'the nightly reset runs');
select is(pg_temp.demo_floor(), current_setting('t.floor0'), 'areas, tables (the archived one included) and map elements are back exactly, same ids');
select is((select archived_at from public.dining_tables where id = 'd0000000-0000-0000-0001-000000000030'), timestamptz '2026-11-25 09:00+00', 'S7 is archived again, at the fixed time');
select is((select count(*)::int from public.areas where tenant_id = '10000000-0000-0000-0000-000000000001' and name = 'Rooftop'), 0, 'the demo visitor''s area is gone');

select * from finish();
rollback;
