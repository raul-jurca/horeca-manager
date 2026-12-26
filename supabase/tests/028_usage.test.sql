-- Spec 009 amendment 3 (009c1), part C: usage. Migration 20270113000200_usage.sql.
--   AC 14 (admin_usage), AC 17 (tenant_usage_daily, snapshot_tenant_usage, admin_usage_history), AC 12 (a snapshot is
--   not data: tenant_has_rows ignores it, so admin_delete_tenant still works), tenant isolation and the admin-only checks.
-- err(sql) runs a statement as the current persona and returns 'ok' or 'SQLSTATE|message|detail'.
begin;
select no_plan();

-- ================================================================== fixtures (as postgres)
insert into auth.users (id, instance_id, aud, role, email) values
  ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'owner-1@usage.test'),
  ('00000000-0000-0000-0000-0000000000c2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'mgr-1@usage.test'),
  ('00000000-0000-0000-0000-0000000000c3', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'waiter-1@usage.test'),
  ('00000000-0000-0000-0000-0000000000c4', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'owner-2@usage.test'),
  ('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'admin@usage.test'),
  ('00000000-0000-0000-0000-0000000000f2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'nobody@usage.test');
insert into private.platform_admins (user_id) values ('00000000-0000-0000-0000-0000000000f1');
-- U1 (Menu plan: max 3 staff) has the activity; U2 (Full plan) is the neighbour with none; U3 is for "last activity";
-- U4 is empty and gets deleted; U5 is deactivated.
insert into public.tenants (id, slug, name, plan_code, timezone, currency) values
  ('aaaaaaaa-0000-0000-0028-000000000001', 'usage-1', 'Usage One', 'menu', 'Europe/Bucharest', 'RON'),
  ('bbbbbbbb-0000-0000-0028-000000000001', 'usage-2', 'Usage Two', 'full', 'Europe/Bucharest', 'RON'),
  ('cccccccc-0000-0000-0028-000000000001', 'usage-3', 'Usage Three', 'full', 'Europe/Bucharest', 'RON'),
  ('dddddddd-0000-0000-0028-000000000001', 'usage-4', 'Usage Four', 'full', 'Europe/Bucharest', 'RON'),
  ('eeeeeeee-0000-0000-0028-000000000001', 'usage-5', 'Usage Five', 'full', 'Europe/Bucharest', 'RON');
update public.tenants set deactivated_at = now() where slug = 'usage-5';
insert into public.tenant_members (tenant_id, user_id, role, display_name, active) values
  ('aaaaaaaa-0000-0000-0028-000000000001', '00000000-0000-0000-0000-0000000000c1', 'owner', 'Olga', true),
  ('aaaaaaaa-0000-0000-0028-000000000001', '00000000-0000-0000-0000-0000000000c2', 'manager', 'Max', true),
  ('aaaaaaaa-0000-0000-0028-000000000001', '00000000-0000-0000-0000-0000000000c3', 'waiter', 'Wanda', false),
  ('bbbbbbbb-0000-0000-0028-000000000001', '00000000-0000-0000-0000-0000000000c4', 'owner', 'Bea', true);
insert into public.areas (id, tenant_id, name) values
  ('aaaaaaaa-0000-0000-0028-0000000000a1', 'aaaaaaaa-0000-0000-0028-000000000001', 'Hall 1'),
  ('bbbbbbbb-0000-0000-0028-0000000000a1', 'bbbbbbbb-0000-0000-0028-000000000001', 'Hall 2');
insert into public.dining_tables (id, tenant_id, area_id, label, seats, archived_at) values
  ('aaaaaaaa-0000-0000-0028-0000000000d1', 'aaaaaaaa-0000-0000-0028-000000000001', 'aaaaaaaa-0000-0000-0028-0000000000a1', 'T1', 4, null),
  ('aaaaaaaa-0000-0000-0028-0000000000d2', 'aaaaaaaa-0000-0000-0028-000000000001', 'aaaaaaaa-0000-0000-0028-0000000000a1', 'T2', 4, null),
  ('aaaaaaaa-0000-0000-0028-0000000000d3', 'aaaaaaaa-0000-0000-0028-000000000001', 'aaaaaaaa-0000-0000-0028-0000000000a1', 'T3', 4, now()),
  ('bbbbbbbb-0000-0000-0028-0000000000d1', 'bbbbbbbb-0000-0000-0028-000000000001', 'bbbbbbbb-0000-0000-0028-0000000000a1', 'T1', 4, null);
insert into public.menu_categories (id, tenant_id, name) values
  ('aaaaaaaa-0000-0000-0028-0000000000c1', 'aaaaaaaa-0000-0000-0028-000000000001', 'Mains');
insert into public.menu_items (id, tenant_id, category_id, name, price_minor, archived_at) values
  ('aaaaaaaa-0000-0000-0028-0000000000e1', 'aaaaaaaa-0000-0000-0028-000000000001', 'aaaaaaaa-0000-0000-0028-0000000000c1', 'Schnitzel', 5000, null),
  ('aaaaaaaa-0000-0000-0028-0000000000e2', 'aaaaaaaa-0000-0000-0028-000000000001', 'aaaaaaaa-0000-0000-0028-0000000000c1', 'Soup', 2500, null),
  ('aaaaaaaa-0000-0000-0028-0000000000e3', 'aaaaaaaa-0000-0000-0028-000000000001', 'aaaaaaaa-0000-0000-0028-0000000000c1', 'Old dish', 1000, now());

-- closed, paid orders of U1: RON 5000 (+500 tip) and RON 2500 and EUR 4000 today, RON 9000 twenty days ago
create function pg_temp.mk(p_closed timestamptz, p_cur text, p_amount int, p_tip int default 0) returns uuid language plpgsql as $$
declare v_o uuid := gen_random_uuid();
begin
  insert into public.orders (id, tenant_id, table_id, status, guest_count, opened_by, opened_at, closed_at)
  values (v_o, 'aaaaaaaa-0000-0000-0028-000000000001', 'aaaaaaaa-0000-0000-0028-0000000000d1', 'closed', 2, '00000000-0000-0000-0000-0000000000c2', p_closed - interval '1 hour', p_closed);
  update public.tenants set currency = p_cur where id = 'aaaaaaaa-0000-0000-0028-000000000001';  -- a line must carry the tenant's currency
  insert into public.order_lines (tenant_id, order_id, name, unit_price_minor, currency, station, quantity, status, send_batch, client_key, sent_at)
  values ('aaaaaaaa-0000-0000-0028-000000000001', v_o, 'Dish', p_amount, p_cur, 'kitchen', 1, 'served', 1, gen_random_uuid(), p_closed - interval '50 minutes');
  insert into public.payments (tenant_id, order_id, amount_minor, tip_minor, kind, method, client_key, created_by)
  values ('aaaaaaaa-0000-0000-0028-000000000001', v_o, p_amount, p_tip, 'amount', 'card', gen_random_uuid(), '00000000-0000-0000-0000-0000000000c2');
  return v_o;
end $$;
select pg_temp.mk(now(), 'RON', 5000, 500);
select pg_temp.mk(now(), 'RON', 2500);
select pg_temp.mk(now(), 'EUR', 4000);
select pg_temp.mk(now() - interval '20 days', 'RON', 9000);
update public.tenants set currency = 'RON' where id = 'aaaaaaaa-0000-0000-0028-000000000001';
-- an open order and a cancelled one are not counted
insert into public.orders (tenant_id, table_id, status, guest_count, opened_by) values
  ('aaaaaaaa-0000-0000-0028-000000000001', 'aaaaaaaa-0000-0000-0028-0000000000d2', 'open', 2, '00000000-0000-0000-0000-0000000000c2');

-- three bookings now and one 40 days ago; two queue joins now (one online, one at the door) and one 10 days ago
insert into public.reservations (id, tenant_id, starts_at, ends_at, party, name, phone, notify_channel, status, source, manage_token_hash, created_at) values
  ('aaaaaaaa-0000-0000-0028-0000000000b1', 'aaaaaaaa-0000-0000-0028-000000000001', now() + interval '3 days', now() + interval '3 days 2 hours', 2, 'Ana Guest', '+40722000001', 'phone', 'requested', 'online', extensions.digest('r1', 'sha256'), now()),
  ('aaaaaaaa-0000-0000-0028-0000000000b2', 'aaaaaaaa-0000-0000-0028-000000000001', now() + interval '4 days', now() + interval '4 days 2 hours', 2, 'Bob Guest', '+40722000002', 'phone', 'cancelled', 'online', extensions.digest('r2', 'sha256'), now()),
  ('aaaaaaaa-0000-0000-0028-0000000000b3', 'aaaaaaaa-0000-0000-0028-000000000001', now() + interval '5 days', now() + interval '5 days 2 hours', 4, 'Cleo Guest', '+40722000003', 'phone', 'declined', 'staff', extensions.digest('r3', 'sha256'), now()),
  ('aaaaaaaa-0000-0000-0028-0000000000b4', 'aaaaaaaa-0000-0000-0028-000000000001', now() - interval '39 days', now() - interval '39 days' + interval '2 hours', 2, 'Old Guest', '+40722000004', 'phone', 'requested', 'online', extensions.digest('r4', 'sha256'), now() - interval '40 days');
insert into public.queue_entries (tenant_id, name, party, source, status, position, joined_at, expires_at, closed_at) values
  ('aaaaaaaa-0000-0000-0028-000000000001', 'Q One', 2, 'online', 'waiting', 1, now(), now() + interval '2 hours', null),
  ('aaaaaaaa-0000-0000-0028-000000000001', 'Q Two', 3, 'door', 'waiting', 2, now(), now() + interval '2 hours', null),
  ('aaaaaaaa-0000-0000-0028-000000000001', 'Q Old', 2, 'online', 'left', 3, now() - interval '10 days', now() - interval '10 days' + interval '2 hours', now() - interval '10 days' + interval '5 minutes');
-- three outbox messages now (two queued, one sent) for the first booking, and one 12 days old
insert into public.notifications (tenant_id, reservation_id, channel, recipient, template, status, sent_at, created_at) values
  ('aaaaaaaa-0000-0000-0028-000000000001', 'aaaaaaaa-0000-0000-0028-0000000000b1', 'phone', '+40722000001', 'reservation_requested', 'queued', null, now()),
  ('aaaaaaaa-0000-0000-0028-000000000001', 'aaaaaaaa-0000-0000-0028-0000000000b1', 'phone', '+40722000001', 'reservation_confirmed', 'queued', null, now()),
  ('aaaaaaaa-0000-0000-0028-000000000001', 'aaaaaaaa-0000-0000-0028-0000000000b1', 'phone', '+40722000001', 'reservation_changed', 'sent', now(), now()),
  ('aaaaaaaa-0000-0000-0028-000000000001', 'aaaaaaaa-0000-0000-0028-0000000000b4', 'phone', '+40722000004', 'reservation_cancelled', 'sent', now() - interval '12 days', now() - interval '12 days');
update public.tenant_members set last_seen_at = now() - interval '2 days' where user_id = '00000000-0000-0000-0000-0000000000c1';

create function pg_temp.act_auth(p_uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true),
         set_config('test.who', p_uid::text, true), set_config('role', 'authenticated', true);
$$;
create function pg_temp.act(p_uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true),
         set_config('test.who', p_uid::text, true), set_config('role', 'service_role', true);
$$;
create function pg_temp.who() returns uuid language sql as $$ select current_setting('test.who')::uuid $$;
create function pg_temp.t1() returns uuid language sql as $$ select 'aaaaaaaa-0000-0000-0028-000000000001'::uuid $$;
create function pg_temp.t2() returns uuid language sql as $$ select 'bbbbbbbb-0000-0000-0028-000000000001'::uuid $$;
create function pg_temp.t3() returns uuid language sql as $$ select 'cccccccc-0000-0000-0028-000000000001'::uuid $$;
create function pg_temp.t4() returns uuid language sql as $$ select 'dddddddd-0000-0000-0028-000000000001'::uuid $$;
create function pg_temp.err(p_sql text) returns text language plpgsql as $$
declare s text; m text; d text;
begin
  execute p_sql; return 'ok';
exception when others then
  get stacked diagnostics m = message_text, d = pg_exception_detail, s = returned_sqlstate;
  return s || '|' || m || '|' || d;
end $$;
-- the counts of one tenant for p_days, as text
create function pg_temp.u(p_tenant uuid, p_days int) returns text language sql as $$
  select concat_ws('|', orders, revenue, reservations, queue_joins, outbox_messages, outbox_by_status, active_staff, coalesce(max_staff::text, 'null'), menu_items, tables)
  from public.admin_usage(pg_temp.who(), p_days, p_tenant);
$$;

-- ================================================================== admin-only (AC 14, AC 18)
create function pg_temp.calls() returns text[] language sql as $$
  select array[
    $q$select public.admin_usage(pg_temp.who(), 30)$q$,
    $q$select public.admin_usage(pg_temp.who(), 30, 'aaaaaaaa-0000-0000-0028-000000000001')$q$,
    $q$select public.admin_usage_history(pg_temp.who(), 12)$q$];
$$;
select pg_temp.act('00000000-0000-0000-0000-0000000000c1');
select throws_ok(c, '42501', null, 'the tenant''s own owner is refused: ' || c) from unnest(pg_temp.calls()) c;
reset role; select pg_temp.act('00000000-0000-0000-0000-0000000000f2');
select throws_ok(c, '42501', null, 'a non-admin is refused: ' || c) from unnest(pg_temp.calls()) c;
reset role; select pg_temp.act('00000000-0000-0000-0000-0000000000c4');
select throws_ok(c, '42501', null, 'another restaurant''s owner is refused: ' || c) from unnest(pg_temp.calls()) c;
reset role; set local role anon; select set_config('test.who', '00000000-0000-0000-0000-000000000000', true);
select throws_ok(c, '42501', null, 'anon is refused (no execute grant): ' || c) from unnest(pg_temp.calls()) c;
reset role; select pg_temp.act_auth('00000000-0000-0000-0000-0000000000f1');
select throws_ok(c, '42501', null, 'an admin''s own session is refused (service role only): ' || c) from unnest(pg_temp.calls()) c;
reset role;
select is((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('admin_usage', 'admin_usage_history')
           and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('public', p.oid, 'execute'))), 0, 'authenticated and anon have no execute grant on the usage functions');
select is((select bool_and(has_function_privilege('service_role', p.oid, 'execute')) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('admin_usage', 'admin_usage_history')), true, 'service_role executes them');

-- ================================================================== admin_usage (AC 14)
select pg_temp.act('00000000-0000-0000-0000-0000000000f1');
select throws_ok($$select public.admin_usage(pg_temp.who(), 6)$$, '22023', null, 'p_days 6 is invalid_input');
select throws_ok($$select public.admin_usage(pg_temp.who(), 0)$$, '22023', null, 'p_days 0 too');
select throws_ok($$select public.admin_usage(pg_temp.who(), 31)$$, '22023', null, 'p_days 31 too');
select throws_ok($$select public.admin_usage(pg_temp.who(), 91)$$, '22023', null, 'p_days 91 too');
select throws_ok($$select public.admin_usage(pg_temp.who(), null)$$, '22023', null, 'a null p_days too');
select is(pg_temp.err($$select public.admin_usage(pg_temp.who(), 14)$$), '22023|invalid_input|days', 'the detail is days');
select lives_ok($$select public.admin_usage(pg_temp.who(), 7)$$, '7 is accepted');
select lives_ok($$select public.admin_usage(pg_temp.who(), 90)$$, 'and 90');
select throws_ok($$select public.admin_usage(pg_temp.who(), 30, '99999999-9999-9999-9999-999999999999')$$, 'AD001', null, 'an unknown tenant id is not_found');
select is((select count(*)::int from public.admin_usage(pg_temp.who(), 30)), (select count(*)::int from public.tenants), 'p_tenant_id null: one row per tenant');
select is((select count(*)::int from public.admin_usage(pg_temp.who(), 30, pg_temp.t1())), 1, 'a tenant id: that one tenant');
select is((select array_agg(slug order by created_at, tenant_id) from public.admin_usage(pg_temp.who(), 30) where slug like 'usage-%'),
          (select array_agg(slug order by created_at, id) from public.tenants where slug like 'usage-%'), 'rows come oldest first');
-- the counts (the revenue is per currency, tips excluded; the open order is not counted)
select is(pg_temp.u(pg_temp.t1(), 7), '3|{"EUR": 4000, "RON": 7500}|3|2|3|{"sent": 1, "queued": 2}|2|3|2|2',
  '7 days: 3 orders, RON 7500 and EUR 4000 as two keys (tips out), 3 bookings, 2 queue joins, 3 messages (2 queued, 1 sent), 2 active staff of 3, 2 dishes, 2 tables');
select is(pg_temp.u(pg_temp.t1(), 30), '4|{"EUR": 4000, "RON": 16500}|3|3|4|{"sent": 2, "queued": 2}|2|3|2|2',
  '30 days: the 20-day-old order, the 10-day-old queue join and the 12-day-old message are in; the 40-day-old booking is not');
select is(pg_temp.u(pg_temp.t1(), 90), '4|{"EUR": 4000, "RON": 16500}|4|3|4|{"sent": 2, "queued": 2}|2|3|2|2', '90 days: the 40-day-old booking is in');
select is((select jsonb_object_keys(revenue) from public.admin_usage(pg_temp.who(), 7, pg_temp.t1()) order by 1 limit 1), 'EUR', 'revenue in two currencies stays two keys');
select is((select count(*)::int from public.admin_usage(pg_temp.who(), 7, pg_temp.t1()), jsonb_object_keys(revenue)), 2, 'exactly two');
select is((select revenue ->> 'RON' from public.admin_usage(pg_temp.who(), 7, pg_temp.t1())), '7500', 'the RON key is a number sum (7500), tips excluded');
-- isolation: the neighbour has none of it
select is(pg_temp.u(pg_temp.t2(), 90), '0|{}|0|0|0|{}|1|null|0|1', 'tenant U2 counts only its own rows (none of U1''s), Full plan: no staff limit');
select is((select concat_ws('|', active::text, is_demo::text, complimentary::text, billing_state) from public.admin_usage(pg_temp.who(), 7, pg_temp.t1())), 'true|false|false|not_set', 'active, is_demo, complimentary and the billing state');
select is((select active from public.admin_usage(pg_temp.who(), 7, 'eeeeeeee-0000-0000-0028-000000000001')), false, 'a deactivated tenant is listed with active = false');
select is((select is_demo from public.admin_usage(pg_temp.who(), 7) where slug = 'bistro'), true, 'the demo is listed with is_demo');
reset role;
select is(pg_get_function_result('public.admin_usage(uuid,integer,uuid)'::regprocedure),
  'TABLE(tenant_id uuid, slug text, name text, created_at timestamp with time zone, plan_code text, is_demo boolean, active boolean, complimentary boolean, billing_state text, orders integer, revenue jsonb, reservations integer, queue_joins integer, outbox_messages integer, outbox_by_status jsonb, active_staff integer, max_staff integer, menu_items integer, tables integer, last_activity_at timestamp with time zone)',
  'admin_usage returns counts, sums and flags: no guest name, phone or email, and no staff name');
select is((select count(*)::int from regexp_matches(pg_get_function_result('public.admin_usage(uuid,integer,uuid)'::regprocedure), '(phone|email|first_name|display_name|recipient)', 'g')), 0, 'and no such column');

-- last activity: a member's last_seen_at, the log, a booking, a queue entry; the latest wins (tenant U3)
select pg_temp.act('00000000-0000-0000-0000-0000000000f1');
select is((select last_activity_at from public.admin_usage(pg_temp.who(), 7, pg_temp.t3())), null, 'a tenant with nothing has no last activity');
reset role;
insert into auth.users (id, instance_id, aud, role, email) values ('00000000-0000-0000-0000-0000000000c9', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'u3@usage.test');
insert into public.tenant_members (tenant_id, user_id, role, display_name, last_seen_at) values (pg_temp.t3(), '00000000-0000-0000-0000-0000000000c9', 'owner', 'U3', timestamptz '2027-01-05 10:00+00');
select pg_temp.act('00000000-0000-0000-0000-0000000000f1');
select is((select last_activity_at from public.admin_usage(pg_temp.who(), 7, pg_temp.t3())), timestamptz '2027-01-05 10:00+00', 'last activity: the member''s last_seen_at');
reset role;
insert into public.tenant_activity (tenant_id, occurred_at, actor_kind, action, entity, summary) values (pg_temp.t3(), timestamptz '2027-01-06 10:00+00', 'system', 'table_created', 'table', '{}');
select pg_temp.act('00000000-0000-0000-0000-0000000000f1');
select is((select last_activity_at from public.admin_usage(pg_temp.who(), 7, pg_temp.t3())), timestamptz '2027-01-06 10:00+00', 'last activity: a log row beats it');
reset role;
insert into public.reservations (tenant_id, starts_at, ends_at, party, name, phone, notify_channel, status, source, manage_token_hash, created_at)
values (pg_temp.t3(), now() + interval '9 days', now() + interval '9 days 2 hours', 2, 'U3 Guest', '+40722000010', 'phone', 'requested', 'online', extensions.digest('u3r', 'sha256'), timestamptz '2027-01-07 10:00+00');
select pg_temp.act('00000000-0000-0000-0000-0000000000f1');
select is((select last_activity_at from public.admin_usage(pg_temp.who(), 7, pg_temp.t3())), timestamptz '2027-01-07 10:00+00', 'last activity: a booking created beats the log');
reset role;
insert into public.queue_entries (tenant_id, name, party, source, status, position, joined_at, expires_at)
values (pg_temp.t3(), 'U3 Q', 2, 'online', 'waiting', 1, timestamptz '2027-01-08 10:00+00', timestamptz '2027-01-09 10:00+00');
select pg_temp.act('00000000-0000-0000-0000-0000000000f1');
select is((select last_activity_at from public.admin_usage(pg_temp.who(), 7, pg_temp.t3())), timestamptz '2027-01-08 10:00+00', 'last activity: a queue join beats the booking');
reset role;
-- a far time zone (UTC+14) works: "today" is computed in the tenant's own zone
update public.tenants set timezone = 'Pacific/Kiritimati' where id = pg_temp.t2();
select pg_temp.act('00000000-0000-0000-0000-0000000000f1');
select lives_ok($$select public.admin_usage(pg_temp.who(), 7, pg_temp.t2())$$, 'a far time zone works');
reset role;
update public.tenants set timezone = 'Europe/Bucharest' where id = pg_temp.t2();

-- ================================================================== tenant_usage_daily (AC 17)
select is((select relrowsecurity from pg_class where oid = 'private.tenant_usage_daily'::regclass), true, 'tenant_usage_daily has RLS enabled');
select is((select count(*)::int from pg_policies where schemaname = 'private' and tablename = 'tenant_usage_daily'), 0, 'and no policy');
select is((select count(*)::int from information_schema.role_table_grants where table_schema = 'private' and table_name = 'tenant_usage_daily'
           and grantee in ('anon', 'authenticated', 'public', 'PUBLIC', 'service_role')), 0, 'and no client grant (not even service_role)');
select is((select count(*)::int from information_schema.role_column_grants where table_schema = 'private' and table_name = 'tenant_usage_daily'
           and grantee in ('anon', 'authenticated', 'public', 'PUBLIC', 'service_role')), 0, 'nor a column grant');
select is((select count(*)::int from pg_constraint where conrelid = 'private.tenant_usage_daily'::regclass and contype = 'f'), 0, 'it has no foreign key (the history survives admin_delete_tenant)');
select is((select pg_get_constraintdef(oid) from pg_constraint where conrelid = 'private.tenant_usage_daily'::regclass and contype = 'p'), 'PRIMARY KEY (tenant_id, day)', 'the key is (tenant_id, day)');
select pg_temp.act_auth('00000000-0000-0000-0000-0000000000c1');
select throws_ok($$select * from private.tenant_usage_daily$$, '42501', null, 'a signed-in owner cannot read it');
reset role; set local role anon;
select throws_ok($$select * from private.tenant_usage_daily$$, '42501', null, 'anon cannot read it');
reset role; select pg_temp.act('00000000-0000-0000-0000-0000000000f1');
select throws_ok($$select * from private.tenant_usage_daily$$, '42501', null, 'the service role cannot read it directly either');
reset role;

-- ================================================================== the snapshot job (AC 17)
select is((select count(*)::int from pg_proc p where p.oid = 'private.snapshot_tenant_usage(date)'::regprocedure
           and has_function_privilege('service_role', p.oid, 'execute') and not has_function_privilege('anon', p.oid, 'execute')
           and not has_function_privilege('authenticated', p.oid, 'execute') and not has_function_privilege('public', p.oid, 'execute')), 1, 'snapshot_tenant_usage is executable by service_role only');
select pg_temp.act_auth('00000000-0000-0000-0000-0000000000c1');
select throws_ok($$select private.snapshot_tenant_usage()$$, '42501', null, 'a signed-in user cannot run it');
reset role; set local role anon;
select throws_ok($$select private.snapshot_tenant_usage()$$, '42501', null, 'anon cannot run it');
reset role;
delete from private.tenant_usage_daily;
select is(private.snapshot_tenant_usage((now() at time zone 'Europe/Bucharest')::date), (select count(*)::int from public.tenants), 'it returns the number of rows written: one per tenant');
select is((select count(*)::int from private.tenant_usage_daily), (select count(*)::int from public.tenants), 'one row per tenant');
select is((select concat_ws('|', slug, name, plan_code, active::text, complimentary::text, is_demo::text, orders, revenue, reservations, queue_joins, outbox_messages, outbox_by_status, active_staff, menu_items, tables)
           from private.tenant_usage_daily where tenant_id = pg_temp.t1()),
  'usage-1|Usage One|menu|true|false|false|3|{"EUR": 4000, "RON": 7500}|3|2|3|{"sent": 1, "queued": 2}|2|2|2', 'U1''s row of today: the same numbers as the live reader for that one day');
select is((select concat_ws('|', active::text, is_demo::text) from private.tenant_usage_daily where tenant_id = 'eeeeeeee-0000-0000-0028-000000000001'), 'false|false', 'a deactivated tenant is included with active = false');
select is((select concat_ws('|', complimentary::text, is_demo::text) from private.tenant_usage_daily where slug = 'bistro'), 'true|true', 'the demo is included, flagged');
create temp table snap1 as select tenant_id, day, slug, name, plan_code, active, complimentary, is_demo, orders, revenue, reservations, queue_joins, outbox_messages, outbox_by_status, active_staff, menu_items, tables from private.tenant_usage_daily;
select is(private.snapshot_tenant_usage((now() at time zone 'Europe/Bucharest')::date), (select count(*)::int from public.tenants), 'a second run of the same day writes the same number of rows');
select is((select count(*)::int from private.tenant_usage_daily), (select count(*)::int from snap1), 'and adds none (idempotent)');
select is((select count(*)::int from (select tenant_id, day, slug, name, plan_code, active, complimentary, is_demo, orders, revenue, reservations, queue_joins, outbox_messages, outbox_by_status, active_staff, menu_items, tables from private.tenant_usage_daily
           except select * from snap1) x), 0, 'with the same values');
-- a change in the data is overwritten on the next run of that day
update public.tenant_members set active = true where user_id = '00000000-0000-0000-0000-0000000000c3';
select private.snapshot_tenant_usage((now() at time zone 'Europe/Bucharest')::date);
select is((select active_staff from private.tenant_usage_daily where tenant_id = pg_temp.t1() and day = (now() at time zone 'Europe/Bucharest')::date), 3, 'a re-run overwrites the row of that day');
update public.tenant_members set active = false where user_id = '00000000-0000-0000-0000-0000000000c3';
-- the default day is the tenant's local yesterday
delete from private.tenant_usage_daily;
select is(private.snapshot_tenant_usage(), (select count(*)::int from public.tenants), 'with no day it snapshots every tenant');
select is((select count(*)::int from private.tenant_usage_daily where day = (now() at time zone 'Europe/Bucharest')::date - 1), (select count(*)::int from public.tenants), 'for the local yesterday');
select is((select orders from private.tenant_usage_daily where tenant_id = pg_temp.t1()), 0, 'yesterday had no order');
-- run as the service role, which keeps the grant
select pg_temp.act('00000000-0000-0000-0000-0000000000f1');
select lives_ok($$select private.snapshot_tenant_usage(current_date - 3)$$, 'the service role runs it');
reset role;
select is((select count(*)::int from private.tenant_usage_daily where day = current_date - 3), (select count(*)::int from public.tenants), 'and it wrote the rows');

-- ================================================================== a snapshot is not data (AC 12)
select is(private.tenant_has_rows(pg_temp.t4()), false, 'tenant_has_rows ignores snapshot rows: U4 has a snapshot and is still empty');
select is((select count(*)::int from private.tenant_usage_daily where tenant_id = pg_temp.t4()), 2, 'U4 does have snapshot rows');
select is(private.tenant_has_rows(pg_temp.t1()), true, 'and a restaurant with real rows still has rows');
select pg_temp.act('00000000-0000-0000-0000-0000000000f1');
select lives_ok($$select public.admin_delete_tenant(pg_temp.who(), 'dddddddd-0000-0000-0028-000000000001')$$, 'admin_delete_tenant succeeds for the restaurant that has only snapshots');
reset role;
select is((select count(*)::int from public.tenants where id = pg_temp.t4()), 0, 'it is gone');
select is((select count(*)::int from private.tenant_usage_daily where tenant_id = pg_temp.t4()), 2, 'and its snapshot rows survive (no foreign key)');
select is((select name from private.tenant_usage_daily where tenant_id = pg_temp.t4() limit 1), 'Usage Four', 'the row keeps who it was (slug and name)');
-- the exclusion is the only change: every other table with tenant_id still counts
select pg_temp.act('00000000-0000-0000-0000-0000000000f1');
select is(pg_temp.err($$select public.admin_delete_tenant(pg_temp.who(), 'aaaaaaaa-0000-0000-0028-000000000001')$$), 'AD005|tenant_not_empty|', 'a restaurant with real data is still not deleted');
reset role;

-- ================================================================== admin_usage_history (AC 17)
delete from private.tenant_usage_daily;
-- rows in the current and the previous UTC month: two live restaurants, one deleted restaurant and a demo row
create function pg_temp.hist(p_tenant uuid, p_slug text, p_day date, p_orders int, p_rev jsonb, p_demo boolean) returns void language sql as $$
  insert into private.tenant_usage_daily (tenant_id, day, slug, name, plan_code, active, complimentary, is_demo, orders, revenue, reservations, queue_joins, outbox_messages, outbox_by_status, active_staff, menu_items, tables)
  values (p_tenant, p_day, p_slug, p_slug, 'full', true, false, p_demo, p_orders, p_rev, 1, 2, 3, '{}', 1, 1, 1);
$$;
select pg_temp.hist(pg_temp.t1(), 'h1', (date_trunc('month', now() at time zone 'UTC'))::date, 10, '{"RON": 1000, "EUR": 50}', false);
select pg_temp.hist(pg_temp.t1(), 'h1', (date_trunc('month', now() at time zone 'UTC'))::date + 1, 5, '{"RON": 500}', false);
select pg_temp.hist(pg_temp.t2(), 'h2', (date_trunc('month', now() at time zone 'UTC'))::date, 1, '{"RON": 100}', false);
select pg_temp.hist('99999999-0000-0000-0000-000000000099', 'gone', (date_trunc('month', now() at time zone 'UTC') - interval '1 month')::date, 7, '{"RON": 700}', false);
select pg_temp.hist('88888888-0000-0000-0000-000000000088', 'demo-ish', (date_trunc('month', now() at time zone 'UTC'))::date, 1000, '{"RON": 999999}', true);
select pg_temp.hist(pg_temp.t1(), 'h1', (date_trunc('month', now() at time zone 'UTC') - interval '5 months')::date, 3, '{"USD": 30}', false);
select pg_temp.act('00000000-0000-0000-0000-0000000000f1');
select throws_ok($$select public.admin_usage_history(pg_temp.who(), 0)$$, '22023', null, 'history: 0 months is refused');
select throws_ok($$select public.admin_usage_history(pg_temp.who(), 25)$$, '22023', null, 'history: 25 months is refused');
select throws_ok($$select public.admin_usage_history(pg_temp.who(), null)$$, '22023', null, 'history: null months is refused');
select is(pg_temp.err($$select public.admin_usage_history(pg_temp.who(), 30)$$), '22023|invalid_input|months', 'the detail is months');
select is((select count(*)::int from public.admin_usage_history(pg_temp.who(), 1)), 1, 'history, 1 month: the current month only');
select is((select concat_ws('|', restaurants, orders, reservations, queue_joins, outbox_messages, revenue) from public.admin_usage_history(pg_temp.who(), 1)),
  '2|16|3|6|9|{"EUR": 50, "RON": 1600}', 'the demo row is left out; two restaurants; revenue summed per currency only');
select is((select array_agg(orders order by month desc) from public.admin_usage_history(pg_temp.who(), 2)), array[16::bigint, 7::bigint], '2 months: the deleted restaurant''s row is included');
select is((select revenue::text from public.admin_usage_history(pg_temp.who(), 2) order by month limit 1), '{"RON": 700}', 'and keeps its currency');
select is((select count(*)::int from public.admin_usage_history(pg_temp.who(), 12)), 3, '12 months: the 5-month-old row appears (months without rows do not)');
select is((select revenue::text from public.admin_usage_history(pg_temp.who(), 12) order by month limit 1), '{"USD": 30}', 'in its own currency');
select is((select month from public.admin_usage_history(pg_temp.who(), 12) limit 1), (date_trunc('month', now() at time zone 'UTC'))::date, 'newest month first');
select is((select count(*)::int from public.admin_usage_history(pg_temp.who(), 12) where orders >= 1000), 0, 'demo rows are never in the history');
reset role;
delete from private.tenant_usage_daily;
select pg_temp.act('00000000-0000-0000-0000-0000000000f1');
select is((select count(*)::int from public.admin_usage_history(pg_temp.who(), 12)), 0, 'no snapshot yet: no history ("No history yet")');
reset role;

select * from finish();
rollback;
