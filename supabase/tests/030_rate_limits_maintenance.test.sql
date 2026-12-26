-- Spec 007 (phase 11), part 007a: the rate-limit store (public.rate_limit_take, service role only), the private tables
-- with no client grant, private.prune_expired_data, and pos_open_order with a client key (the offline replay).
begin;
select no_plan();

-- ================================================================== fixtures (as postgres)
insert into auth.users (id, instance_id, aud, role, email) values
  ('00000000-0000-0000-0030-0000000000a1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'owner-a@rl.local'),
  ('00000000-0000-0000-0030-0000000000a2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'waiter-a@rl.local'),
  ('00000000-0000-0000-0030-0000000000a3', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'host-a@rl.local'),
  ('00000000-0000-0000-0030-0000000000b1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'owner-b@rl.local');
insert into public.tenants (id, slug, name, plan_code) values
  ('a0000000-0000-0000-0030-000000000001', 'rl-a', 'Limits A', 'full'),
  ('b0000000-0000-0000-0030-000000000002', 'rl-b', 'Limits B', 'full'),
  ('c0000000-0000-0000-0030-000000000003', 'rl-c', 'Limits C', 'full');
insert into public.tenant_members (tenant_id, user_id, role) values
  ('a0000000-0000-0000-0030-000000000001', '00000000-0000-0000-0030-0000000000a1', 'owner'),
  ('a0000000-0000-0000-0030-000000000001', '00000000-0000-0000-0030-0000000000a2', 'waiter'),
  ('a0000000-0000-0000-0030-000000000001', '00000000-0000-0000-0030-0000000000a3', 'host'),
  ('b0000000-0000-0000-0030-000000000002', '00000000-0000-0000-0030-0000000000b1', 'owner');
insert into public.areas (id, tenant_id, name) values
  ('a0000000-0000-0000-0030-0000000000a1', 'a0000000-0000-0000-0030-000000000001', 'Hall A'),
  ('b0000000-0000-0000-0030-0000000000a1', 'b0000000-0000-0000-0030-000000000002', 'Hall B');
insert into public.dining_tables (id, tenant_id, area_id, label, seats) values
  ('a0000000-0000-0000-0030-0000000000d1', 'a0000000-0000-0000-0030-000000000001', 'a0000000-0000-0000-0030-0000000000a1', 'T1', 4),
  ('a0000000-0000-0000-0030-0000000000d2', 'a0000000-0000-0000-0030-000000000001', 'a0000000-0000-0000-0030-0000000000a1', 'T2', 4),
  ('a0000000-0000-0000-0030-0000000000d3', 'a0000000-0000-0000-0030-000000000001', 'a0000000-0000-0000-0030-0000000000a1', 'T3', 4),
  ('a0000000-0000-0000-0030-0000000000d4', 'a0000000-0000-0000-0030-000000000001', 'a0000000-0000-0000-0030-0000000000a1', 'T4', 4),
  ('b0000000-0000-0000-0030-0000000000d1', 'b0000000-0000-0000-0030-000000000002', 'b0000000-0000-0000-0030-0000000000a1', 'T1', 4);

create function pg_temp.act_auth(p_uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true),
         set_config('role', 'authenticated', true);
$$;
create function pg_temp.act_anon() returns void language sql as $$
  select set_config('request.jwt.claims', '', true), set_config('role', 'anon', true);
$$;
create function pg_temp.act_service() returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true), set_config('role', 'service_role', true);
$$;
create function pg_temp.act_pg() returns void language sql as $$
  select set_config('role', 'postgres', true), set_config('request.jwt.claims', '', true);
$$;
create function pg_temp.err(p_sql text) returns text language plpgsql as $$
declare s text; m text; d text;
begin
  execute p_sql;
  return 'ok';
exception when others then
  get stacked diagnostics s = returned_sqlstate, m = message_text, d = pg_exception_detail;
  return s || '|' || m || '|' || d;
end $$;
-- a 32-byte key from a label
create function pg_temp.key(p text) returns bytea language sql as $$ select extensions.digest(p, 'sha256'); $$;
-- one attempt as service_role, as 'allowed/retry'
create function pg_temp.take(p_bucket text, p_key text, p_limit int, p_window int) returns text language sql security definer as $$
  select allowed::text || '/' || retry_after_seconds from public.rate_limit_take(p_bucket, pg_temp.key(p_key), p_limit, p_window);
$$;
create temp table ctx (k text primary key, v text);
grant all on ctx to public;

-- ================================================================== rate_limit_take: grants
select is(has_function_privilege('service_role', 'public.rate_limit_take(text,bytea,integer,integer)', 'execute'), true, 'grants: service_role can execute rate_limit_take');
select is(has_function_privilege('anon', 'public.rate_limit_take(text,bytea,integer,integer)', 'execute'), false, 'grants: anon cannot');
select is(has_function_privilege('authenticated', 'public.rate_limit_take(text,bytea,integer,integer)', 'execute'), false, 'grants: authenticated cannot');
select is(has_function_privilege('public', 'public.rate_limit_take(text,bytea,integer,integer)', 'execute'), false, 'grants: public cannot');
select pg_temp.act_anon();
select is(split_part(pg_temp.err($$select * from public.rate_limit_take('b', extensions.digest('k', 'sha256'), 5, 60)$$), '|', 1), '42501', 'anon: refused (a client could fill a victim''s bucket)');
select pg_temp.act_auth('00000000-0000-0000-0030-0000000000a1');
select is(split_part(pg_temp.err($$select * from public.rate_limit_take('b', extensions.digest('k', 'sha256'), 5, 60)$$), '|', 1), '42501', 'authenticated: refused');
select pg_temp.act_pg();
select is((select count(*)::int from private.rate_limits), 0, 'refused calls counted nothing');

-- ================================================================== rate_limit_take: the window
select pg_temp.act_service();
select is(pg_temp.take('book-ip', '198.51.100.7', 3, 3600), 'true/0', 'take: the 1st attempt is allowed');
select is(pg_temp.take('book-ip', '198.51.100.7', 3, 3600), 'true/0', 'take: the 2nd');
select is(pg_temp.take('book-ip', '198.51.100.7', 3, 3600), 'true/0', 'take: the 3rd is the last allowed (up to the limit)');
select ok(pg_temp.take('book-ip', '198.51.100.7', 3, 3600) ~ '^false/[0-9]+$', 'take: the 4th is refused with the seconds left');
select ok(pg_temp.take('book-ip', '198.51.100.7', 3, 3600) ~ '^false/', 'take: and the 5th (refused attempts count too)');
select pg_temp.act_pg();
select is((select hits from private.rate_limits where bucket = 'book-ip' and key_hash = pg_temp.key('198.51.100.7')), 5, 'take: hits counts every attempt');
select is((select (split_part(pg_temp.take('book-ip', '198.51.100.7', 3, 3600), '/', 2))::int
           = greatest(1, ceil(extract(epoch from (select window_end from private.rate_limits where bucket = 'book-ip' and key_hash = pg_temp.key('198.51.100.7') order by window_start desc limit 1) - now()))::int)), true,
  'take: the seconds left are the time to the end of the window');
select is((select retry from (select (split_part(pg_temp.take('book-ip', '198.51.100.7', 3, 3600), '/', 2))::int as retry) x) between 1 and 3600, true, 'take: and between 1 and the window length');
-- fixed window boundaries
select is((select window_start from private.rate_limits where bucket = 'book-ip' and key_hash = pg_temp.key('198.51.100.7')),
  to_timestamp(floor(extract(epoch from now()) / 3600) * 3600), 'window_start is the fixed-window boundary: floor(epoch / window) * window');
select is((select window_end - window_start from private.rate_limits where bucket = 'book-ip' and key_hash = pg_temp.key('198.51.100.7')), interval '1 hour', 'window_end is the start plus the window');
select pg_temp.take('w15', 'x', 10, 900);
select is((select window_start from private.rate_limits where bucket = 'w15'), to_timestamp(floor(extract(epoch from now()) / 900) * 900), 'a 15-minute window starts on a quarter hour');
select is((select extract(epoch from window_start)::bigint % 900 from private.rate_limits where bucket = 'w15'), 0::bigint, 'and is a multiple of 900 seconds');
-- a new window starts at 0: an earlier window's row (full) does not count in the current one
insert into private.rate_limits (bucket, key_hash, window_start, window_end, hits)
values ('prev', pg_temp.key('k'), to_timestamp(floor(extract(epoch from now()) / 60) * 60) - interval '60 seconds',
        to_timestamp(floor(extract(epoch from now()) / 60) * 60), 99);
select pg_temp.act_service();
select is(pg_temp.take('prev', 'k', 2, 60), 'true/0', 'a new window starts at 0 (the previous window was full)');
select pg_temp.act_pg();
select is((select count(*)::int from private.rate_limits where bucket = 'prev'), 2, 'and is a new row');
select is((select hits from private.rate_limits where bucket = 'prev' and window_start = to_timestamp(floor(extract(epoch from now()) / 60) * 60)), 1, 'with hits = 1');
-- independence
select pg_temp.act_service();
select is(pg_temp.take('book-ip', '198.51.100.8', 3, 3600), 'true/0', 'independent: another key has its own count');
select is(pg_temp.take('signin-ip', '198.51.100.7', 3, 3600), 'true/0', 'independent: another bucket has its own count');
select pg_temp.take('ind', 'a', 1, 60);
select ok(pg_temp.take('ind', 'a', 1, 60) like 'false/%', 'independent: setup, key a is over its limit of 1');
select is(pg_temp.take('ind', 'b', 1, 60), 'true/0', 'independent: key b in the same bucket is not');
-- concurrency of the counter is the upsert: a count of N calls is exactly N
select pg_temp.act_pg();
select is((select count(*)::int from private.rate_limits where bucket = 'ind'), 2, 'one row per bucket, key and window');
select pg_temp.act_service();
-- invalid input
select is(split_part(pg_temp.err($$select * from public.rate_limit_take('b', '\x0102'::bytea, 5, 60)$$), '|', 1), '22023', 'a key of 2 bytes is refused');
select is(split_part(pg_temp.err($$select * from public.rate_limit_take('b', extensions.gen_random_bytes(31), 5, 60)$$), '|', 1), '22023', 'a key of 31 bytes is refused');
select is(split_part(pg_temp.err($$select * from public.rate_limit_take('b', extensions.gen_random_bytes(33), 5, 60)$$), '|', 1), '22023', 'a key of 33 bytes is refused');
select is(split_part(pg_temp.err($$select * from public.rate_limit_take('b', null, 5, 60)$$), '|', 1), '22023', 'a null key is refused');
select is(split_part(pg_temp.err($$select * from public.rate_limit_take(null, extensions.digest('k', 'sha256'), 5, 60)$$), '|', 1), '22023', 'a null bucket is refused');
select is(split_part(pg_temp.err($$select * from public.rate_limit_take('', extensions.digest('k', 'sha256'), 5, 60)$$), '|', 1), '22023', 'an empty bucket is refused');
select is(split_part(pg_temp.err($$select * from public.rate_limit_take('b', extensions.digest('k', 'sha256'), 0, 60)$$), '|', 1), '22023', 'a limit of 0 is refused');
select is(split_part(pg_temp.err($$select * from public.rate_limit_take('b', extensions.digest('k', 'sha256'), 5, 0)$$), '|', 1), '22023', 'a window of 0 is refused');
select is(split_part(pg_temp.err($$select * from public.rate_limit_take('b', extensions.digest('k', 'sha256'), 5, 86401)$$), '|', 1), '22023', 'a window over a day is refused');
select pg_temp.act_pg();
select is((select count(*)::int from private.rate_limits where bucket = 'b'), 0, 'refused input counted nothing');
select throws_ok($$insert into private.rate_limits values ('b', '\x0102', now(), now() + interval '1 minute', 1)$$, '23514', null, 'the table itself refuses a key that is not 32 bytes');

-- ================================================================== private.rate_limits and maintenance_runs: no client grants
select is((select count(*)::int from unnest(array['private.rate_limits', 'private.maintenance_runs']) t, unnest(array['anon', 'authenticated', 'service_role', 'public']) r,
           unnest(array['select', 'insert', 'update', 'delete', 'truncate', 'references', 'trigger']) p where has_table_privilege(r, t, p)), 0,
  'private.rate_limits and private.maintenance_runs: no privilege for anon, authenticated, service_role or public');
select is((select count(*)::int from pg_class c where c.oid in ('private.rate_limits'::regclass, 'private.maintenance_runs'::regclass) and c.relrowsecurity), 2, 'both have RLS enabled (and no policy)');
select is((select count(*)::int from pg_policies where schemaname = 'private' and tablename in ('rate_limits', 'maintenance_runs')), 0, 'and no policy');
select pg_temp.act_service();
select is(split_part(pg_temp.err($$select * from private.rate_limits$$), '|', 1), '42501', 'service_role cannot read the counters (only the function can)');
select is(split_part(pg_temp.err($$select * from private.maintenance_runs$$), '|', 1), '42501', 'service_role cannot read the run log');
select pg_temp.act_auth('00000000-0000-0000-0030-0000000000a1');
select is(split_part(pg_temp.err($$select * from private.maintenance_runs$$), '|', 1), '42501', 'authenticated cannot read the run log');
select pg_temp.act_pg();
select throws_ok($$insert into private.maintenance_runs (job, started_at, finished_at, counts) values ('x', now(), now(), '[]')$$, '23514', null, 'a run''s counts must be an object');

-- ================================================================== prune_expired_data
select private.prune_expired_data();   -- flush anything old that is already there
insert into private.rate_limits (bucket, key_hash, window_start, window_end, hits) values
  ('pr', pg_temp.key('old'), now() - interval '26 hours', now() - interval '25 hours', 3),
  ('pr', pg_temp.key('old2'), now() - interval '26 hours', now() - interval '24 hours 1 second', 3),
  ('pr', pg_temp.key('edge'), now() - interval '24 hours', now() - interval '23 hours', 3),
  ('pr', pg_temp.key('fresh'), now() - interval '1 hour', now(), 3);
insert into private.manage_sessions (user_id, tenant_id, session_id, issued_at, last_seen_at, revoked_at) values
  ('00000000-0000-0000-0030-0000000000a1', 'a0000000-0000-0000-0030-000000000001', gen_random_uuid(), now() - interval '2 days', now() - interval '25 hours', null),
  ('00000000-0000-0000-0030-0000000000a1', 'a0000000-0000-0000-0030-000000000001', gen_random_uuid(), now() - interval '2 days', now() - interval '1 hour', now() - interval '25 hours'),
  ('00000000-0000-0000-0030-0000000000a1', 'a0000000-0000-0000-0030-000000000001', gen_random_uuid(), now() - interval '2 days', now() - interval '1 hour', now() - interval '1 hour'),
  ('00000000-0000-0000-0030-0000000000a1', 'a0000000-0000-0000-0030-000000000001', gen_random_uuid(), now() - interval '2 days', now() - interval '23 hours', null),
  ('00000000-0000-0000-0030-0000000000a1', 'a0000000-0000-0000-0030-000000000001', gen_random_uuid(), now() - interval '1 hour', now(), null);
insert into private.demo_plan_changes (tenant_id, changed_at) values
  ('b0000000-0000-0000-0030-000000000002', now() - interval '2 days'),
  ('c0000000-0000-0000-0030-000000000003', now() - interval '1 hour');
insert into private.password_checks (user_id, at, ok) values
  ('00000000-0000-0000-0030-0000000000a1', now() - interval '31 days', true),
  ('00000000-0000-0000-0030-0000000000a1', now() - interval '29 days', false),
  ('00000000-0000-0000-0030-0000000000a1', now() - interval '1 minute', true);
select is(private.prune_expired_data(), '{"rate_limits": 2, "manage_sessions": 2, "demo_plan_changes": 1, "password_checks": 1, "guest_requests": 0}'::jsonb, 'prune: the counts of what was deleted');
select is((select array_agg(encode(key_hash, 'hex') order by 1) from private.rate_limits where bucket = 'pr'), (select array_agg(encode(pg_temp.key(k), 'hex') order by 1) from (values ('edge'), ('fresh')) x(k)), 'prune: rate limits 24+ hours past their window go, fresher ones stay');
select is((select count(*)::int from private.manage_sessions where tenant_id = 'a0000000-0000-0000-0030-000000000001'), 3, 'prune: sessions idle or revoked for more than 24 hours go; a just-revoked or recent one stays');
select is((select count(*)::int from private.manage_sessions where revoked_at is not null and tenant_id = 'a0000000-0000-0000-0030-000000000001'), 1, 'prune: the just-revoked one is among them');
select is((select array_agg(tenant_id) from private.demo_plan_changes where tenant_id in ('b0000000-0000-0000-0030-000000000002', 'c0000000-0000-0000-0030-000000000003')), array['c0000000-0000-0000-0030-000000000003'::uuid], 'prune: demo plan changes older than a day go');
select is((select count(*)::int from private.password_checks where user_id = '00000000-0000-0000-0030-0000000000a1'), 2, 'prune: password checks older than 30 days go');
select is(private.prune_expired_data(), '{"rate_limits": 0, "manage_sessions": 0, "demo_plan_changes": 0, "password_checks": 0, "guest_requests": 0}'::jsonb, 'prune: the second run deletes nothing');
select is((select count(*)::int from private.maintenance_runs where job = 'prune_expired_data'), 3, 'prune: each run wrote one maintenance_runs row');
select is((select count(*)::int from private.maintenance_runs, jsonb_each(counts) e where job = 'prune_expired_data' and jsonb_typeof(e.value) <> 'number'), 0, 'prune: counts are numbers only');
select is(has_function_privilege('anon', 'private.prune_expired_data()', 'execute') or has_function_privilege('authenticated', 'private.prune_expired_data()', 'execute') or has_function_privilege('service_role', 'private.prune_expired_data()', 'execute'), false, 'prune: no client or service-role grant');

-- ================================================================== pos_open_order with p_client_key (AC 34)
select pg_temp.act_auth('00000000-0000-0000-0030-0000000000a2');   -- the waiter of A
select set_config('t.k1', '11111111-0000-0000-0030-000000000001', false);
select set_config('t.o1', (public.pos_open_order('a0000000-0000-0000-0030-000000000001', 'a0000000-0000-0000-0030-0000000000d1', 4, current_setting('t.k1')::uuid)).id::text, false);
select is((select client_key from public.orders where id = current_setting('t.o1')::uuid), current_setting('t.k1')::uuid, 'key: the order stores the client key');
select is((public.pos_open_order('a0000000-0000-0000-0030-000000000001', 'a0000000-0000-0000-0030-0000000000d1', 4, current_setting('t.k1')::uuid)).id, current_setting('t.o1')::uuid, 'key: the same key returns the same order (a replay)');
select is((public.pos_open_order('a0000000-0000-0000-0030-000000000001', 'a0000000-0000-0000-0030-0000000000d1', null, current_setting('t.k1')::uuid)).id, current_setting('t.o1')::uuid, 'key: also without a guest count');
select is((select count(*)::int from public.orders where tenant_id = 'a0000000-0000-0000-0030-000000000001' and table_id = 'a0000000-0000-0000-0030-0000000000d1'), 1, 'key: and no second order was created');
select is((select max(number) from public.orders where tenant_id = 'a0000000-0000-0000-0030-000000000001'), 1, 'key: a replay takes no new order number');
select is((public.pos_open_order('a0000000-0000-0000-0030-000000000001', 'a0000000-0000-0000-0030-0000000000d1')).id, current_setting('t.o1')::uuid, 'no key: today''s behaviour, the table''s open order is returned');
-- a different key on the same table: POS17 with the open order's id
select is(pg_temp.err($$select public.pos_open_order('a0000000-0000-0000-0030-000000000001', 'a0000000-0000-0000-0030-0000000000d1', 4, '22222222-0000-0000-0030-000000000002')$$),
  'POS17|table_opened_elsewhere|' || current_setting('t.o1'), 'key: a different key on a table with an open order raises POS17, detail the order id');
select is((select count(*)::int from public.orders where tenant_id = 'a0000000-0000-0000-0030-000000000001' and table_id = 'a0000000-0000-0000-0030-0000000000d1'), 1, 'POS17: nothing was joined or created');
-- an order opened without a key (another device, online) and then a keyed call
select set_config('t.o2', (public.pos_open_order('a0000000-0000-0000-0030-000000000001', 'a0000000-0000-0000-0030-0000000000d2', 2)).id::text, false);
select is((select client_key is null from public.orders where id = current_setting('t.o2')::uuid), true, 'no key: the order has no key');
select is(pg_temp.err($$select public.pos_open_order('a0000000-0000-0000-0030-000000000001', 'a0000000-0000-0000-0030-0000000000d2', 2, '33333333-0000-0000-0030-000000000003')$$),
  'POS17|table_opened_elsewhere|' || current_setting('t.o2'), 'key: a keyed call on a table opened without a key raises POS17 (never joins silently)');
select is((select count(*)::int from public.orders where client_key = '33333333-0000-0000-0030-000000000003'), 0, 'POS17: the key was not stored on that order');
-- the same key on another table
select is(split_part(pg_temp.err($$select public.pos_open_order('a0000000-0000-0000-0030-000000000001', 'a0000000-0000-0000-0030-0000000000d3', 4, '11111111-0000-0000-0030-000000000001')$$), '|', 1), 'POS07', 'key: the same key on another table is an idempotency conflict (POS07)');
-- a closed order still answers its key
select pg_temp.act_pg();
update public.orders set status = 'cancelled', closed_at = now() where id = current_setting('t.o2')::uuid;
select set_config('t.k3', '44444444-0000-0000-0030-000000000004', false);
select pg_temp.act_auth('00000000-0000-0000-0030-0000000000a2');
select set_config('t.o3', (public.pos_open_order('a0000000-0000-0000-0030-000000000001', 'a0000000-0000-0000-0030-0000000000d2', 2, current_setting('t.k3')::uuid)).id::text, false);
select pg_temp.act_pg();
update public.orders set status = 'cancelled', closed_at = now() where id = current_setting('t.o3')::uuid;
select pg_temp.act_auth('00000000-0000-0000-0030-0000000000a2');
select is((public.pos_open_order('a0000000-0000-0000-0030-000000000001', 'a0000000-0000-0000-0030-0000000000d2', 2, current_setting('t.k3')::uuid)).id, current_setting('t.o3')::uuid, 'key: a replay after the order was closed returns that order (the item then meets "order closed")');
-- roles and isolation
select pg_temp.act_auth('00000000-0000-0000-0030-0000000000a3');
select is(split_part(pg_temp.err($$select public.pos_open_order('a0000000-0000-0000-0030-000000000001', 'a0000000-0000-0000-0030-0000000000d4', 2, '55555555-0000-0000-0030-000000000005')$$), '|', 1), '42501', 'roles: a host is refused (42501)');
select pg_temp.act_auth('00000000-0000-0000-0030-0000000000b1');
select is(split_part(pg_temp.err($$select public.pos_open_order('a0000000-0000-0000-0030-000000000001', 'a0000000-0000-0000-0030-0000000000d4', 2, '55555555-0000-0000-0030-000000000005')$$), '|', 1), '42501', 'isolation: tenant B''s owner cannot open an order for A');
select is(split_part(pg_temp.err($$select public.pos_open_order('b0000000-0000-0000-0030-000000000002', 'a0000000-0000-0000-0030-0000000000d4', 2, '55555555-0000-0000-0030-000000000005')$$), '|', 1), 'POS10', 'isolation: B with A''s table id is not found (POS10)');
select is(split_part(pg_temp.err($$select public.pos_open_order('b0000000-0000-0000-0030-000000000002', 'b0000000-0000-0000-0030-0000000000d1', 2, '11111111-0000-0000-0030-000000000001')$$), '|', 1), 'ok', 'isolation: the same key UUID is free in another tenant (unique per tenant)');
select is((select tenant_id from public.orders where client_key = '11111111-0000-0000-0030-000000000001' and tenant_id = 'b0000000-0000-0000-0030-000000000002'), 'b0000000-0000-0000-0030-000000000002'::uuid, 'isolation: and it made B''s own order');
select is((public.pos_open_order('b0000000-0000-0000-0030-000000000002', 'b0000000-0000-0000-0030-0000000000d1', 2, '11111111-0000-0000-0030-000000000001')).tenant_id, 'b0000000-0000-0000-0030-000000000002'::uuid, 'isolation: B''s replay returns B''s order, never A''s with that key');
select pg_temp.act_anon();
select is(split_part(pg_temp.err($$select public.pos_open_order('a0000000-0000-0000-0030-000000000001', 'a0000000-0000-0000-0030-0000000000d4', 2, null)$$), '|', 1), '42501', 'anon: refused');
select pg_temp.act_pg();
select throws_ok($$insert into public.orders (tenant_id, table_id, guest_count, opened_by, client_key) values ('a0000000-0000-0000-0030-000000000001', 'a0000000-0000-0000-0030-0000000000d4', 2, '00000000-0000-0000-0030-0000000000a2', '11111111-0000-0000-0030-000000000001')$$, '23505', null, 'the unique index refuses a duplicate key in a tenant');
select is(has_function_privilege('anon', 'public.pos_open_order(uuid,uuid,int,uuid)', 'execute') or has_function_privilege('public', 'public.pos_open_order(uuid,uuid,int,uuid)', 'execute'), false, 'grants: anon and public cannot execute pos_open_order');
select is(has_function_privilege('authenticated', 'public.pos_open_order(uuid,uuid,int,uuid)', 'execute'), true, 'grants: authenticated can');
select is((select count(*)::int from pg_proc where pronamespace = 'public'::regnamespace and proname = 'pos_open_order'), 1, 'there is exactly one pos_open_order (the old signature is gone)');

select * from finish();
rollback;
