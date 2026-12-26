-- Spec 005 (queue), task Q1: the schema, the public and staff functions, tenant isolation, the secrets table,
-- limits, lazy expiry (reads never write), Seat and its lock order, Web Push validation, Realtime and the demo.
begin;
select no_plan();

-- ================================================================== fixtures (as postgres)
-- A: the main tenant (Full, 4 tables in 2 areas). B: another tenant. M: Menu plan (no queue). N: Full, no opening
-- hours. D: a demo tenant without hours. O: UTC, hours 18:00-02:00. R: limits. P: free_at cases. X: demo reset.
insert into auth.users (id, instance_id, aud, role, email) values
  ('00000000-0000-0000-0016-0000000000a1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'owner-a@q.local'),
  ('00000000-0000-0000-0016-0000000000a2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'manager-a@q.local'),
  ('00000000-0000-0000-0016-0000000000a3', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'host-a@q.local'),
  ('00000000-0000-0000-0016-0000000000a4', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'waiter-a@q.local'),
  ('00000000-0000-0000-0016-0000000000b1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'owner-b@q.local'),
  ('00000000-0000-0000-0016-0000000000c1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'owner-m@q.local'),
  ('00000000-0000-0000-0016-0000000000d1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'owner-o@q.local'),
  ('00000000-0000-0000-0016-0000000000e1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'owner-p@q.local');
insert into public.tenants (id, slug, name, plan_code, timezone, is_demo) values
  ('a0000000-0000-0000-0016-000000000001', 'q-a', 'Queue A', 'full', 'Europe/Bucharest', false),
  ('b0000000-0000-0000-0016-000000000002', 'q-b', 'Queue B', 'full', 'Europe/Bucharest', false),
  ('e0000000-0000-0000-0016-000000000003', 'q-m', 'Queue M', 'menu', 'Europe/Bucharest', false),
  ('1a000000-0000-0000-0016-000000000004', 'q-n', 'Queue N', 'full', 'Europe/Bucharest', false),
  ('dddddddd-0000-0000-0016-000000000005', 'q-d', 'Queue D', 'full', 'Europe/Bucharest', true),
  ('0e000000-0000-0000-0016-000000000006', 'q-o', 'Queue O', 'full', 'UTC', false),
  ('f0000000-0000-0000-0016-000000000007', 'q-r', 'Queue R', 'full', 'Europe/Bucharest', false),
  ('c0000000-0000-0000-0016-000000000008', 'q-p', 'Queue P', 'full', 'Europe/Bucharest', false),
  ('dddddddd-0000-0000-0016-000000000009', 'q-x', 'Queue X', 'full', 'Europe/Bucharest', true);
insert into public.tenant_members (tenant_id, user_id, role) values
  ('a0000000-0000-0000-0016-000000000001', '00000000-0000-0000-0016-0000000000a1', 'owner'),
  ('a0000000-0000-0000-0016-000000000001', '00000000-0000-0000-0016-0000000000a2', 'manager'),
  ('a0000000-0000-0000-0016-000000000001', '00000000-0000-0000-0016-0000000000a3', 'host'),
  ('a0000000-0000-0000-0016-000000000001', '00000000-0000-0000-0016-0000000000a4', 'waiter'),
  ('b0000000-0000-0000-0016-000000000002', '00000000-0000-0000-0016-0000000000b1', 'owner'),
  ('e0000000-0000-0000-0016-000000000003', '00000000-0000-0000-0016-0000000000c1', 'owner'),
  ('0e000000-0000-0000-0016-000000000006', '00000000-0000-0000-0016-0000000000d1', 'owner'),
  ('c0000000-0000-0000-0016-000000000008', '00000000-0000-0000-0016-0000000000e1', 'owner');
insert into public.areas (id, tenant_id, name, sort_order) values
  ('a0000000-0000-0000-0016-0000000000a1', 'a0000000-0000-0000-0016-000000000001', 'Hall A', 1),
  ('a0000000-0000-0000-0016-0000000000a2', 'a0000000-0000-0000-0016-000000000001', 'Hall B', 2),
  ('b0000000-0000-0000-0016-0000000000a1', 'b0000000-0000-0000-0016-000000000002', 'Hall of B', 1),
  ('c0000000-0000-0000-0016-0000000000a1', 'c0000000-0000-0000-0016-000000000008', 'Hall P', 1);
insert into public.dining_tables (id, tenant_id, area_id, label, seats) values
  ('a0000000-0000-0000-0016-0000000000d1', 'a0000000-0000-0000-0016-000000000001', 'a0000000-0000-0000-0016-0000000000a1', 'A1', 2),
  ('a0000000-0000-0000-0016-0000000000d2', 'a0000000-0000-0000-0016-000000000001', 'a0000000-0000-0000-0016-0000000000a1', 'A2', 4),
  ('a0000000-0000-0000-0016-0000000000d3', 'a0000000-0000-0000-0016-000000000001', 'a0000000-0000-0000-0016-0000000000a1', 'A3', 8),
  ('a0000000-0000-0000-0016-0000000000d4', 'a0000000-0000-0000-0016-000000000001', 'a0000000-0000-0000-0016-0000000000a2', 'A4', 4),
  ('b0000000-0000-0000-0016-0000000000d1', 'b0000000-0000-0000-0016-000000000002', 'b0000000-0000-0000-0016-0000000000a1', 'B1', 4),
  -- P: four tables (ids in a known order) for the free_at cases
  ('c0000000-0000-0000-0016-0000000000d1', 'c0000000-0000-0000-0016-000000000008', 'c0000000-0000-0000-0016-0000000000a1', 'P1', 2),
  ('c0000000-0000-0000-0016-0000000000d2', 'c0000000-0000-0000-0016-000000000008', 'c0000000-0000-0000-0016-0000000000a1', 'P2', 2),
  ('c0000000-0000-0000-0016-0000000000d3', 'c0000000-0000-0000-0016-000000000008', 'c0000000-0000-0000-0016-0000000000a1', 'P3', 4),
  ('c0000000-0000-0000-0016-0000000000d4', 'c0000000-0000-0000-0016-000000000008', 'c0000000-0000-0000-0016-0000000000a1', 'P4', 4),
  ('c0000000-0000-0000-0016-0000000000d5', 'c0000000-0000-0000-0016-000000000008', 'c0000000-0000-0000-0016-0000000000a1', 'P5', 6);
-- A, B, M, R, P are open round the clock (two rows per weekday: 06:00-05:59 the next day, and 05:00-06:30), so the
-- result never depends on the time the test runs. O: 18:00-02:00 only. N and D: no row.
insert into public.opening_hours (tenant_id, weekday, opens_at, closes_at)
select t.id, w, h.o, h.c
from (values ('a0000000-0000-0000-0016-000000000001'::uuid), ('b0000000-0000-0000-0016-000000000002'), ('e0000000-0000-0000-0016-000000000003'),
             ('f0000000-0000-0000-0016-000000000007'), ('c0000000-0000-0000-0016-000000000008')) t(id),
     generate_series(0, 6) w,
     (values ('06:00'::time, '05:59'::time), ('05:00'::time, '06:30'::time)) h(o, c);
insert into public.opening_hours (tenant_id, weekday, opens_at, closes_at)
select '0e000000-0000-0000-0016-000000000006', w, '18:00', '02:00' from generate_series(0, 6) w;

-- helpers --------------------------------------------------------------------------------------------
create function pg_temp.act_auth(p_uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true),
         set_config('role', 'authenticated', true);
$$;
create function pg_temp.act_anon() returns void language sql as $$
  select set_config('request.jwt.claims', '', true), set_config('role', 'anon', true);
$$;
create function pg_temp.act_service() returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true),
         set_config('role', 'service_role', true);
$$;
create function pg_temp.act_pg() returns void language sql as $$
  select set_config('role', 'postgres', true), set_config('request.jwt.claims', '', true);
$$;
create temp table ctx (k text primary key, v text);
grant all on ctx to public;
create function pg_temp.err(p_sql text) returns text language plpgsql as $$
declare s text; m text; d text;
begin
  execute p_sql;
  return 'ok';
exception when others then
  get stacked diagnostics s = returned_sqlstate, m = message_text, d = pg_exception_detail;
  return s || '|' || m || '|' || d;
end $$;
create function pg_temp.n(p_sql text) returns int language plpgsql as $$
declare v int;
begin execute p_sql into v; return v; end $$;
-- the entry behind a token kept in ctx, and the token itself
create function pg_temp.eid(p_key text) returns uuid language sql security definer as $$
  select s.entry_id from public.queue_entry_secrets s where s.access_token_hash = extensions.digest((select v from ctx where k = p_key), 'sha256');
$$;
create function pg_temp.tok(p_key text) returns text language sql as $$ select v from ctx where k = p_key; $$;
-- a valid p256dh (65 bytes starting 0x04) and auth (16 bytes), base64url
create function pg_temp.b64u(p_bytes bytea) returns text language sql as $$
  select rtrim(translate(replace(encode(p_bytes, 'base64'), E'\n', ''), '+/', '-_'), '=');
$$;
create function pg_temp.k256(p_first int default 4) returns text language sql as $$
  select pg_temp.b64u(set_byte('\x00'::bytea, 0, p_first) || decode(repeat('ab', 64), 'hex'));
$$;
create function pg_temp.kauth() returns text language sql as $$ select pg_temp.b64u(decode(repeat('cd', 16), 'hex')); $$;
-- insert an entry directly (as postgres) with a known token; the entry id
create function pg_temp.ins(p_tenant uuid, p_name text, p_party int, p_status text, p_pos bigint, p_joined timestamptz, p_expires timestamptz,
                            p_source text default 'online', p_phone text default null, p_token text default null) returns uuid language plpgsql as $$
declare v uuid;
begin
  insert into public.queue_entries (tenant_id, name, party, phone, source, status, position, joined_at, called_at, closed_at, expires_at)
  values (p_tenant, p_name, p_party, p_phone, p_source, p_status, p_pos, p_joined,
          case when p_status in ('called', 'no_show') then p_joined end,
          case when p_status in ('seated', 'no_show', 'left', 'removed', 'expired') then p_joined + interval '1 minute' end, p_expires)
  returning id into v;
  insert into public.queue_entry_secrets (entry_id, tenant_id, access_token_hash)
  values (v, p_tenant, extensions.digest(coalesce(p_token, gen_random_uuid()::text), 'sha256'));
  return v;
end $$;

-- ================================================================== grants and structure
select is((select count(*)::int from unnest(array['public.queue_settings', 'public.queue_entries', 'public.queue_entry_secrets', 'public.queue_events']) t
           where has_table_privilege('anon', t, 'select') or has_table_privilege('anon', t, 'insert')
              or has_table_privilege('anon', t, 'update') or has_table_privilege('anon', t, 'delete')), 0, 'anon has no privilege on the four queue tables');
select is((select count(*)::int from unnest(array['public.queue_settings', 'public.queue_entries', 'public.queue_entry_secrets', 'public.queue_events']) t
           where has_table_privilege('authenticated', t, 'insert') or has_table_privilege('authenticated', t, 'update')
              or has_table_privilege('authenticated', t, 'delete') or has_table_privilege('authenticated', t, 'truncate')), 0, 'clients have no write privilege on the four tables');
select is((select count(*)::int from unnest(array['public.queue_settings', 'public.queue_entries', 'public.queue_events']) t
           where has_table_privilege('authenticated', t, 'select')), 3, 'authenticated reads the three tables without secrets');
select is(has_table_privilege('authenticated', 'public.queue_entry_secrets', 'select')
          or has_column_privilege('authenticated', 'public.queue_entry_secrets', 'access_token_hash', 'select')
          or has_column_privilege('authenticated', 'public.queue_entry_secrets', 'push_subscription', 'select'), false, 'authenticated cannot read the secrets table, not even a column');
select is((select count(*)::int from pg_tables where schemaname = 'public' and tablename in ('queue_settings', 'queue_entries', 'queue_entry_secrets', 'queue_events') and rowsecurity), 4, 'RLS is on for all four tables');
select is((select count(*)::int from pg_policies where schemaname = 'public' and tablename = 'queue_entry_secrets'), 0, 'queue_entry_secrets has no policy at all');
select is((select count(*)::int from pg_policies where schemaname = 'public' and tablename in ('queue_settings', 'queue_entries', 'queue_events', 'notifications') and cmd <> 'SELECT'), 0, 'there is no write policy');
-- the read policies use has_role (not is_member): a role outside the four sees nothing (spec 006's kitchen role)
select is((select count(*)::int from pg_policies where schemaname = 'public' and tablename in ('queue_settings', 'queue_entries', 'queue_events')
           and cmd = 'SELECT' and qual like '%has_role%' and qual not like '%is_member%' and qual like '%owner%manager%host%waiter%' and qual like '%tenant_has_feature%'), 3, 'the three read policies use has_role(owner, manager, host, waiter) and the feature');
select is((select count(*)::int from pg_policies where schemaname = 'public' and tablename = 'notifications' and cmd = 'SELECT'
           and qual like '%has_role%' and qual not like '%is_member%' and qual like '%owner%manager%host%waiter%'
           and qual like '%''reservations''%' and qual like '%''queue''%'), 1, 'the notifications read policy checks the role and the feature of the row''s subject');
-- service_role (deliver): the subscription only
select is(has_column_privilege('service_role', 'public.queue_entry_secrets', 'push_subscription', 'select'), true, 'service_role reads the push subscription');
select is(has_column_privilege('service_role', 'public.queue_entry_secrets', 'access_token_hash', 'select'), false, 'but not the token hash');
select is((select count(*)::int from unnest(array['insert', 'update', 'delete', 'truncate']) p where has_table_privilege('service_role', 'public.queue_entry_secrets', p)), 0, 'service_role cannot insert, update, delete or truncate the secrets');
select is((select count(*)::int from unnest(array['public.queue_settings', 'public.queue_entries', 'public.queue_events']) t
           where has_table_privilege('service_role', t, 'select') or has_table_privilege('service_role', t, 'insert') or has_table_privilege('service_role', t, 'update')
              or has_table_privilege('service_role', t, 'delete')), 0, 'service_role has nothing on the other three tables');
-- function surface
select is((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'queue\_%' and has_function_privilege('anon', p.oid, 'execute')), 5, 'anon executes exactly the five public reads (join, leave and subscribe are server-only, #255)');
select is((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'queue\_%' and has_function_privilege('authenticated', p.oid, 'execute')), 15, 'authenticated executes the five public reads and ten staff functions');
select is((select array_agg(p.proname order by p.proname)::text from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'queue\_%' and has_function_privilege('service_role', p.oid, 'execute')), '{queue_clear_push_subscription,queue_join,queue_leave,queue_subscribe_push}', 'service_role executes queue_clear_push_subscription and the three guest writes');
select is((select count(*)::int from pg_proc p where p.pronamespace = 'private'::regnamespace and p.proname like 'qu\_%'
           and (has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('anon', p.oid, 'execute'))), 0, 'no private helper is executable by clients');
select is((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'queue\_%'
           and (not p.prosecdef or p.proconfig is null or not ('search_path=""' = any (p.proconfig)))), 0, 'every queue function is security definer with an empty search_path');
select is((select array_agg(p.proname order by p.proname)::text from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'queue\_%' and p.provolatile = 's'),
          '{queue_areas,queue_eta_inputs,queue_free_tables,queue_get_settings,queue_live,queue_screen,queue_staff_list,queue_status}', 'every reader is stable (cannot write); every writer is volatile');
-- public field sets: no phone, no id, no secret
select is((select count(*)::int from unnest(array['queue_status(text)', 'queue_areas(text)', 'queue_eta_inputs(text)', 'queue_live(text,text)', 'queue_screen(text)']) f
           where replace(pg_get_function_result(('public.' || f)::regprocedure), 'restaurant_phone', '') ~* '(phone|token|subscription|endpoint|hash|table_id|entry_id)'), 0, 'the public functions return no guest phone, token hash, subscription or internal id (queue_live adds restaurant_phone: the restaurant''s own public number, spec 009 amendment 3)');
select is((select (g.created_at is not null and g.updated_at is not null) from private.qu_settings('b0000000-0000-0000-0016-000000000002') g), true, 'qu_settings: the default row has its timestamps (the shared schema parses it)');
select is(pg_get_function_result('public.queue_screen(text)'::regprocedure), 'TABLE(kind text, first_name text, party integer, table_label text, queue_position integer)', 'queue_screen: the field set');
select is(pg_get_function_result('public.queue_live(text,text)'::regprocedure), 'TABLE(status text, queue_position integer, groups_ahead integer, party integer, name text, joined_at timestamp with time zone, table_label text, restaurant_name text, restaurant_phone text)', 'queue_live: the field set');
select is(pg_get_function_result('public.queue_status(text)'::regprocedure), 'TABLE(groups integer, accepting boolean, max_party integer, open_now boolean)', 'queue_status: the field set');
select is(pg_get_function_result('public.queue_join(text,text,integer,text,uuid)'::regprocedure), 'TABLE(token text, status text, joined_at timestamp with time zone)', 'queue_join: the token is returned once, with the status and the time');
select is(private.qu_push_endpoint_ok('https://wns2-par02p.notify.windows.com/w/?token=BQYAAAB%2bx%2fy%3d'), true, 'push: a %-encoded query token (real Windows endpoints) is accepted');
select is(private.qu_push_endpoint_ok('https://fcm.googleapis.com%2f@evil.test/x'), false, 'push: % in the authority is refused');
select is(private.qu_first_word('Ana' || chr(160) || 'Popescu'), 'Ana', 'first word: split on a no-break space too');
select is(private.qu_first_word('  Maximilianopolous Jr'), 'Maximilianop', 'first word: trimmed and cut to 12 characters');
-- settings defaults equal the column defaults
insert into public.queue_settings (tenant_id) values ('b0000000-0000-0000-0016-000000000002');
select is((select (s.accepting, s.max_waiting, s.max_party, s.avg_turn_minutes, s.call_timeout_minutes)::text from public.queue_settings s where s.tenant_id = 'b0000000-0000-0000-0016-000000000002'),
          (select (s.accepting, s.max_waiting, s.max_party, s.avg_turn_minutes, s.call_timeout_minutes)::text from private.qu_settings('a0000000-0000-0000-0016-000000000001') s), 'private.qu_settings defaults equal the column defaults');
delete from public.queue_settings where tenant_id = 'b0000000-0000-0000-0016-000000000002';
-- notifications: exactly one subject, and a queue row is a push row without an address
select is((select count(*)::int from pg_constraint where conrelid = 'public.notifications'::regclass and conname in ('notifications_one_subject', 'notifications_queue_shape')), 2, 'notifications has the one-subject and queue-shape checks');

-- ================================================================== error codes (SQLSTATE of private.qu_raise)
select is(split_part(pg_temp.err($$select private.qu_raise('not_found')$$), '|', 1), 'QU001', 'code: not_found is QU001');
select is((select string_agg(split_part(pg_temp.err(format('select private.qu_raise(%L)', c)), '|', 1), ',' order by c)
           from unnest(array['queue_closed', 'queue_full', 'limit_reached', 'invalid_transition', 'table_unavailable', 'table_occupied', 'too_early', 'invalid_subscription', 'forbidden', 'invalid_input', 'unknown_code']) c),
          '42501,22023,QU009,QU005,QU004,QU002,QU003,QU007,QU006,QU008,QU099'::text, 'codes: QU002..QU009, 22023, 42501 and the QU099 fallback');

-- ================================================================== guests (anon): status, join, live, screen
select pg_temp.act_anon();
select is((select (s.groups, s.accepting, s.max_party, s.open_now)::text from public.queue_status('q-a') s), '(0,t,8,t)', 'status: an empty queue, accepting, max_party 8, open');
select is((select string_agg(a.name, ',' order by a.name) from public.queue_areas('q-a') a), 'Hall A,Hall B', 'areas: the names of the preference select');
select pg_temp.act_service();
with c as (select * from public.queue_join('q-a', 'Ana', 2, '0721 000 001', null)) insert into ctx select 'g1', token from c;
with c as (select * from public.queue_join('q-a', 'Maximilianopolous Jr', 3, null, 'a0000000-0000-0000-0016-0000000000a2')) insert into ctx select 'g2', token from c;
with c as (select * from public.queue_join('q-a', 'Ion', 2, '+40 721 000 003', null)) insert into ctx select 'g3', token from c;
select pg_temp.act_anon();
select pg_temp.act_pg();
select is((select count(*)::int from ctx where k in ('g1', 'g2', 'g3') and v ~ '^[0-9a-f]{32}$'), 3, 'join: three 128-bit hex tokens, returned once');
select is((select count(*)::int from public.queue_entry_secrets s join ctx on s.access_token_hash = extensions.digest(ctx.v, 'sha256') where ctx.k in ('g1', 'g2', 'g3')), 3, 'join: the hash of each token is stored');
select is((select count(*)::int from public.queue_entries e where e.tenant_id = 'a0000000-0000-0000-0016-000000000001' and to_jsonb(e)::text ~ (select string_agg(v, '|') from ctx where k in ('g1', 'g2', 'g3'))), 0, 'join: no token is stored in the entry');
select is((select phone from public.queue_entries where id = pg_temp.eid('g3')), '+40721000003', 'join: the phone is normalised to E.164');
select is((select (source, position)::text from public.queue_entries where id = pg_temp.eid('g2')), '(online,2)', 'join: source online, position is the next ordering key');
select is((select expires_at from public.queue_entries where id = pg_temp.eid('g1')) > now() + interval '1 hour', true, 'join: the entry lives to the end of its opening-hours row');
select pg_temp.act_anon();
select is((select (l.status, l.queue_position, l.groups_ahead, l.party, l.name, l.table_label, l.restaurant_name)::text from public.queue_live('q-a', pg_temp.tok('g1')) l), '(waiting,1,0,2,Ana,,"Queue A")', 'live: position 1, nobody ahead, the name in full');
select is((select (l.queue_position, l.groups_ahead)::text from public.queue_live('q-a', pg_temp.tok('g3')) l), '(3,2)', 'live: the third group has two ahead');
select is((select (s.groups)::text from public.queue_status('q-a') s), '3', 'status: three groups');
select is((select string_agg(s.kind || ':' || s.first_name || ':' || s.party || ':' || coalesce(s.queue_position::text, '-'), ',' order by s.queue_position) from public.queue_screen('q-a') s),
          'waiting:Ana:2:1,waiting:Maximilianop:3:2,waiting:Ion:2:3', 'screen: the next groups, the first word cut to 12 characters');
select is((select (e.avg_turn_minutes, jsonb_array_length(e.tables), jsonb_array_length(e.entries), e.server_now = now())::text from public.queue_eta_inputs('q-a') e), '(60,4,3,t)', 'eta inputs: avg turn, four tables, three entries, server time');
select is((select e.entries::text from public.queue_eta_inputs('q-a') e),
          '[{"party": 2, "area_id": null, "position": 1}, {"party": 3, "area_id": "a0000000-0000-0000-0016-0000000000a2", "position": 2}, {"party": 2, "area_id": null, "position": 3}]', 'eta inputs: entries carry party, area and position only');
select is((select (select string_agg(distinct k, ',' order by k) from jsonb_array_elements(e.tables) t, jsonb_object_keys(t) k) from public.queue_eta_inputs('q-a') e), 'area_id,capacity,free_at', 'eta inputs: tables carry capacity, area and free_at only');
select is((select t->>'capacity' from public.queue_eta_inputs('q-a') e, jsonb_array_elements(e.tables) with ordinality x(t, i) where i = 1), '2', 'eta inputs: tables are ordered by capacity, then id (ties go to the smallest table)');
select is((select string_agg(t->>'capacity', ',') from public.queue_eta_inputs('q-a') e, jsonb_array_elements(e.tables) t), '2,4,4,8', 'eta inputs: capacity order 2, 4, 4, 8');
select is((select count(*)::int from public.queue_eta_inputs('q-a') e, jsonb_array_elements(e.tables) t where t->>'free_at' is not null), 0, 'eta inputs: every table is free now (free_at null)');
-- the phone never appears in a public result
select is((select count(*)::int from (select to_jsonb(s) j from public.queue_screen('q-a') s union all select to_jsonb(l) from public.queue_live('q-a', pg_temp.tok('g1')) l
                                      union all select to_jsonb(e) from public.queue_eta_inputs('q-a') e union all select to_jsonb(q) from public.queue_status('q-a') q) x
           where j::text ~ '(\+40|721000)'), 0, 'no public result contains a phone number');
-- refusals
select pg_temp.act_service();
select is(pg_temp.err($$select * from public.queue_join('q-a', 'Ana2', 2, '+40721000001', null)$$), 'QU004|limit_reached|phone', 'join: one active entry per phone');
select is(pg_temp.err($$select * from public.queue_join('q-a', '', 2, null, null)$$), '22023|invalid_input|name', 'join: a name is required');
select is(pg_temp.err($$select * from public.queue_join('q-a', repeat('x', 31), 2, null, null)$$), '22023|invalid_input|name', 'join: the name is at most 30 characters');
select is(pg_temp.err($$select * from public.queue_join('q-a', 'A' || chr(7), 2, null, null)$$), '22023|invalid_input|name', 'join: no control characters');
select is(pg_temp.err($$select * from public.queue_join('q-a', 'Ana', 0, null, null)$$), '22023|invalid_input|party', 'join: party at least 1');
select is(pg_temp.err($$select * from public.queue_join('q-a', 'Ana', 9, null, null)$$), '22023|invalid_input|party', 'join: party at most max_party');
select is(pg_temp.err($$select * from public.queue_join('q-a', 'Ana', 2, 'abc', null)$$), '22023|invalid_input|phone', 'join: a bad phone');
select is(pg_temp.err($$select * from public.queue_join('q-a', 'Ana', 2, null, 'b0000000-0000-0000-0016-0000000000a1')$$), '22023|invalid_input|area_id', 'join: another tenant''s area');
select is(pg_temp.err($$select * from public.queue_join('nope', 'Ana', 2, null, null)$$), 'QU001|not_found|', 'join: unknown slug');
select pg_temp.act_anon();
-- a miss is always the same not_found
select is(pg_temp.err($$select * from public.queue_live('q-a', 'zz')$$), 'QU001|not_found|', 'live: a malformed token');
select is(pg_temp.err(format($f$select * from public.queue_live('q-a', %L)$f$, repeat('0', 32))), 'QU001|not_found|', 'live: an unknown token');
select is(pg_temp.err(format($f$select * from public.queue_live('q-b', %L)$f$, pg_temp.tok('g1'))), 'QU001|not_found|', 'live: a token of another tenant');
select is(pg_temp.err(format($f$select * from public.queue_live('nope', %L)$f$, pg_temp.tok('g1'))), 'QU001|not_found|', 'live: an unknown slug');
select pg_temp.act_service();
select is(pg_temp.err(format($f$select public.queue_leave('q-b', %L)$f$, pg_temp.tok('g1'))), 'QU001|not_found|', 'leave: a token of another tenant');
select pg_temp.act_anon();
-- anon cannot reach tables or staff functions
select is(split_part(pg_temp.err($$select count(*) from public.queue_entries$$), '|', 1), '42501', 'anon: cannot select queue_entries');
select is(split_part(pg_temp.err($$select count(*) from public.queue_entry_secrets$$), '|', 1), '42501', 'anon: cannot select the secrets');
select is(split_part(pg_temp.err($$insert into public.queue_entries (tenant_id, name, party, source, position, expires_at) values ('a0000000-0000-0000-0016-000000000001', 'x', 1, 'online', 9, now() + interval '1 day')$$), '|', 1), '42501', 'anon: cannot insert');
select is(split_part(pg_temp.err($$select * from public.queue_staff_list('a0000000-0000-0000-0016-000000000001')$$), '|', 1), '42501', 'anon: cannot execute the staff list');
select is(split_part(pg_temp.err($$select public.queue_call('a0000000-0000-0000-0016-000000000001', gen_random_uuid())$$), '|', 1), '42501', 'anon: cannot execute call');

-- ================================================================== staff reads and tenant isolation
select pg_temp.act_auth('00000000-0000-0000-0016-0000000000a1');
select is((select count(*)::int from public.queue_entries), 3, 'owner of A reads the three entries');
select is((select count(*)::int from public.queue_events), 3, 'and the events');
select pg_temp.act_auth('00000000-0000-0000-0016-0000000000a2');
select is((select count(*)::int from public.queue_entries), 3, 'manager reads');
select pg_temp.act_auth('00000000-0000-0000-0016-0000000000a3');
select is((select count(*)::int from public.queue_entries), 3, 'host reads');
select is((select string_agg(l.name || ':' || coalesce(l.phone, '-') || ':' || l.rank, ',' order by l.rank) from public.queue_staff_list('a0000000-0000-0000-0016-000000000001') l),
          'Ana:+40721000001:1,Maximilianopolous Jr:-:2,Ion:+40721000003:3', 'staff list: full names, phones and ranks');
select pg_temp.act_auth('00000000-0000-0000-0016-0000000000a4');
select is((select count(*)::int from public.queue_entries), 3, 'waiter reads');
select is(split_part(pg_temp.err($$select count(*) from public.queue_entry_secrets$$), '|', 1), '42501', 'waiter cannot read the secrets table');
select is(split_part(pg_temp.err($$select push_subscription from public.queue_entry_secrets$$), '|', 1), '42501', 'nor the subscription');
select is(split_part(pg_temp.err($$update public.queue_entries set name = 'x'$$), '|', 1), '42501', 'waiter cannot update an entry directly');
select is(split_part(pg_temp.err($$delete from public.queue_events$$), '|', 1), '42501', 'nor delete events');
select pg_temp.act_auth('00000000-0000-0000-0016-0000000000b1');
select is((select count(*)::int from public.queue_entries) + (select count(*)::int from public.queue_events) + (select count(*)::int from public.queue_settings), 0, 'owner of B reads nothing of A (and has no rows of their own)');
select is(split_part(pg_temp.err($$select * from public.queue_staff_list('a0000000-0000-0000-0016-000000000001')$$), '|', 1), '42501', 'owner of B: forbidden on A''s staff list');
select is(split_part(pg_temp.err($$select * from public.queue_add_walk_in('a0000000-0000-0000-0016-000000000001', 'X', 2)$$), '|', 1), '42501', 'owner of B: cannot add to A''s queue');
select is(split_part(pg_temp.err(format($f$select public.queue_call('a0000000-0000-0000-0016-000000000001', %L)$f$, pg_temp.eid('g1'))), '|', 1), '42501', 'owner of B: cannot call A''s entry');
select is(split_part(pg_temp.err(format($f$select public.queue_call('b0000000-0000-0000-0016-000000000002', %L)$f$, pg_temp.eid('g1'))), '|', 1), 'QU001', 'owner of B: A''s entry id is not found in B (not even its existence)');
select is(split_part(pg_temp.err(format($f$select public.queue_seat('b0000000-0000-0000-0016-000000000002', %L, 'b0000000-0000-0000-0016-0000000000d1')$f$, pg_temp.eid('g1'))), '|', 1), 'QU001', 'owner of B: cannot seat A''s entry in B');
select is(split_part(pg_temp.err($$select public.queue_update_settings('a0000000-0000-0000-0016-000000000001', false, 30, 8, 60, 10)$$), '|', 1), '42501', 'owner of B: cannot change A''s settings');
-- a member of the Menu plan tenant: nothing of A, and no feature on their own tenant
select pg_temp.act_auth('00000000-0000-0000-0016-0000000000c1');
select is((select count(*)::int from public.queue_entries), 0, 'owner of M reads nothing of A');
select is(pg_temp.err($$select * from public.queue_staff_list('e0000000-0000-0000-0016-000000000003')$$), 'PL001|feature_not_in_plan|queue', 'M: the staff list needs the feature');
select is(split_part(pg_temp.err($$select * from public.queue_add_walk_in('e0000000-0000-0000-0016-000000000003', 'X', 2)$$), '|', 1), 'PL001', 'M: add needs the feature');
select pg_temp.act_anon();
select is(pg_temp.err($$select * from public.queue_status('q-m')$$), 'PL001|feature_not_in_plan|queue', 'M: the public status needs the feature');
select pg_temp.act_service();
select is(split_part(pg_temp.err($$select * from public.queue_join('q-m', 'Ana', 2, null, null)$$), '|', 1), 'PL001', 'M: join needs the feature');
select pg_temp.act_anon();
select is(split_part(pg_temp.err($$select * from public.queue_screen('q-m')$$), '|', 1), 'PL001', 'M: the screen needs the feature');
select is(split_part(pg_temp.err($$select * from public.queue_eta_inputs('q-m')$$), '|', 1), 'PL001', 'M: the estimate inputs need the feature');
-- the live page and leave keep working after a downgrade (no feature check)
select pg_temp.act_pg();
select pg_temp.ins('e0000000-0000-0000-0016-000000000003', 'Mara', 2, 'waiting', 1, now() - interval '5 minutes', now() + interval '2 hours', 'online', null, repeat('a', 32));
select pg_temp.act_anon();
select is((select l.status from public.queue_live('q-m', repeat('a', 32)) l), 'waiting', 'M: an existing live link still works');
select pg_temp.act_service();
select is((select public.queue_leave('q-m', repeat('a', 32))), 'left', 'M: and the guest can still leave');
select pg_temp.act_anon();
select pg_temp.act_pg();
-- demoting A takes the staff rows away at once
update public.tenants set plan_code = 'menu' where id = 'a0000000-0000-0000-0016-000000000001';
select pg_temp.act_auth('00000000-0000-0000-0016-0000000000a1');
select is((select count(*)::int from public.queue_entries), 0, 'on the Menu plan the owner of A reads no entry');
select pg_temp.act_pg();
update public.tenants set plan_code = 'full' where id = 'a0000000-0000-0000-0016-000000000001';

-- ================================================================== staff writers: move, add, call, subscribe
select pg_temp.act_auth('00000000-0000-0000-0016-0000000000a4');
select is((select (r.status)::text from public.queue_move('a0000000-0000-0000-0016-000000000001', pg_temp.eid('g3'), 'up') r), 'waiting', 'move: a waiter moves g3 up');
select is((select string_agg(l.name, ',' order by l.rank) from public.queue_staff_list('a0000000-0000-0000-0016-000000000001') l), 'Ana,Ion,Maximilianopolous Jr', 'move: the order is Ana, Ion, Maximilianopolous');
select pg_temp.act_anon();
select is((select l.queue_position from public.queue_live('q-a', pg_temp.tok('g3')) l), 2, 'move: the guest''s live page shows the new place');
select pg_temp.act_auth('00000000-0000-0000-0016-0000000000a4');
select lives_ok(format($f$select public.queue_move('a0000000-0000-0000-0016-000000000001', %L, 'up')$f$, pg_temp.eid('g1')), 'move: up at the top changes nothing');
select lives_ok(format($f$select public.queue_move('a0000000-0000-0000-0016-000000000001', %L, 'down')$f$, pg_temp.eid('g2')), 'move: down at the end changes nothing');
select is((select count(*)::int from public.queue_events where action = 'moved'), 1, 'move: only the real move is recorded');
select is(pg_temp.err(format($f$select public.queue_move('a0000000-0000-0000-0016-000000000001', %L, 'left')$f$, pg_temp.eid('g1'))), '22023|invalid_input|direction', 'move: a bad direction');
select pg_temp.act_auth('00000000-0000-0000-0016-0000000000a3');
with c as (select * from public.queue_add_walk_in('a0000000-0000-0000-0016-000000000001', 'Walk', 2)) insert into ctx select 'w1', token from c;
with c as (select * from public.queue_add_walk_in('a0000000-0000-0000-0016-000000000001', 'Big', 5, '0722 000 005')) insert into ctx select 'w2', token from c;
select pg_temp.act_pg();
select is((select (source, created_by::text, status)::text from public.queue_entries where id = pg_temp.eid('w1')), '(door,00000000-0000-0000-0016-0000000000a3,waiting)', 'walk-in: source door, created by the host');
select is((select count(*)::int from public.queue_entry_secrets s where s.access_token_hash = extensions.digest(pg_temp.tok('w1'), 'sha256')), 1, 'walk-in: its token is hashed too');
select is(pg_temp.err($$select * from public.queue_add_walk_in('a0000000-0000-0000-0016-000000000001', 'Dup', 2, '+40721000001')$$), '42501|forbidden|', 'walk-in: (postgres has no role: forbidden)');
select pg_temp.act_auth('00000000-0000-0000-0016-0000000000a3');
select is(pg_temp.err($$select * from public.queue_add_walk_in('a0000000-0000-0000-0016-000000000001', 'Dup', 2, '+40721000001')$$), 'QU004|limit_reached|phone', 'walk-in: the phone limit holds for staff too');
select is(pg_temp.err($$select * from public.queue_add_walk_in('a0000000-0000-0000-0016-000000000001', 'Dup', 100)$$), '22023|invalid_input|party', 'walk-in: party at most 99');
select is((select (p.free)::text from (select count(*)::int as free from public.queue_free_tables('a0000000-0000-0000-0016-000000000001', 3)) p), '3', 'free tables for 3: A2, A3 and A4');
select is((select string_agg(f.label, ',' order by f.seats, f.label) from public.queue_free_tables('a0000000-0000-0000-0016-000000000001', 3) f), 'A2,A4,A3', 'free tables: smallest first');
-- guests subscribe to Web Push
select pg_temp.act_anon();
select pg_temp.act_service();
select is(pg_temp.err(format($f$select public.queue_subscribe_push('q-a', %L, 'http://fcm.googleapis.com/fcm/send/abc', %L, %L)$f$, pg_temp.tok('g3'), pg_temp.k256(), pg_temp.kauth())), 'QU009|invalid_subscription|endpoint', 'push: http is refused');
select is(pg_temp.err(format($f$select public.queue_subscribe_push('q-a', %L, 'https://fcm.googleapis.com.evil.test/x', %L, %L)$f$, pg_temp.tok('g3'), pg_temp.k256(), pg_temp.kauth())), 'QU009|invalid_subscription|endpoint', 'push: a lookalike host is refused');
select is(pg_temp.err(format($f$select public.queue_subscribe_push('q-a', %L, 'https://evil.test/x', %L, %L)$f$, pg_temp.tok('g3'), pg_temp.k256(), pg_temp.kauth())), 'QU009|invalid_subscription|endpoint', 'push: a host off the allowlist is refused');
select is(pg_temp.err(format($f$select public.queue_subscribe_push('q-a', %L, 'https://fcm.googleapis.com@evil.test/x', %L, %L)$f$, pg_temp.tok('g3'), pg_temp.k256(), pg_temp.kauth())), 'QU009|invalid_subscription|endpoint', 'push: userinfo is refused');
select is(pg_temp.err(format($f$select public.queue_subscribe_push('q-a', %L, 'https://fcm.googleapis.com:8443/x', %L, %L)$f$, pg_temp.tok('g3'), pg_temp.k256(), pg_temp.kauth())), 'QU009|invalid_subscription|endpoint', 'push: another port is refused');
select is(pg_temp.err(format($f$select public.queue_subscribe_push('q-a', %L, 'https://127.0.0.1/x', %L, %L)$f$, pg_temp.tok('g3'), pg_temp.k256(), pg_temp.kauth())), 'QU009|invalid_subscription|endpoint', 'push: an IP literal is refused');
select is(pg_temp.err(format($f$select public.queue_subscribe_push('q-a', %L, 'https://fcm.googleapis.com/x', %L, %L)$f$, pg_temp.tok('g3'), pg_temp.k256(0), pg_temp.kauth())), 'QU009|invalid_subscription|p256dh', 'push: a p256dh that does not start with 0x04');
select is(pg_temp.err(format($f$select public.queue_subscribe_push('q-a', %L, 'https://fcm.googleapis.com/x', %L, %L)$f$, pg_temp.tok('g3'), 'AAAA', pg_temp.kauth())), 'QU009|invalid_subscription|p256dh', 'push: a short p256dh');
select is(pg_temp.err(format($f$select public.queue_subscribe_push('q-a', %L, 'https://fcm.googleapis.com/x', %L, %L)$f$, pg_temp.tok('g3'), pg_temp.k256(), 'short')), 'QU009|invalid_subscription|auth', 'push: a short auth');
select is(pg_temp.err(format($f$select public.queue_subscribe_push('q-a', %L, 'https://fcm.googleapis.com/x', %L, %L)$f$, pg_temp.tok('g3'), pg_temp.k256() || '=', pg_temp.kauth())), 'QU009|invalid_subscription|p256dh', 'push: padding is not canonical');
select is(pg_temp.err(format($f$select public.queue_subscribe_push('q-a', %L, 'https://fcm.googleapis.com/x', %L, %L)$f$, repeat('1', 32), pg_temp.k256(), pg_temp.kauth())), 'QU001|not_found|', 'push: an unknown token');
select pg_temp.act_anon();
select pg_temp.act_pg();
select is((select count(*)::int from public.queue_entry_secrets where push_subscription is not null), 0, 'push: no refused subscription was stored');
select pg_temp.act_anon();
select pg_temp.act_service();
select lives_ok(format($f$select public.queue_subscribe_push('q-a', %L, 'https://fcm.googleapis.com/fcm/send/abc', %L, %L)$f$, pg_temp.tok('g3'), pg_temp.k256(), pg_temp.kauth()), 'push: g3 subscribes (fcm)');
select lives_ok(format($f$select public.queue_subscribe_push('q-a', %L, 'https://WEB.push.apple.com/abc', %L, %L)$f$, pg_temp.tok('g2'), pg_temp.k256(), pg_temp.kauth()), 'push: g2 subscribes (apple, any case)');
select lives_ok(format($f$select public.queue_subscribe_push('q-a', %L, 'https://updates.push.services.mozilla.com:443/wpush/v2/x', %L, %L)$f$, pg_temp.tok('g1'), pg_temp.k256(), pg_temp.kauth()), 'push: g1 subscribes (mozilla, port 443)');
select lives_ok(format($f$select public.queue_subscribe_push('q-a', %L, 'https://wns2-par02p.notify.windows.com/w/?token=x', %L, %L)$f$, pg_temp.tok('w1'), pg_temp.k256(), pg_temp.kauth()), 'push: w1 subscribes (windows)');
select pg_temp.act_anon();
-- service_role reads the subscription, never the hash
select pg_temp.act_service();
select is((select count(*)::int from public.queue_entry_secrets where push_subscription is not null), 4, 'deliver: service_role reads the four subscriptions');
select is((select push_subscription->>'endpoint' from public.queue_entry_secrets where entry_id = pg_temp.eid('g3')), 'https://fcm.googleapis.com/fcm/send/abc', 'deliver: the endpoint is stored for g3');
select is(split_part(pg_temp.err($$select access_token_hash from public.queue_entry_secrets$$), '|', 1), '42501', 'deliver: service_role cannot read the token hash');
select is(split_part(pg_temp.err($$delete from public.queue_entry_secrets$$), '|', 1), '42501', 'deliver: nor delete a secrets row');
select is(split_part(pg_temp.err($$update public.queue_entry_secrets set push_subscription = null$$), '|', 1), '42501', 'deliver: nor update the table (it uses queue_clear_push_subscription)');
select is(split_part(pg_temp.err($$select * from public.queue_staff_list('a0000000-0000-0000-0016-000000000001')$$), '|', 1), '42501', 'deliver: service_role is not staff');
select pg_temp.act_auth('00000000-0000-0000-0016-0000000000a4');
select is(split_part(pg_temp.err(format($f$select public.queue_clear_push_subscription(%L)$f$, pg_temp.eid('w1'))), '|', 1), '42501', 'a waiter cannot clear a subscription');
select pg_temp.act_service();
select lives_ok(format($f$select public.queue_clear_push_subscription(%L)$f$, pg_temp.eid('w1')), 'deliver: clears a gone subscription (404 or 410)');
select is((select push_subscription from public.queue_entry_secrets where entry_id = pg_temp.eid('w1')), null, 'deliver: the subscription is null');
select pg_temp.act_anon();
select is((select l.status from public.queue_live('q-a', pg_temp.tok('w1')) l), 'waiting', 'deliver: the guest''s live link still works');

-- calls
select pg_temp.act_auth('00000000-0000-0000-0016-0000000000a3');
select is(pg_temp.err(format($f$select public.queue_call('a0000000-0000-0000-0016-000000000001', %L, 'a0000000-0000-0000-0016-0000000000d1')$f$, pg_temp.eid('g2'))), 'QU006|table_unavailable|capacity', 'call: a table that is too small');
select is(pg_temp.err(format($f$select public.queue_call('a0000000-0000-0000-0016-000000000001', %L, 'b0000000-0000-0000-0016-0000000000d1')$f$, pg_temp.eid('g2'))), 'QU006|table_unavailable|unknown', 'call: another tenant''s table');
select is((select (r.status, r.table_id::text, cardinality(r.notification_ids))::text from public.queue_call('a0000000-0000-0000-0016-000000000001', pg_temp.eid('w1'), 'a0000000-0000-0000-0016-0000000000d1') r),
          '(called,a0000000-0000-0000-0016-0000000000d1,0)', 'call: without a subscription no notification is queued');
with r as (select * from public.queue_call('a0000000-0000-0000-0016-000000000001', pg_temp.eid('g1'), 'a0000000-0000-0000-0016-0000000000d2')) insert into ctx select 'call_g1', notification_ids[1]::text from r;
select pg_temp.act_pg();
select is((select (n.channel, n.recipient, n.template, n.status, n.params->>'table_label', n.reservation_id is null, n.queue_entry_id = pg_temp.eid('g1'))::text from public.notifications n where n.id = (select v::uuid from ctx where k = 'call_g1')),
          '(push,push,queue_called,queued,A2,t,t)', 'call: one queued push row for the subscribed guest');
select is((select count(*)::int from public.notifications n where n.tenant_id = 'a0000000-0000-0000-0016-000000000001' and row_to_json(n)::text ~* '(fcm|apple|mozilla|windows|p256dh)'), 0, 'call: the notification row never holds the endpoint or keys');
select pg_temp.act_auth('00000000-0000-0000-0016-0000000000a4');
select is((select count(*)::int from public.notifications), 1, 'a waiter reads the queue notification row of their tenant');
select pg_temp.act_auth('00000000-0000-0000-0016-0000000000b1');
select is((select count(*)::int from public.notifications), 0, 'B reads none of A''s notifications');
select pg_temp.act_auth('00000000-0000-0000-0016-0000000000a3');
select is(pg_temp.err(format($f$select public.queue_call('a0000000-0000-0000-0016-000000000001', %L)$f$, pg_temp.eid('g1'))), 'QU005|invalid_transition|called', 'call: an entry that is already called');
select pg_temp.act_anon();
select is((select (l.status, l.queue_position, l.groups_ahead, l.table_label)::text from public.queue_live('q-a', pg_temp.tok('g1')) l), '(called,,,A2)', 'live: called shows the table and no place');
select is((select string_agg(s.kind || ':' || s.first_name || ':' || coalesce(s.table_label, '-'), ',' order by s.kind, s.first_name) from public.queue_screen('q-a') s where s.kind = 'called'), 'called:Ana:A2,called:Walk:A1', 'screen: the called groups with their tables');
select is((select (l.groups)::text from public.queue_status('q-a') l), '3', 'status: called groups are not counted as waiting (Maximilianopolous, Ion, Big)');
select is((select count(*)::int from public.queue_eta_inputs('q-a') e, jsonb_array_elements(e.entries) x), 3, 'eta inputs: only the waiting entries');

-- no-show
select pg_temp.act_auth('00000000-0000-0000-0016-0000000000a3');
select is(pg_temp.err(format($f$select public.queue_no_show('a0000000-0000-0000-0016-000000000001', %L)$f$, pg_temp.eid('w1'))), 'QU008|too_early|', 'no-show: before call_timeout without confirmation');
select is((select r.status from public.queue_no_show('a0000000-0000-0000-0016-000000000001', pg_temp.eid('w1'), true) r), 'no_show', 'no-show: confirmed by staff at once');
select is((select r.status from public.queue_no_show('a0000000-0000-0000-0016-000000000001', pg_temp.eid('w1'), true) r), 'no_show', 'no-show: idempotent');
select is(pg_temp.err(format($f$select public.queue_no_show('a0000000-0000-0000-0016-000000000001', %L, true)$f$, pg_temp.eid('g2'))), 'QU005|invalid_transition|waiting', 'no-show: only from called');
select pg_temp.act_pg();
update public.queue_entries set called_at = now() - interval '11 minutes' where id = pg_temp.eid('g1');
select pg_temp.act_auth('00000000-0000-0000-0016-0000000000a3');
select is((select r.status from public.queue_no_show('a0000000-0000-0000-0016-000000000001', pg_temp.eid('g1')) r), 'no_show', 'no-show: after call_timeout (10 minutes) without confirmation');
select pg_temp.act_anon();
select is((select (l.status, l.table_label)::text from public.queue_live('q-a', pg_temp.tok('g1')) l), '(no_show,)', 'live: a no-show shows its final state');
select pg_temp.act_pg();
select is((select push_subscription from public.queue_entry_secrets where entry_id = pg_temp.eid('g1')), null, 'no-show: the subscription is deleted when the entry closes');
select is((select count(*)::int from public.queue_entry_secrets where entry_id = pg_temp.eid('g1')), 1, 'no-show: the token hash stays for the live page');

-- ================================================================== seat
-- g3 (party 2, called later, subscribed) is seated by a waiter at A2: the order opens with the party size
select pg_temp.act_auth('00000000-0000-0000-0016-0000000000a3');
select is((select r.status from public.queue_call('a0000000-0000-0000-0016-000000000001', pg_temp.eid('g3')) r), 'called', 'seat setup: g3 is called without a table');
select pg_temp.act_auth('00000000-0000-0000-0016-0000000000a4');
select is(pg_temp.err(format($f$select public.queue_seat('a0000000-0000-0000-0016-000000000001', %L, 'a0000000-0000-0000-0016-0000000000d1')$f$, pg_temp.eid('w2'))), 'QU006|table_unavailable|capacity', 'seat: a party of 5 does not fit A1');
select is(pg_temp.err(format($f$select public.queue_seat('a0000000-0000-0000-0016-000000000001', %L, 'b0000000-0000-0000-0016-0000000000d1')$f$, pg_temp.eid('w2'))), 'QU006|table_unavailable|unknown', 'seat: another tenant''s table');
select is((select r.status from public.queue_seat('a0000000-0000-0000-0016-000000000001', pg_temp.eid('g3'), 'a0000000-0000-0000-0016-0000000000d2') r), 'seated', 'seat: a waiter seats g3 at A2');
select is((select (o.guest_count, o.status, o.opened_by::text)::text from public.orders o where o.tenant_id = 'a0000000-0000-0000-0016-000000000001' and o.table_id = 'a0000000-0000-0000-0016-0000000000d2'),
          '(2,open,00000000-0000-0000-0016-0000000000a4)', 'seat: the order is open with the party size, by the waiter');
select pg_temp.act_pg();
select is((select (status, table_id::text, closed_at is not null)::text from public.queue_entries where id = pg_temp.eid('g3')), '(seated,a0000000-0000-0000-0016-0000000000d2,t)', 'seat: the entry is seated on the table');
select is((select push_subscription from public.queue_entry_secrets where entry_id = pg_temp.eid('g3')), null, 'seat: the subscription is deleted');
select is((select string_agg(action, ',' order by action) from public.queue_events where entry_id = pg_temp.eid('g3') and action in ('joined', 'called', 'seated', 'moved')), 'called,joined,moved,seated', 'seat: the events are joined, called, seated (and the earlier move)');
select pg_temp.act_auth('00000000-0000-0000-0016-0000000000a4');
select is((select r.status from public.queue_seat('a0000000-0000-0000-0016-000000000001', pg_temp.eid('g3'), 'a0000000-0000-0000-0016-0000000000d2') r), 'seated', 'seat: idempotent on the same table');
select is(pg_temp.err(format($f$select public.queue_seat('a0000000-0000-0000-0016-000000000001', %L, 'a0000000-0000-0000-0016-0000000000d3')$f$, pg_temp.eid('g3'))), 'QU005|invalid_transition|seated', 'seat: a seated entry cannot take another table');
select is(pg_temp.err(format($f$select public.queue_seat('a0000000-0000-0000-0016-000000000001', %L, 'a0000000-0000-0000-0016-0000000000d2')$f$, pg_temp.eid('g2'))), 'QU007|table_occupied|A2', 'seat: an occupied table is refused with its label');
select is((select status from public.queue_entries where id = pg_temp.eid('g2')), 'waiting', 'seat: a refused seat leaves the entry waiting (it sees its own table: RLS read)');
select pg_temp.act_pg();
-- a seated booking without an order occupies its table
insert into public.reservations (tenant_id, starts_at, ends_at, party, name, phone, email, notify_channel, status, table_id, source, manage_token_hash)
values ('a0000000-0000-0000-0016-000000000001', now() - interval '10 minutes', now() + interval '110 minutes', 2, 'Seated Guest', '+40722000009', 'g@example.com', 'email', 'seated',
        'a0000000-0000-0000-0016-0000000000d3', 'staff', extensions.digest('seated-res', 'sha256'));
select pg_temp.act_auth('00000000-0000-0000-0016-0000000000a3');
select is(pg_temp.err(format($f$select public.queue_seat('a0000000-0000-0000-0016-000000000001', %L, 'a0000000-0000-0000-0016-0000000000d3')$f$, pg_temp.eid('g2'))), 'QU007|table_occupied|A3', 'seat: a seated booking on the table occupies it');
select is((select string_agg(f.label, ',' order by f.seats, f.label) from public.queue_free_tables('a0000000-0000-0000-0016-000000000001', 3) f), 'A4', 'free tables: A2 (open order) and A3 (seated booking) are not offered');
-- a host seats without opening an order
select is((select r.status from public.queue_seat('a0000000-0000-0000-0016-000000000001', pg_temp.eid('g2'), 'a0000000-0000-0000-0016-0000000000d4') r), 'seated', 'seat: a host seats g2 at A4');
select pg_temp.act_pg();
select is((select count(*)::int from public.orders where tenant_id = 'a0000000-0000-0000-0016-000000000001' and table_id = 'a0000000-0000-0000-0016-0000000000d4'), 0, 'seat: a host opens no order');
select is((select count(*)::int from public.orders where tenant_id = 'a0000000-0000-0000-0016-000000000001'), 1, 'seat: one order in total (A2)');
-- a host's Seat marks the table (spec decision: closed_at + avg_turn, until an order on it closes later)
select is((select count(*)::int from private.qu_seat_mark('a0000000-0000-0000-0016-000000000001', 'a0000000-0000-0000-0016-0000000000d4') m where m is not null), 1, 'seat mark: the host''s Seat on A4 left a mark');
select is((select count(*)::int from public.queue_eta_inputs('q-a') e, jsonb_array_elements(e.tables) t where t->>'free_at' is not null and (t->>'capacity')::int = 4), 2, 'seat mark: eta inputs: A2 (open order) and A4 (the mark) are not free now');
select pg_temp.act_auth('00000000-0000-0000-0016-0000000000a3');
select is((select count(*)::int from public.queue_free_tables('a0000000-0000-0000-0016-000000000001', 3)), 0, 'seat mark: no table is free for 3: A2 order, A3 seated booking, A4 the mark');
with c as (select * from public.queue_add_walk_in('a0000000-0000-0000-0016-000000000001', 'Next', 2)) insert into ctx select 'nx', token from c;
select is(pg_temp.err(format($f$select public.queue_seat('a0000000-0000-0000-0016-000000000001', %L, 'a0000000-0000-0000-0016-0000000000d4')$f$, pg_temp.eid('nx'))), 'QU007|table_occupied|A4', 'seat mark: a second Seat on A4 is refused');
select pg_temp.act_pg();
-- the party leaves: an order on A4 closes after the Seat, so the mark lapses
update public.queue_entries set closed_at = now() - interval '5 minutes', joined_at = now() - interval '20 minutes' where id = pg_temp.eid('g2');
insert into public.orders (tenant_id, table_id, status, guest_count, opened_by, opened_at, closed_at)
values ('a0000000-0000-0000-0016-000000000001', 'a0000000-0000-0000-0016-0000000000d4', 'closed', 3, '00000000-0000-0000-0016-0000000000a4', now() - interval '4 minutes', now());
select is(private.qu_seat_mark('a0000000-0000-0000-0016-000000000001', 'a0000000-0000-0000-0016-0000000000d4'), null, 'seat mark: lapses once an order on the table closes later');
select pg_temp.act_auth('00000000-0000-0000-0016-0000000000a3');
select is((select string_agg(f.label, ',') from public.queue_free_tables('a0000000-0000-0000-0016-000000000001', 3) f), 'A4', 'seat mark: A4 is free again');
select is((select r.status from public.queue_seat('a0000000-0000-0000-0016-000000000001', pg_temp.eid('nx'), 'a0000000-0000-0000-0016-0000000000d4') r), 'seated', 'seat mark: and can be seated again');
select pg_temp.act_pg();

-- an order opened by someone else between the check and the seat is refused and rolled back
select is((select count(*)::int from public.queue_entries where tenant_id = 'a0000000-0000-0000-0016-000000000001' and status = 'seated'), 3, 'seat: three seated entries (g3, g2 and Next)');

-- remove
select pg_temp.act_auth('00000000-0000-0000-0016-0000000000a2');
select is(pg_temp.err(format($f$select public.queue_remove('a0000000-0000-0000-0016-000000000001', %L, '  ')$f$, pg_temp.eid('w2'))), '22023|invalid_input|reason', 'remove: a reason is required');
select is((select r.status from public.queue_remove('a0000000-0000-0000-0016-000000000001', pg_temp.eid('w2'), 'The guest left the door') r), 'removed', 'remove: a manager removes a waiting entry');
select is((select r.status from public.queue_remove('a0000000-0000-0000-0016-000000000001', pg_temp.eid('w2'), 'again') r), 'removed', 'remove: idempotent');
select is(pg_temp.err(format($f$select public.queue_remove('a0000000-0000-0000-0016-000000000001', %L, 'x')$f$, pg_temp.eid('g3'))), 'QU005|invalid_transition|seated', 'remove: a seated entry cannot be removed');
select pg_temp.act_pg();
select is((select details->>'reason' from public.queue_events where entry_id = pg_temp.eid('w2') and action = 'removed'), 'The guest left the door', 'remove: the reason is in the event');
-- leave
select pg_temp.act_anon();
select pg_temp.act_service();
select is(pg_temp.err(format($f$select public.queue_leave('q-a', %L)$f$, pg_temp.tok('g3'))), 'QU005|invalid_transition|seated', 'leave: a seated guest cannot leave');
with c as (select * from public.queue_join('q-a', 'Leaver', 1, null, null)) insert into ctx select 'lv', token from c;
select is((select public.queue_leave('q-a', pg_temp.tok('lv'))), 'left', 'leave: a waiting guest leaves');
select is((select public.queue_leave('q-a', pg_temp.tok('lv'))), 'left', 'leave: idempotent');
select pg_temp.act_anon();
select is((select l.status from public.queue_live('q-a', pg_temp.tok('lv')) l), 'left', 'leave: the live page shows left');
select is((select (l.status, l.table_label)::text from public.queue_live('q-a', pg_temp.tok('g3')) l), '(seated,A2)', 'live: a seated guest sees seated and the table');
-- settings
select pg_temp.act_auth('00000000-0000-0000-0016-0000000000a3');
select is(split_part(pg_temp.err($$select public.queue_update_settings('a0000000-0000-0000-0016-000000000001', true, 30, 8, 60, 10)$$), '|', 1), '42501', 'settings: a host cannot change them');
select pg_temp.act_auth('00000000-0000-0000-0016-0000000000a4');
select is(split_part(pg_temp.err($$select public.queue_update_settings('a0000000-0000-0000-0016-000000000001', true, 30, 8, 60, 10)$$), '|', 1), '42501', 'settings: nor a waiter');
select is((select (g.accepting, g.max_waiting)::text from public.queue_get_settings('a0000000-0000-0000-0016-000000000001') g), '(t,30)', 'settings: a waiter reads the defaults');
select pg_temp.act_auth('00000000-0000-0000-0016-0000000000a2');
select is(pg_temp.err($$select public.queue_update_settings('a0000000-0000-0000-0016-000000000001', true, 0, 8, 60, 10)$$), '22023|invalid_input|max_waiting', 'settings: max_waiting 0');
select is(pg_temp.err($$select public.queue_update_settings('a0000000-0000-0000-0016-000000000001', true, 30, 51, 60, 10)$$), '22023|invalid_input|max_party', 'settings: max_party 51');
select is(pg_temp.err($$select public.queue_update_settings('a0000000-0000-0000-0016-000000000001', true, 30, 8, 4, 10)$$), '22023|invalid_input|avg_turn_minutes', 'settings: avg turn 4');
select is(pg_temp.err($$select public.queue_update_settings('a0000000-0000-0000-0016-000000000001', true, 30, 8, 60, 0)$$), '22023|invalid_input|call_timeout_minutes', 'settings: call timeout 0');
select is(pg_temp.err($$select public.queue_update_settings('a0000000-0000-0000-0016-000000000001', null, 30, 8, 60, 10)$$), '22023|invalid_input|accepting', 'settings: accepting null');
select is((select (u.accepting, u.max_waiting, u.max_party, u.avg_turn_minutes, u.call_timeout_minutes)::text from public.queue_update_settings('a0000000-0000-0000-0016-000000000001', false, 25, 6, 45, 12) u), '(f,25,6,45,12)', 'settings: a manager saves them');
select pg_temp.act_anon();
select pg_temp.act_service();
select is(pg_temp.err($$select * from public.queue_join('q-a', 'Late', 2, null, null)$$), 'QU002|queue_closed|not_accepting', 'join: not accepting');
select pg_temp.act_anon();
select is((select (s.accepting, s.max_party)::text from public.queue_status('q-a') s), '(f,6)', 'status: accepting false, max_party 6');
select is((select e.avg_turn_minutes from public.queue_eta_inputs('q-a') e), 45, 'eta inputs: the saved avg turn');
select pg_temp.act_auth('00000000-0000-0000-0016-0000000000a1');
select lives_ok($$select public.queue_update_settings('a0000000-0000-0000-0016-000000000001', true, 30, 8, 60, 10)$$, 'settings: the owner restores them');
select is((select (select count(*) from public.queue_settings)::int), 1, 'settings: one row per tenant');

-- ================================================================== limits (tenant R)
select pg_temp.act_auth('00000000-0000-0000-0016-0000000000e1');  -- owner of P, not R: forbidden on R
select is(split_part(pg_temp.err($$select public.queue_update_settings('f0000000-0000-0000-0016-000000000007', true, 2, 8, 60, 10)$$), '|', 1), '42501', 'R has no staff here: settings are set as postgres');
select pg_temp.act_pg();
insert into public.queue_settings (tenant_id, max_waiting) values ('f0000000-0000-0000-0016-000000000007', 2);
select pg_temp.act_anon();
select pg_temp.act_service();
select lives_ok($$select * from public.queue_join('q-r', 'R1', 2, null, null)$$, 'max_waiting: the first joins');
select lives_ok($$select * from public.queue_join('q-r', 'R2', 2, null, null)$$, 'max_waiting: the second joins');
select is(pg_temp.err($$select * from public.queue_join('q-r', 'R3', 2, null, null)$$), 'QU003|queue_full|', 'max_waiting: the third is refused (the queue is full)');
select pg_temp.act_anon();
select pg_temp.act_pg();
update public.queue_settings set max_waiting = 200 where tenant_id = 'f0000000-0000-0000-0016-000000000007';
-- 60 online joins in the last hour count, whatever their status; 2 are already there, so 58 more make 60
select count(pg_temp.ins('f0000000-0000-0000-0016-000000000007', 'Gone ' || n, 2, case n % 2 when 0 then 'left' else 'removed' end, 100 + n,
                         now() - interval '30 minutes', now() + interval '3 hours', 'online'))
from generate_series(1, 58) n;
select pg_temp.act_anon();
select pg_temp.act_service();
select is(pg_temp.err($$select * from public.queue_join('q-r', 'Rate', 2, null, null)$$), 'QU004|limit_reached|rate', 'rate: 60 online joins in the hour, left and removed included');
select pg_temp.act_anon();
select pg_temp.act_pg();
update public.queue_entries set joined_at = now() - interval '2 hours', expires_at = now() + interval '1 hour' where tenant_id = 'f0000000-0000-0000-0016-000000000007' and name like 'Gone %' and position < 110;
select pg_temp.act_anon();
select pg_temp.act_service();
select lives_ok($$select * from public.queue_join('q-r', 'Rate', 2, null, null)$$, 'rate: older joins no longer count');
select pg_temp.act_anon();

-- ================================================================== opening hours and the demo tenant
select is((select (s.groups, s.open_now)::text from public.queue_status('q-n') s), '(0,f)', 'status: a tenant with no opening-hours row is not open');
select pg_temp.act_service();
select is(pg_temp.err($$select * from public.queue_join('q-n', 'Ana', 2, null, null)$$), 'QU002|queue_closed|hours', 'join: refused outside every opening-hours row');
select pg_temp.act_anon();
select is((select (s.open_now)::text from public.queue_status('q-d') s), 'true', 'status: a demo tenant can always be joined');
select pg_temp.act_service();
with c as (select * from public.queue_join('q-d', 'Demo Visitor', 2, null, null)) insert into ctx select 'dm', token from c;
select pg_temp.act_anon();
select pg_temp.act_pg();
select is((select expires_at - joined_at from public.queue_entries where id = pg_temp.eid('dm')), interval '30 minutes', 'demo: an entry outside the hours expires 30 minutes after joining');
-- a demo entry inside a row ends at the earlier of the two: tenant D gets a row that ends in 10 minutes (any weekday)
insert into public.opening_hours (tenant_id, weekday, opens_at, closes_at)
select 'dddddddd-0000-0000-0016-000000000005', w, '00:00', '23:59' from generate_series(0, 6) w;
select is(private.qu_service_end('dddddddd-0000-0000-0016-000000000005', now()) is not null, true, 'demo: now is inside the new row (or in its last minute)') where (now() at time zone 'Europe/Bucharest')::time < '23:59';
delete from public.opening_hours where tenant_id = 'dddddddd-0000-0000-0016-000000000005';
-- the demo 30-minute rule: an old entry reads as expired, the next writer persists it
update public.queue_entries set joined_at = now() - interval '31 minutes', expires_at = now() - interval '1 minute' where id = pg_temp.eid('dm');
select pg_temp.act_anon();
select is((select (l.status, l.queue_position)::text from public.queue_live('q-d', pg_temp.tok('dm')) l), '(expired,)', 'demo: after 30 minutes the live page reports the queue has closed');
select is((select (s.groups)::text from public.queue_status('q-d') s), '0', 'demo: expired entries do not fill the queue');

-- ================================================================== lazy expiry: an 18:00-02:00 row (tenant O, UTC)
select pg_temp.act_pg();
select is(private.qu_service_end('0e000000-0000-0000-0016-000000000006', timestamptz '2027-06-16T23:30Z'), timestamptz '2027-06-17T02:00Z', 'service day: 23:30 belongs to the row that ends at 02:00 the next day');
select is(private.qu_service_end('0e000000-0000-0000-0016-000000000006', timestamptz '2027-06-17T01:00Z'), timestamptz '2027-06-17T02:00Z', 'service day: 01:00 still belongs to the evening before');
select is(private.qu_service_end('0e000000-0000-0000-0016-000000000006', timestamptz '2027-06-17T02:00Z'), null, 'service day: 02:00 is closed');
select is(private.qu_service_end('0e000000-0000-0000-0016-000000000006', timestamptz '2027-06-17T10:00Z'), null, 'service day: the morning is closed');
select is(private.qu_service_end('0e000000-0000-0000-0016-000000000006', timestamptz '2027-06-16T17:59Z'), null, 'service day: 17:59 is closed');
select is(private.qu_service_end('0e000000-0000-0000-0016-000000000006', timestamptz '2027-06-16T18:00Z'), timestamptz '2027-06-17T02:00Z', 'service day: 18:00 opens');
-- X joined at 23:30 (row ends 02:00) and it is now past 02:00; Y joined recently in a row that has not ended
select pg_temp.ins('0e000000-0000-0000-0016-000000000006', 'Xavier', 2, 'waiting', 1, now() - interval '3 hours', now() - interval '1 hour', 'online', null, repeat('b', 32));
select pg_temp.ins('0e000000-0000-0000-0016-000000000006', 'Yara', 3, 'waiting', 2, now() - interval '30 minutes', now() + interval '1 hour', 'online', null, repeat('c', 32));
select pg_temp.ins('0e000000-0000-0000-0016-000000000006', 'Cleo', 2, 'called', 3, now() - interval '2 hours', now() - interval '10 minutes', 'door', null, repeat('d', 32));
create temp table before_read as select e.id, e.status, e.updated_at, e.closed_at from public.queue_entries e where e.tenant_id = '0e000000-0000-0000-0016-000000000006';
grant all on before_read to public;
select pg_temp.act_anon();
select is((select (l.status, l.queue_position, l.groups_ahead)::text from public.queue_live('q-o', repeat('b', 32)) l), '(expired,,)', 'expiry: a read after closing reports the waiting entry as expired');
select is((select (l.status)::text from public.queue_live('q-o', repeat('d', 32)) l), 'expired', 'expiry: and a called entry too');
select is((select (l.status, l.queue_position, l.groups_ahead)::text from public.queue_live('q-o', repeat('c', 32)) l), '(waiting,1,0)', 'expiry: the live entry is first (the expired one is not ahead of it)');
select is((select (s.groups)::text from public.queue_status('q-o') s), '1', 'expiry: status counts one group');
select is((select count(*)::int from public.queue_screen('q-o')), 1, 'expiry: the screen shows one group');
select is((select jsonb_array_length(e.entries) from public.queue_eta_inputs('q-o') e), 1, 'expiry: the estimate inputs hold one entry');
select pg_temp.act_auth('00000000-0000-0000-0016-0000000000d1');
select is((select count(*)::int from public.queue_staff_list('0e000000-0000-0000-0016-000000000006')), 1, 'expiry: the staff list shows one entry');
select pg_temp.act_pg();
select is((select count(*)::int from public.queue_entries e join before_read b using (id) where e.status is distinct from b.status or e.updated_at is distinct from b.updated_at or e.closed_at is distinct from b.closed_at), 0, 'expiry: the reads wrote nothing (status, updated_at and closed_at are unchanged)');
select is((select count(*)::int from public.queue_events where tenant_id = '0e000000-0000-0000-0016-000000000006'), 0, 'expiry: and no event');
select is((select count(*)::int from public.queue_entries where tenant_id = '0e000000-0000-0000-0016-000000000006' and status = 'expired'), 0, 'expiry: nothing is persisted by a read');
-- the next writer persists it
select pg_temp.act_auth('00000000-0000-0000-0016-0000000000d1');
select is((select r.status from public.queue_call('0e000000-0000-0000-0016-000000000006', (select id from public.queue_entries where name = 'Yara')) r), 'called', 'expiry: a writer (call) works on the live entry');
select pg_temp.act_pg();
select is((select string_agg(e.name || ':' || e.status, ',' order by e.name) from public.queue_entries e where e.tenant_id = '0e000000-0000-0000-0016-000000000006'), 'Cleo:expired,Xavier:expired,Yara:called', 'expiry: the writer persisted both expiries');
select is((select count(*)::int from public.queue_entries e join before_read b using (id) where e.status = 'expired' and e.closed_at = e.expires_at), 2, 'expiry: closed_at is the moment it expired');
select is((select string_agg(distinct actor || ':' || action, ',') from public.queue_events where tenant_id = '0e000000-0000-0000-0016-000000000006' and action = 'expired'), 'system:expired', 'expiry: recorded as a system event');
select pg_temp.act_anon();
select is((select (l.status)::text from public.queue_live('q-o', repeat('b', 32)) l), 'expired', 'expiry: the live page says expired from now on');
select pg_temp.act_service();
select is((select public.queue_leave('q-o', repeat('b', 32))), 'expired', 'expiry: leaving an expired entry answers expired');
select pg_temp.act_anon();
-- Q-O is open 18:00-02:00 UTC, so the real clock decides: closed (QU002) or a successful join, never another error.
select pg_temp.act_service();
select is(pg_temp.err($$select * from public.queue_join('q-o', 'Late', 2, null, null)$$) ~ '^(ok$|QU002\|queue_closed\|)', true, 'join: O is closed or open depending on the clock, never another error') where true;
select pg_temp.act_anon();

-- ================================================================== free_at: the semantics of apps/web/lib/domain/queue/cases.ts
-- parity: free tables are free now (null)
-- parity: occupied tables free at opened_at + avg_turn_minutes (the app clamps to now + 5 minutes)
-- parity: reservation-driven free_at: a free table booked within avg_turn is returned at the reservation's ends_at
select pg_temp.act_pg();
insert into public.queue_settings (tenant_id, avg_turn_minutes) values ('c0000000-0000-0000-0016-000000000008', 60);
insert into public.orders (tenant_id, table_id, guest_count, opened_by, opened_at) values
  ('c0000000-0000-0000-0016-000000000008', 'c0000000-0000-0000-0016-0000000000d2', 2, '00000000-0000-0000-0016-0000000000e1', now() - interval '20 minutes'),
  ('c0000000-0000-0000-0016-000000000008', 'c0000000-0000-0000-0016-0000000000d5', 2, '00000000-0000-0000-0016-0000000000e1', now() - interval '90 minutes');
create function pg_temp.res(p_table uuid, p_in interval, p_status text) returns void language sql as $$
  insert into public.reservations (tenant_id, starts_at, ends_at, party, name, phone, email, notify_channel, status, table_id, source, manage_token_hash)
  values ('c0000000-0000-0000-0016-000000000008', now() + p_in, now() + p_in + interval '2 hours', 2, 'Res', '+40722000011', 'r@example.com', 'email', p_status, p_table, 'staff', extensions.digest(gen_random_uuid()::text, 'sha256'));
$$;
-- P3: booked in 40 minutes; P4: booked in 90 minutes (outside avg_turn); P5: order opened 90 minutes ago and a booking in 30
select pg_temp.res('c0000000-0000-0000-0016-0000000000d3', interval '40 minutes', 'booked');
select pg_temp.res('c0000000-0000-0000-0016-0000000000d4', interval '90 minutes', 'booked');
select pg_temp.res('c0000000-0000-0000-0016-0000000000d5', interval '30 minutes', 'booked');
select pg_temp.res('c0000000-0000-0000-0016-0000000000d1', interval '30 minutes', 'cancelled');
select pg_temp.act_anon();
create temp table p_inputs as select e.* from public.queue_eta_inputs('q-p') e;
grant all on p_inputs to public;
-- tables are ordered by capacity, then id: P1 (2), P2 (2), P3 (4), P4 (4), P5 (6)
select is((select (t->>'free_at') is null from p_inputs, jsonb_array_elements(tables) with ordinality x(t, i) where i = 1), true, 'free_at: P1 (a cancelled booking in 30 minutes does not count) is free now: null');
select is((select ((t->>'free_at')::timestamptz - now()) from p_inputs, jsonb_array_elements(tables) with ordinality x(t, i) where i = 2), interval '40 minutes', 'free_at: P2, an order opened 20 minutes ago with avg_turn 60, frees in 40 minutes');
select is((select ((t->>'free_at')::timestamptz - now()) from p_inputs, jsonb_array_elements(tables) with ordinality x(t, i) where i = 3), interval '160 minutes', 'free_at: P3, free but booked in 40 minutes (for 2 hours), is the reservation''s ends_at');
select is((select (t->>'free_at') is null from p_inputs, jsonb_array_elements(tables) with ordinality x(t, i) where i = 4), true, 'free_at: P4, booked in 90 minutes (beyond avg_turn), is free now');
select is((select ((t->>'free_at')::timestamptz - now()) from p_inputs, jsonb_array_elements(tables) with ordinality x(t, i) where i = 5), interval '150 minutes', 'free_at: P5, an overdue order (opened 90 minutes ago) and a booking in 30 minutes: the later instant, the booking''s ends_at');
-- parity: seat mark: a table a queue Seat filled within avg_turn (no order closed since) frees at closed_at + avg_turn
select is((select (e.avg_turn_minutes)::text from p_inputs e), '60', 'free_at: the avg turn is returned for the app''s clamp');

-- ================================================================== Realtime on tenant:<id>:queue
select pg_temp.act_pg();
select is((select count(*)::int from realtime.messages where topic = 'tenant:a0000000-0000-0000-0016-000000000001:queue' and private), (select count(*)::int from realtime.messages where topic = 'tenant:a0000000-0000-0000-0016-000000000001:queue'), 'realtime: every queue message is private');
select is((select count(*)::int from realtime.messages where topic = 'tenant:a0000000-0000-0000-0016-000000000001:queue' and (payload ?| array['name', 'phone', 'token', 'subscription', 'endpoint', 'reason'])), 0, 'realtime: payloads never carry a name, phone, token, subscription or reason');
select is((select array(select jsonb_object_keys(payload) order by 1)::text from realtime.messages where topic = 'tenant:a0000000-0000-0000-0016-000000000001:queue' limit 1), '{action,id,status,table_id}', 'realtime: ids and status only');
select is((select array_agg(distinct payload->>'action' order by payload->>'action')::text from realtime.messages where topic = 'tenant:a0000000-0000-0000-0016-000000000001:queue'), '{called,joined,left,moved,no_show,removed,seated}', 'realtime: every writer broadcast its action');
select realtime.send('{}'::jsonb, 'queue', 'tenant:e0000000-0000-0000-0016-000000000003:queue', true);
select realtime.send('{}'::jsonb, 'queue', 'tenant:b0000000-0000-0000-0016-000000000002:queue', true);
select pg_temp.act_auth('00000000-0000-0000-0016-0000000000a4');
select set_config('realtime.topic', 'tenant:a0000000-0000-0000-0016-000000000001:queue', true);
select cmp_ok((select count(*)::int from realtime.messages where extension = 'broadcast'), '>', 0, 'realtime: a waiter of A reads the :queue channel');
select pg_temp.act_auth('00000000-0000-0000-0016-0000000000a3');
select cmp_ok((select count(*)::int from realtime.messages where extension = 'broadcast'), '>', 0, 'realtime: so does a host');
select pg_temp.act_auth('00000000-0000-0000-0016-0000000000b1');
select is((select count(*)::int from realtime.messages), 0, 'realtime: B''s owner cannot read A''s channel');
select set_config('realtime.topic', 'tenant:b0000000-0000-0000-0016-000000000002:queue', true);
select cmp_ok((select count(*)::int from realtime.messages), '>', 0, 'realtime: but reads their own');
select pg_temp.act_auth('00000000-0000-0000-0016-0000000000c1');
select set_config('realtime.topic', 'tenant:e0000000-0000-0000-0016-000000000003:queue', true);
select is((select count(*)::int from realtime.messages), 0, 'realtime: a Menu-plan member reads nothing (no feature)');
select pg_temp.act_anon();
select set_config('realtime.topic', 'tenant:a0000000-0000-0000-0016-000000000001:queue', true);
select is((select count(*)::int from realtime.messages), 0, 'realtime: anon reads nothing');
select pg_temp.act_auth('00000000-0000-0000-0016-0000000000a4');
select set_config('realtime.topic', 'tenant:a0000000-0000-0000-0016-000000000001:queue:extra', true);
select is((select count(*)::int from realtime.messages), 0, 'realtime: a topic with a suffix reads nothing');
select is(split_part(pg_temp.err($$insert into realtime.messages (topic, extension, payload, event, private) values ('tenant:a0000000-0000-0000-0016-000000000001:queue', 'broadcast', '{}', 'x', true)$$), '|', 1), '42501', 'realtime: clients cannot publish');
select pg_temp.act_pg();
select is((select count(*)::int from pg_policies where schemaname = 'realtime' and tablename = 'messages' and policyname = 'tenant_channel_read' and qual like '%:orders$%' and qual like '%:plan$%' and qual like '%:reservations$%' and qual like '%:queue$%'), 1, 'realtime: the one channel policy still lists orders, plan, reservations and queue');

-- ================================================================== lock order and Seat
select is((select position('private.qu_lock' in d) < position('private.res_lock' in d) and position('private.res_lock' in d) < position('public.pos_open_order' in d)
           from (select pg_get_functiondef('public.queue_seat(uuid,uuid,uuid)'::regprocedure) d) x), true, 'lock order: queue_seat takes the queue lock, then the reservations lock, then opens the order (counter lock)');
select is((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'reservation\_%' and pg_get_functiondef(p.oid) like '%qu_lock%'), 0, 'lock order: no spec 004 writer takes the queue lock (so there is no cycle)');
select is((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'queue\_%' and p.proname <> 'queue_seat' and pg_get_functiondef(p.oid) like '%res_lock%'), 0, 'lock order: only queue_seat takes the reservations lock');
select is((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('queue_join', 'queue_leave', 'queue_subscribe_push', 'queue_add_walk_in', 'queue_call', 'queue_seat', 'queue_no_show', 'queue_remove', 'queue_move', 'queue_update_settings')
           and (pg_get_functiondef(p.oid) like '%private.qu_lock%' or pg_get_functiondef(p.oid) like '%private.qu_join%')), 10, 'every writer takes the queue lock (directly or through private.qu_join)');
select is((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'queue\_%' and p.provolatile = 's' and pg_get_functiondef(p.oid) ~ '(qu_lock|insert into|update public|delete from)'), 0, 'readers never take a lock nor write');

-- ================================================================== constraints (direct SQL as postgres)
select is(split_part(pg_temp.err($$insert into public.notifications (tenant_id, channel, recipient, template) values ('a0000000-0000-0000-0016-000000000001', 'email', 'a@example.com', 'reservation_confirmed')$$), '|', 1), '23514', 'notifications: a row with no subject is refused');
select is(split_part(pg_temp.err(format($f$insert into public.notifications (tenant_id, queue_entry_id, reservation_id, channel, recipient, template) values ('a0000000-0000-0000-0016-000000000001', %L, (select id from public.reservations limit 1), 'push', 'push', 'queue_called')$f$, pg_temp.eid('g3'))), '|', 1), '23514', 'notifications: a row with two subjects is refused');
select is(split_part(pg_temp.err(format($f$insert into public.notifications (tenant_id, queue_entry_id, channel, recipient, template) values ('a0000000-0000-0000-0016-000000000001', %L, 'push', 'https://fcm.googleapis.com/x', 'queue_called')$f$, pg_temp.eid('g3'))), '|', 1), '23514', 'notifications: a queue row cannot carry an address');
select is(split_part(pg_temp.err(format($f$insert into public.notifications (tenant_id, queue_entry_id, channel, recipient, template) values ('a0000000-0000-0000-0016-000000000001', %L, 'email', 'a@example.com', 'queue_called')$f$, pg_temp.eid('g3'))), '|', 1), '23514', 'notifications: a queue row is a push row');
select is(split_part(pg_temp.err(format($f$insert into public.notifications (tenant_id, queue_entry_id, channel, recipient, template) values ('b0000000-0000-0000-0016-000000000002', %L, 'push', 'push', 'queue_called')$f$, pg_temp.eid('g3'))), '|', 1), '23503', 'notifications: a queue entry of another tenant is refused (composite key)');
select is(split_part(pg_temp.err($$insert into public.queue_entries (tenant_id, name, party, source, status, position, expires_at) values ('a0000000-0000-0000-0016-000000000001', 'x', 1, 'online', 'seated', 99, now() + interval '1 day')$$), '|', 1), '23514', 'entries: seated needs a table and an end time');
select is(split_part(pg_temp.err($$insert into public.queue_entries (tenant_id, name, party, source, status, position, expires_at) values ('a0000000-0000-0000-0016-000000000001', 'x', 1, 'online', 'called', 99, now() + interval '1 day')$$), '|', 1), '23514', 'entries: called needs called_at');
select is(split_part(pg_temp.err($$insert into public.queue_entries (tenant_id, name, party, source, status, position, expires_at, table_id, closed_at) values ('a0000000-0000-0000-0016-000000000001', 'x', 1, 'online', 'seated', 99, now() + interval '1 day', 'b0000000-0000-0000-0016-0000000000d1', now())$$), '|', 1), '23503', 'entries: a table of another tenant is refused (composite key)');
select is(split_part(pg_temp.err($$insert into public.queue_entries (tenant_id, name, party, source, position, expires_at, area_id) values ('a0000000-0000-0000-0016-000000000001', 'x', 1, 'online', 99, now() + interval '1 day', 'b0000000-0000-0000-0016-0000000000a1')$$), '|', 1), '23503', 'entries: an area of another tenant is refused');
select is(split_part(pg_temp.err($$insert into public.queue_entries (tenant_id, name, party, source, position, expires_at) values ('a0000000-0000-0000-0016-000000000001', ' x', 1, 'online', 99, now() + interval '1 day')$$), '|', 1), '23514', 'entries: an untrimmed name is refused');
select is(split_part(pg_temp.err($$insert into public.queue_entries (tenant_id, name, party, source, position, expires_at, joined_at) values ('a0000000-0000-0000-0016-000000000001', 'x', 1, 'online', 99, now(), now())$$), '|', 1), '23514', 'entries: expires_at is after joined_at');
select is(split_part(pg_temp.err(format($f$insert into public.queue_entry_secrets (entry_id, tenant_id, access_token_hash, push_subscription) values (%L, 'a0000000-0000-0000-0016-000000000001', extensions.digest('z', 'sha256'), '{}')$f$, gen_random_uuid())), '|', 1), '23503', 'secrets: a secret needs its entry');
-- the phone index: two active entries on one phone
select pg_temp.ins('b0000000-0000-0000-0016-000000000002', 'P1', 1, 'waiting', 1, now(), now() + interval '1 day', 'online', '+40721000777');
select is(split_part(pg_temp.err($$select pg_temp.ins('b0000000-0000-0000-0016-000000000002', 'P2', 1, 'waiting', 2, now(), now() + interval '1 day', 'online', '+40721000777')$$), '|', 1), '23505', 'entries: the phone index refuses a second active entry on the same phone');
select lives_ok($$select pg_temp.ins('b0000000-0000-0000-0016-000000000002', 'P3', 1, 'left', 3, now(), now() + interval '1 day', 'online', '+40721000777')$$, 'entries: a closed entry does not hold the phone');

-- ================================================================== admin: a tenant with queue rows is not empty
insert into public.tenants (id, slug, name, plan_code) values ('2e000000-0000-0000-0016-00000000000a', 'q-z', 'Queue Z', 'full');
select is(private.tenant_has_rows('2e000000-0000-0000-0016-00000000000a'), false, 'tenant_has_rows: a tenant with no rows is empty');
insert into public.queue_settings (tenant_id) values ('2e000000-0000-0000-0016-00000000000a');
select is(private.tenant_has_rows('2e000000-0000-0000-0016-00000000000a'), true, 'tenant_has_rows: a tenant whose only row is queue data is not empty');

-- ================================================================== demo: seed and reset
select pg_temp.act_pg();
-- a demo tenant without a floor: reset clears everything
select pg_temp.ins('dddddddd-0000-0000-0016-000000000009', 'Visitor', 2, 'waiting', 1, now(), now() + interval '30 minutes', 'online', '+40721000888', repeat('e', 32));
insert into public.queue_events (tenant_id, entry_id, actor, action) select tenant_id, id, 'guest', 'joined' from public.queue_entries where tenant_id = 'dddddddd-0000-0000-0016-000000000009';
insert into public.queue_settings (tenant_id, max_waiting) values ('dddddddd-0000-0000-0016-000000000009', 3);
update public.queue_entry_secrets set push_subscription = '{"endpoint": "https://fcm.googleapis.com/x"}' where tenant_id = 'dddddddd-0000-0000-0016-000000000009';
insert into public.notifications (tenant_id, queue_entry_id, channel, recipient, template) select tenant_id, id, 'push', 'push', 'queue_called' from public.queue_entries where tenant_id = 'dddddddd-0000-0000-0016-000000000009';
select lives_ok($$select private.reset_demo_tenant('dddddddd-0000-0000-0016-000000000009')$$, 'reset: runs on a demo tenant with a queue');
select is((select (select count(*) from public.queue_entries where tenant_id = 'dddddddd-0000-0000-0016-000000000009')::int + (select count(*) from public.queue_events where tenant_id = 'dddddddd-0000-0000-0016-000000000009')::int
                 + (select count(*) from public.queue_entry_secrets where tenant_id = 'dddddddd-0000-0000-0016-000000000009')::int + (select count(*) from public.notifications where tenant_id = 'dddddddd-0000-0000-0016-000000000009')::int), 0, 'reset: entries, events, secrets (with their subscriptions) and queue notifications are deleted');
select is((select max_waiting from public.queue_settings where tenant_id = 'dddddddd-0000-0000-0016-000000000009'), 30, 'reset: the settings are back to the defaults');
select is(split_part(pg_temp.err($$select private.seed_demo_queue('a0000000-0000-0000-0016-000000000001')$$), '|', 1), 'PL004', 'seed: refuses a tenant that is not a demo');
-- the seeded bistro
select is((select count(*)::int from public.queue_entries where tenant_id = '10000000-0000-0000-0000-000000000001'), 5, 'seed: bistro has five groups');
select is((select string_agg(distinct source, ',' order by source) from public.queue_entries where tenant_id = '10000000-0000-0000-0000-000000000001'), 'door,online', 'seed: online and at the door');
select is((select count(*)::int from public.queue_entries where tenant_id = '10000000-0000-0000-0000-000000000001' and status = 'called'), 1, 'seed: one is called');
select is((select count(*)::int from public.queue_entries where tenant_id = '10000000-0000-0000-0000-000000000001' and status = 'waiting'), 4, 'seed: four are waiting');
select is((select d.label from public.queue_entries q join public.dining_tables d on d.id = q.table_id where q.tenant_id = '10000000-0000-0000-0000-000000000001' and q.status = 'called'), 'S3', 'seed: the called group intends a free table');
select is((select count(*)::int from public.queue_entry_secrets where tenant_id = '10000000-0000-0000-0000-000000000001'), 5, 'seed: each entry has a secrets row');
select is((select count(*)::int from public.queue_entries where tenant_id = '10000000-0000-0000-0000-000000000001' and phone !~ '^\+40721000[0-9]{3}$'), 0, 'seed: only fictional phone numbers');
select is((select count(*)::int from public.queue_entries q where q.tenant_id = '10000000-0000-0000-0000-000000000001' and q.expires_at <= now() + interval '1 hour'), 0, 'seed: the groups stay in the queue for a while');
select is((select count(*)::int from public.queue_entries q where q.tenant_id = '10000000-0000-0000-0000-000000000001' and not exists (select 1 from public.queue_events e where e.entry_id = q.id)), 0, 'seed: every entry has an event');
-- dirty the bistro, then reset
update public.queue_entries set status = 'seated', table_id = (select id from public.dining_tables where tenant_id = '10000000-0000-0000-0000-000000000001' and label = 'S5'), closed_at = now() where tenant_id = '10000000-0000-0000-0000-000000000001' and name = 'Radu Ilie';
update public.queue_entry_secrets set push_subscription = '{"endpoint": "https://fcm.googleapis.com/x"}' where tenant_id = '10000000-0000-0000-0000-000000000001';
select pg_temp.ins('10000000-0000-0000-0000-000000000001', 'Stray', 2, 'waiting', 50, now(), now() + interval '30 minutes', 'online', '+40721009999');
insert into public.queue_settings (tenant_id, accepting) values ('10000000-0000-0000-0000-000000000001', false) on conflict (tenant_id) do update set accepting = false, max_waiting = 3;
select lives_ok($$select private.reset_demo_tenant('10000000-0000-0000-0000-000000000001')$$, 'reset: runs on the bistro');
select is((select (count(*), count(*) filter (where status = 'called'), count(*) filter (where name = 'Stray'))::text from public.queue_entries where tenant_id = '10000000-0000-0000-0000-000000000001'), '(5,1,0)', 'reset: the five groups are re-seeded and a stray entry is gone');
select is((select count(*)::int from public.queue_entry_secrets where tenant_id = '10000000-0000-0000-0000-000000000001' and push_subscription is not null), 0, 'reset: no subscription survives');
select is((select (accepting, max_waiting)::text from public.queue_settings where tenant_id = '10000000-0000-0000-0000-000000000001'), '(t,30)', 'reset: the settings are restored');
select lives_ok($$select private.seed_demo_queue('10000000-0000-0000-0000-000000000001')$$, 'seed: a second run is harmless');
select is((select count(*)::int from public.queue_entries where tenant_id = '10000000-0000-0000-0000-000000000001'), 5, 'seed: and adds nothing');
select is(has_function_privilege('authenticated', 'private.seed_demo_queue(uuid)', 'execute') or has_function_privilege('anon', 'private.seed_demo_queue(uuid)', 'execute'), false, 'seed: not executable by clients');
-- the demo is usable by a visitor: the seeded queue shows on the public screen (first words only, no phone)
select pg_temp.act_anon();
select is((select count(*)::int from public.queue_screen('bistro')), 5, 'demo: the entrance screen shows the called group and the four waiting');
select is((select string_agg(s.first_name, ',' order by s.kind, s.queue_position) from public.queue_screen('bistro') s), 'Radu,Andreea,Cristian,Bianca,Matei', 'demo: first names only');

select * from finish();
rollback;
