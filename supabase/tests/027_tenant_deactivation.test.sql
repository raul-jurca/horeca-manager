-- Spec 009 amendment 3 (009c1), part B: deactivating a restaurant. Migration 20270113000100_tenant_deactivation.sql.
--   AC 8 (column, admin_set_tenant_active, demo refused, audit, no-op), AC 9 (staff lose access at once: is_member,
--   has_role, member_context, the definers, manage sessions, the broadcast, invites), AC 11 (guest links keep working,
--   new bookings and joins are refused, queue_live carries restaurant_phone), AC 13 (admin_tenant_deactivation_impact),
--   the catalog check with its allowlist (edit 6), tenant isolation, and the admin-only checks.
-- err(sql) runs a statement as the current persona and returns 'ok' or 'SQLSTATE|message|detail'.
begin;
select no_plan();

-- ================================================================== fixtures (as postgres)
insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, encrypted_password) values
  ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'owner-a@deact.test', now(), extensions.crypt('Right-pass-1', extensions.gen_salt('bf'))),
  ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'mgr-a@deact.test', now(), extensions.crypt('Right-pass-1', extensions.gen_salt('bf'))),
  ('00000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'waiter-a@deact.test', now(), extensions.crypt('Right-pass-1', extensions.gen_salt('bf'))),
  ('00000000-0000-0000-0000-0000000000a3', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'host-a@deact.test', now(), extensions.crypt('Right-pass-1', extensions.gen_salt('bf'))),
  ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'owner-b@deact.test', now(), extensions.crypt('Right-pass-1', extensions.gen_salt('bf'))),
  ('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'invitee@deact.test', now(), extensions.crypt('Right-pass-1', extensions.gen_salt('bf'))),
  ('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'admin@deact.test', now(), null),
  ('00000000-0000-0000-0000-0000000000f2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'nobody@deact.test', now(), null);
insert into private.platform_admins (user_id) values ('00000000-0000-0000-0000-0000000000f1');
insert into public.tenants (id, slug, name, plan_code, timezone, phone) values
  ('aaaaaaaa-0000-0000-0027-000000000001', 'deact-a', 'Deact A', 'full', 'Europe/Bucharest', '+40 21 555 0001'),
  ('bbbbbbbb-0000-0000-0027-000000000001', 'deact-b', 'Deact B', 'full', 'Europe/Bucharest', '+40 21 555 0002');
insert into public.tenant_members (tenant_id, user_id, role, display_name, active) values
  ('aaaaaaaa-0000-0000-0027-000000000001', '00000000-0000-0000-0000-0000000000c1', 'owner', 'Olga', true),
  ('aaaaaaaa-0000-0000-0027-000000000001', '00000000-0000-0000-0000-0000000000a1', 'manager', 'Max', true),
  ('aaaaaaaa-0000-0000-0027-000000000001', '00000000-0000-0000-0000-0000000000a2', 'waiter', 'Wanda', true),
  ('aaaaaaaa-0000-0000-0027-000000000001', '00000000-0000-0000-0000-0000000000a3', 'host', 'Hana', false),
  ('bbbbbbbb-0000-0000-0027-000000000001', '00000000-0000-0000-0000-0000000000b1', 'owner', 'Bea', true);
insert into public.areas (id, tenant_id, name) values
  ('aaaaaaaa-0000-0000-0027-0000000000a1', 'aaaaaaaa-0000-0000-0027-000000000001', 'Hall A'),
  ('bbbbbbbb-0000-0000-0027-0000000000a1', 'bbbbbbbb-0000-0000-0027-000000000001', 'Hall B');
insert into public.dining_tables (id, tenant_id, area_id, label, seats) values
  ('aaaaaaaa-0000-0000-0027-0000000000d1', 'aaaaaaaa-0000-0000-0027-000000000001', 'aaaaaaaa-0000-0000-0027-0000000000a1', 'T1', 4),
  ('aaaaaaaa-0000-0000-0027-0000000000d2', 'aaaaaaaa-0000-0000-0027-000000000001', 'aaaaaaaa-0000-0000-0027-0000000000a1', 'T2', 4),
  ('bbbbbbbb-0000-0000-0027-0000000000d1', 'bbbbbbbb-0000-0000-0027-000000000001', 'bbbbbbbb-0000-0000-0027-0000000000a1', 'T1', 4);
-- A's invites: one sent (for accept_invite), one not sent yet (for admin_send_invite)
insert into public.tenant_invites (id, tenant_id, email, role, sent_at, expires_at) values
  ('11111111-0000-0000-0027-000000000001', 'aaaaaaaa-0000-0000-0027-000000000001', 'invitee@deact.test', 'waiter', now(), now() + interval '7 days'),
  ('11111111-0000-0000-0027-000000000002', 'aaaaaaaa-0000-0000-0027-000000000001', 'later@deact.test', 'waiter', null, null);

create function pg_temp.act_auth(p_uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true),
         set_config('test.who', p_uid::text, true),
         set_config('role', 'authenticated', true);
$$;
create function pg_temp.act(p_uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true),
         set_config('test.who', p_uid::text, true),
         set_config('role', 'service_role', true);
$$;
create function pg_temp.act_anon() returns void language sql as $$
  select set_config('request.jwt.claims', '', true), set_config('test.who', '00000000-0000-0000-0000-000000000000', true), set_config('role', 'anon', true);
$$;
create function pg_temp.who() returns uuid language sql as $$ select current_setting('test.who')::uuid $$;
create function pg_temp.ta() returns uuid language sql as $$ select 'aaaaaaaa-0000-0000-0027-000000000001'::uuid $$;
create function pg_temp.tb() returns uuid language sql as $$ select 'bbbbbbbb-0000-0000-0027-000000000001'::uuid $$;
create function pg_temp.err(p_sql text) returns text language plpgsql as $$
declare s text; m text; d text;
begin
  execute p_sql; return 'ok';
exception when others then
  get stacked diagnostics m = message_text, d = pg_exception_detail, s = returned_sqlstate;
  return s || '|' || m || '|' || d;
end $$;
create function pg_temp.audits(p_tenant uuid, p_action text) returns int language sql security definer as
  $$ select count(*)::int from private.admin_audit where tenant_id = p_tenant and action = p_action $$;
create function pg_temp.msgs(p_topic text) returns int language sql security definer as
  $$ select count(*)::int from realtime.messages where topic = p_topic and event = 'plan' $$;
create function pg_temp.live_sessions(p_tenant uuid) returns int language sql security definer as
  $$ select count(*)::int from private.manage_sessions where tenant_id = p_tenant and revoked_at is null $$;
create function pg_temp.deactivated(p_tenant uuid) returns boolean language sql security definer as
  $$ select deactivated_at is not null from public.tenants where id = p_tenant $$;
create function pg_temp.seen(p_user uuid) returns timestamptz language sql security definer as
  $$ select last_seen_at from public.tenant_members where user_id = p_user $$;

-- guest links: a booking and two queue entries of A with known tokens (a 32 hex-digit token, hashed with sha256)
insert into public.reservations (tenant_id, starts_at, ends_at, party, name, phone, notify_channel, status, source, manage_token_hash) values
  ('aaaaaaaa-0000-0000-0027-000000000001', now() + interval '3 days', now() + interval '3 days 2 hours', 2, 'Ana Guest', '+40722000001', 'phone', 'requested', 'online', extensions.digest('a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1', 'sha256')),
  ('aaaaaaaa-0000-0000-0027-000000000001', (now() at time zone 'Europe/Bucharest')::date::timestamp at time zone 'Europe/Bucharest', ((now() at time zone 'Europe/Bucharest')::date::timestamp at time zone 'Europe/Bucharest') + interval '2 hours', 2, 'Early Guest', '+40722000002', 'phone', 'requested', 'online', extensions.digest('a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2', 'sha256')),
  ('aaaaaaaa-0000-0000-0027-000000000001', ((now() at time zone 'Europe/Bucharest')::date::timestamp at time zone 'Europe/Bucharest') - interval '3 hours', ((now() at time zone 'Europe/Bucharest')::date::timestamp at time zone 'Europe/Bucharest') - interval '1 hour', 2, 'Yesterday Guest', '+40722000003', 'phone', 'requested', 'online', extensions.digest('a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3', 'sha256')),
  ('aaaaaaaa-0000-0000-0027-000000000001', now() + interval '4 days', now() + interval '4 days 2 hours', 2, 'Cancelled Guest', '+40722000004', 'phone', 'cancelled', 'online', extensions.digest('a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4', 'sha256'));
create function pg_temp.qentry(p_name text, p_status text, p_pos bigint, p_token text) returns void language plpgsql as $$
declare v uuid;
begin
  insert into public.queue_entries (tenant_id, name, party, source, status, position, joined_at, closed_at, expires_at)
  values ('aaaaaaaa-0000-0000-0027-000000000001', p_name, 2, 'online', p_status, p_pos, now(),
          case when p_status in ('left') then now() end, now() + interval '2 hours')
  returning id into v;
  insert into public.queue_entry_secrets (entry_id, tenant_id, access_token_hash) values (v, 'aaaaaaaa-0000-0000-0027-000000000001', extensions.digest(p_token, 'sha256'));
end $$;
select pg_temp.qentry('Queue Guest', 'waiting', 1, 'b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1');
select pg_temp.qentry('Leaver', 'waiting', 2, 'b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2');
select pg_temp.qentry('Gone', 'left', 3, 'b3b3b3b3b3b3b3b3b3b3b3b3b3b3b3b3');

-- ================================================================== the column (AC 8)
select is((select column_name from information_schema.columns where table_schema = 'public' and table_name = 'tenants' and column_name = 'deactivated_at'), 'deactivated_at', 'tenants.deactivated_at exists');
select is((select (has_column_privilege('anon', 'public.tenants', 'deactivated_at', 'select') and has_column_privilege('authenticated', 'public.tenants', 'deactivated_at', 'select'))), true, 'anon and authenticated may select deactivated_at (the public pages and the gate read it)');
select is((select bool_or(has_column_privilege(r, 'public.tenants', c, p))
           from unnest(array['anon', 'authenticated']) r, unnest(array['deactivated_at', 'billing_period', 'next_billing_on', 'billing_anchor_day', 'complimentary']) c, unnest(array['insert', 'update']) p),
          false, 'no client role may insert or update deactivated_at or any billing column');
select is((select bool_or(has_column_privilege(r, 'public.tenants', c, 'select'))
           from unnest(array['anon', 'authenticated']) r, unnest(array['billing_period', 'next_billing_on', 'billing_anchor_day', 'complimentary']) c),
          false, 'and may not select a billing column');
select is(pg_temp.deactivated(pg_temp.ta()), false, 'A starts active');
select is((select private.tenant_is_active(pg_temp.ta())), true, 'tenant_is_active: an active tenant');
select is((select private.tenant_is_active('99999999-9999-9999-9999-999999999999')), false, 'tenant_is_active: an unknown tenant is not active (fail closed)');
select is((select p.provolatile::text || p.prosecdef::text || ('search_path=""' = any (p.proconfig))::text from pg_proc p where p.oid = 'private.tenant_is_active(uuid)'::regprocedure), 'struetrue', 'tenant_is_active is stable, security definer, search_path empty');
select is((select count(*)::int from pg_proc p where p.oid = 'private.tenant_is_active(uuid)'::regprocedure
           and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('public', p.oid, 'execute'))), 0, 'and has no client grant');

-- ================================================================== error codes
select is(pg_temp.err($$select private.admin_raise('tenant_deactivated')$$), 'AD010|tenant_deactivated|', 'AD010 tenant_deactivated');
select is(pg_temp.err($$select private.admin_raise('tenant_is_demo')$$), 'AD011|tenant_is_demo|', 'AD011 tenant_is_demo');
select is(pg_temp.err($$select private.admin_raise('stale_billing')$$), 'AD012|stale_billing|', 'AD012 stale_billing');
select is(pg_temp.err($$select private.manage_raise('tenant_deactivated')$$), 'MG018|tenant_deactivated|', 'MG018 tenant_deactivated');
select is(pg_temp.err($$select private.invite_raise('tenant_deactivated')$$), 'IV011|tenant_deactivated|', 'IV011 tenant_deactivated');
select is(pg_temp.err($$select private.res_raise('tenant_deactivated')$$), 'RS011|tenant_deactivated|', 'RS011 tenant_deactivated');
select is(pg_temp.err($$select private.qu_raise('tenant_deactivated')$$), 'QU010|tenant_deactivated|', 'QU010 tenant_deactivated');
select is(pg_temp.err($$select private.admin_raise('slug_taken')$$), 'AD004|slug_taken|', 'the older admin codes are unchanged');
select is(pg_temp.err($$select private.manage_raise('reauth_required')$$), 'MG017|reauth_required|', 'and the older manage code');
select is(pg_temp.err($$select private.invite_raise('member_turned_off')$$), 'IV010|member_turned_off|', 'and the older invite code');
select is(pg_temp.err($$select private.res_raise('already_started')$$), 'RS010|already_started|', 'and the older reservation code');
select is(pg_temp.err($$select private.qu_raise('invalid_subscription')$$), 'QU009|invalid_subscription|', 'and the older queue code');

-- ================================================================== baseline: A is active
select pg_temp.act_auth('00000000-0000-0000-0000-0000000000a2');
select is(private.is_member(pg_temp.ta()), true, 'active: the waiter is a member');
select is(private.has_role(pg_temp.ta(), array['waiter']::public.tenant_role[]), true, 'active: has_role');
select is((select count(*)::int from public.member_context(pg_temp.ta())), 1, 'active: member_context returns the row');
select is(pg_temp.err($$select public.pos_open_order('aaaaaaaa-0000-0000-0027-000000000001', 'aaaaaaaa-0000-0000-0027-0000000000d1', 2)$$), 'ok', 'active: the waiter opens an order');
reset role;
select is((select count(*)::int from public.orders where tenant_id = pg_temp.ta() and status = 'open'), 1, 'one open order of A');

-- ================================================================== admin_tenant_deactivation_impact (AC 13)
select pg_temp.act('00000000-0000-0000-0000-0000000000f1');
select is((select concat_ws('|', open_orders, upcoming_bookings, waiting_queue, active_staff) from public.admin_tenant_deactivation_impact(pg_temp.who(), pg_temp.ta())),
  '1|2|2|3', 'impact: 1 open order, 2 bookings from today on (not yesterday''s, not the cancelled one), 2 waiting (not the one who left), 3 active staff (not the turned-off host)');
select is((select concat_ws('|', open_orders, upcoming_bookings, waiting_queue, active_staff) from public.admin_tenant_deactivation_impact(pg_temp.who(), pg_temp.tb())),
  '0|0|0|1', 'impact: tenant B has only its owner (the counts are per tenant)');
select throws_ok($$select public.admin_tenant_deactivation_impact(pg_temp.who(), '99999999-9999-9999-9999-999999999999')$$, 'AD001', null, 'impact: an unknown tenant is not_found');
select throws_ok($$select public.admin_tenant_deactivation_impact(pg_temp.who(), null)$$, '22023', null, 'impact: a null tenant is refused');
reset role;
select is((select pg_get_function_result('public.admin_tenant_deactivation_impact(uuid,uuid)'::regprocedure)), 'TABLE(open_orders bigint, upcoming_bookings bigint, waiting_queue bigint, active_staff bigint)', 'impact returns the four counts and nothing else');

-- ================================================================== admin-only (AC 8, AC 18)
create function pg_temp.calls() returns text[] language sql as $$
  select array[
    $q$select public.admin_set_tenant_active(pg_temp.who(), 'aaaaaaaa-0000-0000-0027-000000000001', false, 'x')$q$,
    $q$select public.admin_set_tenant_active(pg_temp.who(), 'aaaaaaaa-0000-0000-0027-000000000001', true)$q$,
    $q$select public.admin_tenant_deactivation_impact(pg_temp.who(), 'aaaaaaaa-0000-0000-0027-000000000001')$q$];
$$;
select pg_temp.act('00000000-0000-0000-0000-0000000000c1');
select throws_ok(c, '42501', null, 'the tenant''s own owner is refused: ' || c) from unnest(pg_temp.calls()) c;
reset role; select pg_temp.act('00000000-0000-0000-0000-0000000000f2');
select throws_ok(c, '42501', null, 'a non-admin is refused: ' || c) from unnest(pg_temp.calls()) c;
reset role; select pg_temp.act('00000000-0000-0000-0000-0000000000b1');
select throws_ok(c, '42501', null, 'another restaurant''s owner is refused: ' || c) from unnest(pg_temp.calls()) c;
reset role; select pg_temp.act_anon();
select throws_ok(c, '42501', null, 'anon is refused: ' || c) from unnest(pg_temp.calls()) c;
reset role; select pg_temp.act_auth('00000000-0000-0000-0000-0000000000f1');
select throws_ok(c, '42501', null, 'an admin''s own session is refused (service role only): ' || c) from unnest(pg_temp.calls()) c;
reset role;
select is((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('admin_set_tenant_active', 'admin_tenant_deactivation_impact')
           and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('public', p.oid, 'execute'))), 0, 'authenticated and anon have no execute grant on the deactivation functions');
select is(pg_temp.deactivated(pg_temp.ta()), false, 'refused calls deactivated nothing');
select is((select count(*)::int from private.admin_audit where tenant_id = pg_temp.ta()), 0, 'and wrote no audit row');

-- ================================================================== validation, and the demo is refused (AC 8)
select pg_temp.act('00000000-0000-0000-0000-0000000000f1');
select is(pg_temp.err($$select public.admin_set_tenant_active(pg_temp.who(), (select id from public.tenants where slug = 'bistro'), false, 'x')$$), 'AD011|tenant_is_demo|', 'the demo tenant is refused: AD011');
select is(pg_temp.err($$select public.admin_set_tenant_active(pg_temp.who(), (select id from public.tenants where slug = 'bistro'), true)$$), 'AD011|tenant_is_demo|', 'also for a reactivation');
select throws_ok($$select public.admin_set_tenant_active(pg_temp.who(), '99999999-9999-9999-9999-999999999999', false)$$, 'AD001', null, 'an unknown tenant is not_found');
select throws_ok($$select public.admin_set_tenant_active(pg_temp.who(), null, false)$$, '22023', null, 'a null tenant is refused');
select throws_ok($$select public.admin_set_tenant_active(pg_temp.who(), 'aaaaaaaa-0000-0000-0027-000000000001', null)$$, '22023', null, 'a null flag is refused');
select is(pg_temp.err(format($$select public.admin_set_tenant_active(pg_temp.who(), 'aaaaaaaa-0000-0000-0027-000000000001', false, %L)$$, repeat('x', 201))), '22023|invalid_input|reason', 'a reason over 200 characters is refused');
reset role;
select is((select deactivated_at is null from public.tenants where slug = 'bistro'), true, 'the demo is still active');
select is(pg_temp.deactivated(pg_temp.ta()), false, 'validation errors deactivated nothing');
select is((select count(*)::int from private.admin_audit where action in ('deactivate_tenant', 'reactivate_tenant')), 0, 'and wrote no audit row');

-- ================================================================== deactivate (AC 8, AC 9)
-- live manage sessions: two of A (an owner and a manager), one of A that is already revoked, one of B
insert into private.manage_sessions (user_id, tenant_id, session_id, issued_at, last_seen_at, revoked_at) values
  ('00000000-0000-0000-0000-0000000000c1', pg_temp.ta(), '5e550000-0000-0000-0000-000000000001', now(), now(), null),
  ('00000000-0000-0000-0000-0000000000a1', pg_temp.ta(), '5e550000-0000-0000-0000-000000000002', now(), now(), null),
  ('00000000-0000-0000-0000-0000000000c1', pg_temp.ta(), '5e550000-0000-0000-0000-000000000003', now() - interval '2 hours', now() - interval '2 hours', now() - interval '1 hour'),
  ('00000000-0000-0000-0000-0000000000b1', pg_temp.tb(), '5e550000-0000-0000-0000-000000000004', now(), now(), null);
update public.tenant_members set last_seen_at = null where tenant_id = pg_temp.ta();
select is(pg_temp.live_sessions(pg_temp.ta()), 2, 'before: two live manage sessions of A');
select pg_temp.act('00000000-0000-0000-0000-0000000000f1');
select isnt(public.admin_set_tenant_active(pg_temp.who(), pg_temp.ta(), false, '  Stopped paying  '), null, 'deactivate returns the new deactivated_at');
reset role;
select is(pg_temp.deactivated(pg_temp.ta()), true, 'A is deactivated');
select is(pg_temp.audits(pg_temp.ta(), 'deactivate_tenant'), 1, 'one deactivate_tenant audit row');
select is((select details from private.admin_audit where tenant_id = pg_temp.ta() and action = 'deactivate_tenant'), '{"reason": "Stopped paying"}'::jsonb, 'its details hold the trimmed reason');
select is((select admin_user_id from private.admin_audit where tenant_id = pg_temp.ta() and action = 'deactivate_tenant'), '00000000-0000-0000-0000-0000000000f1'::uuid, 'and the admin');
select is(pg_temp.msgs('tenant:' || pg_temp.ta() || ':plan'), 1, 'one broadcast on tenant:<id>:plan');
select is(pg_temp.msgs('tenant:' || pg_temp.tb() || ':plan'), 0, 'and none for B');
select is(pg_temp.live_sessions(pg_temp.ta()), 0, 'every live manage session of A is revoked in the same transaction');
select is((select count(*)::int from private.manage_sessions where tenant_id = pg_temp.ta() and revoked_at < now() - interval '30 minutes'), 1, 'the session that was already revoked keeps its older revoked_at');
select is(pg_temp.live_sessions(pg_temp.tb()), 1, 'B''s manage session is untouched');
-- keeps every row
select is((select count(*)::int from public.orders where tenant_id = pg_temp.ta()), 1, 'the order is kept');
select is((select count(*)::int from public.tenant_members where tenant_id = pg_temp.ta()), 4, 'the staff is kept');
select is((select count(*)::int from public.reservations where tenant_id = pg_temp.ta()), 4, 'the bookings are kept (nothing is cancelled)');
select is((select count(*)::int from public.reservations where tenant_id = pg_temp.ta() and status = 'requested'), 3, 'and none was cancelled');
select is((select count(*)::int from public.queue_entries where tenant_id = pg_temp.ta() and status = 'waiting'), 2, 'the queue entries are kept (nothing is removed)');
select is((select count(*)::int from public.tenant_invites where tenant_id = pg_temp.ta()), 2, 'the invites are kept');
select is((select count(*)::int from public.notifications where tenant_id = pg_temp.ta()), 0, 'and no message was queued');
-- a repeat is a no-op
select pg_temp.act('00000000-0000-0000-0000-0000000000f1');
select isnt(public.admin_set_tenant_active(pg_temp.who(), pg_temp.ta(), false, 'again'), null, 'deactivating again returns the existing timestamp');
reset role;
select is(pg_temp.audits(pg_temp.ta(), 'deactivate_tenant'), 1, 'and writes no second audit row');
select is(pg_temp.msgs('tenant:' || pg_temp.ta() || ':plan'), 1, 'and no second broadcast');

-- ================================================================== staff lose access at once (AC 9)
select pg_temp.act_auth('00000000-0000-0000-0000-0000000000c1');
select set_config('realtime.topic', 'tenant:' || pg_temp.ta() || ':plan', true);
select is((select count(*)::int from realtime.messages), 0, 'Realtime: the owner of a deactivated tenant reads nothing on tenant:<id>:plan');
select is(private.is_member(pg_temp.ta()), false, 'deactivated: the active owner is not a member');
select is(private.has_role(pg_temp.ta(), array['owner', 'manager']::public.tenant_role[]), false, 'has_role is false');
select is((select count(*)::int from public.member_context(pg_temp.ta())), 0, 'member_context returns no row');
select is((select count(*)::int from public.tenant_members where tenant_id = pg_temp.ta()), 0, 'RLS: the owner reads no member row of A');
select is((select count(*)::int from public.orders where tenant_id = pg_temp.ta()), 0, 'RLS: and no order of A');
select is(pg_temp.err($$select * from public.manage_list_staff('aaaaaaaa-0000-0000-0027-000000000001')$$), '42501|forbidden|', 'a manage definer (manage_list_staff) refuses the owner');
select is(pg_temp.err($$select public.manage_open_session('aaaaaaaa-0000-0000-0027-000000000001', 'Right-pass-1')$$), '42501|forbidden|', 'manage_open_session refuses (no new manage session)');
select is(pg_temp.err($$select public.update_my_display_name('aaaaaaaa-0000-0000-0027-000000000001', 'New Name')$$) like '42501|%', true, 'update_my_display_name refuses');
select is(split_part(pg_temp.err($$select public.manage_invite_staff('aaaaaaaa-0000-0000-0027-000000000001', 'x@deact.test', 'waiter')$$), '|', 1), 'MG018', 'manage_invite_staff refuses a deactivated tenant: MG018');
reset role;
select pg_temp.act_auth('00000000-0000-0000-0000-0000000000a2');
select is(private.is_member(pg_temp.ta()), false, 'the waiter is not a member either');
select is(pg_temp.err($$select public.pos_open_order('aaaaaaaa-0000-0000-0027-000000000001', 'aaaaaaaa-0000-0000-0027-0000000000d1', 2)$$), '42501|forbidden|', 'a POS definer (pos_open_order) refuses the waiter');
select is(pg_temp.err($$select public.touch_member_seen('aaaaaaaa-0000-0000-0027-000000000001')$$), 'ok', 'touch_member_seen does not fail');
reset role;
select is(pg_temp.seen('00000000-0000-0000-0000-0000000000a2'), null, 'but it records nothing for a deactivated tenant');
select pg_temp.act_auth('00000000-0000-0000-0000-0000000000b1');
select is(private.is_member(pg_temp.tb()), true, 'isolation: tenant B''s owner is still a member of B');
select is((select count(*)::int from public.member_context(pg_temp.tb())), 1, 'and member_context answers for B');
select is(split_part(pg_temp.err($$select * from public.manage_list_staff('bbbbbbbb-0000-0000-0027-000000000001')$$), '|', 1), 'MG017', 'B''s owner reaches the manage session gate (MG017: no session yet), as before');
select is(pg_temp.err($$select public.pos_open_order('bbbbbbbb-0000-0000-0027-000000000001', 'bbbbbbbb-0000-0000-0027-0000000000d1', 2)$$), 'ok', 'and B''s owner opens an order in B (isolation: A''s state changes nothing here)');
reset role;
select is((select array_agg(role::text order by role::text) from (select r.role from public.tenant_members m, lateral (select m.role) r where m.tenant_id = pg_temp.ta()) q), array['host', 'manager', 'owner', 'waiter'], 'the memberships of A are still there');

-- ================================================================== invites (AC 9)
select pg_temp.act('00000000-0000-0000-0000-0000000000f1');
select is(pg_temp.err($$select public.admin_invite_owner(pg_temp.who(), 'aaaaaaaa-0000-0000-0027-000000000001', 'new.owner@deact.test')$$), 'AD010|tenant_deactivated|', 'admin_invite_owner refuses a deactivated tenant: AD010');
select is(pg_temp.err($$select * from public.admin_send_invite(pg_temp.who(), '11111111-0000-0000-0027-000000000002')$$), 'AD010|tenant_deactivated|', 'admin_send_invite too: AD010');
select is(pg_temp.err($$select public.admin_invite_owner(pg_temp.who(), 'bbbbbbbb-0000-0000-0027-000000000001', 'new.owner@deact.test')$$), 'ok', 'isolation: B still takes an owner invite');
reset role;
select pg_temp.act_auth('00000000-0000-0000-0000-0000000000e1');
select is(pg_temp.err($$select * from public.accept_invite('11111111-0000-0000-0027-000000000001', 'Ivy')$$), 'IV011|tenant_deactivated|', 'accept_invite refuses a deactivated tenant: IV011');
reset role;
select is((select count(*)::int from public.tenant_members where user_id = '00000000-0000-0000-0000-0000000000e1'), 0, 'and added no member');
select is((select accepted_at is null from public.tenant_invites where id = '11111111-0000-0000-0027-000000000001'), true, 'nor accepted the invite');

-- ================================================================== guests (AC 10, AC 11)
select pg_temp.act_anon();
select pg_temp.act('00000000-0000-0000-0000-000000000000');
select is(split_part(pg_temp.err($$select * from public.queue_join('deact-a', 'Newcomer', 2)$$), '|', 1), 'QU010', 'queue_join refuses: QU010');
select is(split_part(pg_temp.err($$select * from public.reservation_create_guest('deact-a', now() + interval '5 days', 2, 'Newcomer', '+40722000009', null, 'phone', null)$$), '|', 1), 'RS011', 'reservation_create_guest refuses: RS011');
select pg_temp.act_anon();
select is(split_part(pg_temp.err($$select * from public.reservation_availability('deact-a', current_date + 5, 2)$$), '|', 1), 'RS011', 'reservation_availability refuses: RS011');
select is(split_part(pg_temp.err($$select * from public.reservation_public_config('deact-a')$$), '|', 1), 'RS011', 'reservation_public_config refuses: RS011');
select is(split_part(pg_temp.err($$select * from public.queue_screen('deact-a')$$), '|', 1), 'QU010', 'queue_screen refuses: QU010');
select is(split_part(pg_temp.err($$select * from public.queue_status('deact-a')$$), '|', 1), 'QU010', 'queue_status refuses: QU010');
select is(split_part(pg_temp.err($$select * from public.queue_areas('deact-a')$$), '|', 1), 'QU010', 'queue_areas refuses: QU010');
select is(split_part(pg_temp.err($$select * from public.queue_eta_inputs('deact-a')$$), '|', 1), 'QU010', 'queue_eta_inputs refuses: QU010');
select is(split_part(pg_temp.err($$select * from public.queue_status('deact-b')$$), '|', 1) not in ('QU010', 'RS011'), true, 'isolation: B''s public queue answers as before');
-- the guest's own links keep working
select is((select concat_ws('|', l.status, l.party, l.first_name, l.restaurant_name, l.restaurant_phone) from public.reservation_lookup('deact-a', 'a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1') l),
  'requested|2|Ana|Deact A|+40 21 555 0001', 'reservation_lookup still works and returns the restaurant phone');
select is((select concat_ws('|', l.status, l.queue_position, l.restaurant_name, l.restaurant_phone) from public.queue_live('deact-a', 'b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1') l),
  'waiting|1|Deact A|+40 21 555 0001', 'queue_live still works and returns restaurant_phone');
select is(pg_temp.err($$select public.queue_live('deact-b', 'b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1')$$), 'QU001|not_found|', 'queue_live of another restaurant''s token is the same not_found');
select pg_temp.act('00000000-0000-0000-0000-000000000000');
select is((select public.reservation_cancel_guest('deact-a', 'a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1')), 'cancelled', 'reservation_cancel_guest still works');
select is((select public.queue_leave('deact-a', 'b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2')), 'left', 'queue_leave still works');
select pg_temp.act_anon();
reset role;
select is((select status from public.reservations where manage_token_hash = extensions.digest('a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1', 'sha256')), 'cancelled', 'the booking is cancelled');
-- no phone set: the field is null
update public.tenants set phone = null where id = pg_temp.ta();
select pg_temp.act_anon();
select is((select l.restaurant_phone is null from public.queue_live('deact-a', 'b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1') l), true, 'queue_live: restaurant_phone is null when the restaurant has no phone');
select is((select l.restaurant_phone is null from public.reservation_lookup('deact-a', 'a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2') l), true, 'reservation_lookup: the same');
reset role;
update public.tenants set phone = '+40 21 555 0001' where id = pg_temp.ta();
select is(pg_get_function_result('public.queue_live(text,text)'::regprocedure),
  'TABLE(status text, queue_position integer, groups_ahead integer, party integer, name text, joined_at timestamp with time zone, table_label text, restaurant_name text, restaurant_phone text)',
  'queue_live has restaurant_phone at the end');
select is((select (has_function_privilege('anon', p.oid, 'execute') and has_function_privilege('authenticated', p.oid, 'execute') and not has_function_privilege('service_role', p.oid, 'execute'))
           from pg_proc p where p.oid = 'public.queue_live(text,text)'::regprocedure), true, 'with the same grants as before (anon and authenticated)');
-- the exempt readers use none of the helpers that refuse a deactivated tenant
select is((select count(*)::int from pg_proc p
           where p.pronamespace = 'public'::regnamespace and p.proname in ('reservation_lookup', 'reservation_cancel_guest', 'queue_live', 'queue_leave')
             and p.prosrc ~ '(res|qu)_public_tenant'), 0, 'reservation_lookup, reservation_cancel_guest, queue_live and queue_leave do not use res_public_tenant or qu_public_tenant');
select is((select array_agg(p.proname::text order by p.proname) from pg_proc p
           where p.pronamespace = 'public'::regnamespace and p.prosrc ~ '(res|qu)_public_tenant'),
  array['queue_areas', 'queue_eta_inputs', 'queue_join', 'queue_screen', 'queue_status', 'reservation_availability', 'reservation_create_guest', 'reservation_public_config'],
  'exactly the public booking and queue entry points use the helpers that refuse (so a new public function must choose)');

-- ================================================================== reactivate (AC 8, AC 9)
select pg_temp.act('00000000-0000-0000-0000-0000000000f1');
select is(public.admin_set_tenant_active(pg_temp.who(), pg_temp.ta(), true, 'paid up'), null, 'reactivate returns null');
reset role;
select is(pg_temp.deactivated(pg_temp.ta()), false, 'A is active again');
select is(pg_temp.audits(pg_temp.ta(), 'reactivate_tenant'), 1, 'one reactivate_tenant audit row');
select is((select details from private.admin_audit where tenant_id = pg_temp.ta() and action = 'reactivate_tenant'), '{"reason": "paid up"}'::jsonb, 'with the optional reason');
select is(pg_temp.msgs('tenant:' || pg_temp.ta() || ':plan'), 2, 'a second broadcast: one per state change');
select is(pg_temp.live_sessions(pg_temp.ta()), 0, 'reactivating does not bring the revoked manage sessions back');
select pg_temp.act('00000000-0000-0000-0000-0000000000f1');
select is(public.admin_set_tenant_active(pg_temp.who(), pg_temp.ta(), true), null, 'reactivating an active tenant');
reset role;
select is(pg_temp.audits(pg_temp.ta(), 'reactivate_tenant'), 1, 'is a no-op: no second audit row');
select is(pg_temp.msgs('tenant:' || pg_temp.ta() || ':plan'), 2, 'and no broadcast');
select pg_temp.act_auth('00000000-0000-0000-0000-0000000000c1');
select set_config('realtime.topic', 'tenant:' || pg_temp.ta() || ':plan', true);
select cmp_ok((select count(*)::int from realtime.messages), '>=', 2, 'Realtime: and reads the plan channel again (the deactivation and the reactivation broadcasts)');
select is(private.is_member(pg_temp.ta()), true, 'access is back: the owner is a member');
select is((select count(*)::int from public.member_context(pg_temp.ta())), 1, 'member_context answers');
reset role;
select pg_temp.act_auth('00000000-0000-0000-0000-0000000000a2');
select is((select count(*)::int from public.orders where table_id = 'aaaaaaaa-0000-0000-0027-0000000000d1' and status = 'open'), 1, 'the table of the first order is still taken (an open order was kept)');
select is(pg_temp.err($$select public.pos_open_order('aaaaaaaa-0000-0000-0027-000000000001', 'aaaaaaaa-0000-0000-0027-0000000000d2', 2)$$), 'ok', 'and the waiter opens an order again: the POS gate is open');
select is(pg_temp.err($$select public.touch_member_seen('aaaaaaaa-0000-0000-0027-000000000001')$$), 'ok', 'touch_member_seen');
reset role;
select isnt(pg_temp.seen('00000000-0000-0000-0000-0000000000a2'), null, 'and records again');
select pg_temp.act('00000000-0000-0000-0000-0000000000f1');
select is(pg_temp.err($$select public.admin_invite_owner(pg_temp.who(), 'aaaaaaaa-0000-0000-0027-000000000001', 'new.owner2@deact.test')$$), 'ok', 'invites work again');
reset role;
select pg_temp.act_anon();
select is(split_part(pg_temp.err($$select * from public.queue_status('deact-a')$$), '|', 1) not in ('QU010', 'RS011'), true, 'the public queue answers again');
reset role;
select pg_temp.act_auth('00000000-0000-0000-0000-0000000000e1');
select is(split_part(pg_temp.err($$select * from public.accept_invite('11111111-0000-0000-0027-000000000001', 'Ivy')$$), '|', 1), 'ok', 'accept_invite works again');
reset role;

-- ================================================================== snapshots are not data, and a deactivated tenant is not deleted (AC 12)
select pg_temp.act('00000000-0000-0000-0000-0000000000f1');
select is(pg_temp.err($$select public.admin_delete_tenant(pg_temp.who(), 'aaaaaaaa-0000-0000-0027-000000000001')$$), 'AD005|tenant_not_empty|', 'a restaurant with data cannot be deleted, deactivated or not');
reset role;

-- ================================================================== the catalog check (AC 9, edit 6)
-- Every function in public or private that reads tenant_members.active (under any table alias: x.active, new.active,
-- or the bare column of a tenant_members query) must call private.tenant_is_active, or be on this allowlist with a reason.
create temp table active_readers_allowlist (fn text primary key, reason text not null check (length(btrim(reason)) > 0));
insert into active_readers_allowlist values
  ('private.staff_active_members', 'counts active staff against the plan limit: the tenant state gates nothing here'),
  ('public.admin_plan_usage', 'platform admin count of the same; the admin sees deactivated tenants'),
  ('public.manage_list_staff', 'lists staff for the manager, who already passed manage_require (is_member)'),
  ('private.staff_target', 'loads the member a staff edit targets, after the caller passed manage_require'),
  ('public.manage_set_member_active', 'the staff edit itself, behind manage_require'),
  ('public.my_membership_off', 'tells a turned-off member why; it must work for any tenant'),
  ('public.accept_invite', 'gated by IV011 (tenant_deactivated) instead'),
  ('public.manage_activity_actors', 'the activity filter''s actor list, behind manage_require'),
  ('private.seed_activity_log', 'demo seed'),
  ('private.reset_demo_tenant', 'demo reset; the demo cannot be deactivated (AD011)'),
  ('private.manage_sessions_revoke', 'trigger that revokes manage sessions when a member is turned off or demoted; it never grants'),
  ('private.gr_member_left', 'trigger that returns a member''s guest requests to open when they are turned off, demoted or removed; it never grants'),
  ('public.admin_list_tenants', 'platform admin list: owner_state; not a staff access decision'),
  ('public.admin_tenant_deactivation_impact', 'platform admin counts for the confirmation dialog (active staff); not a staff access decision'),
  ('public.admin_usage', 'platform admin usage counts (active staff); not a staff access decision'),
  ('private.snapshot_tenant_usage', 'nightly job counting active staff into the snapshot; not a staff access decision'),
  ('private.activity_actor', 'labels the actor of a write that already passed the gate; grants nothing'),
  ('private.activity_page', 'the log page''s "actor still active" flag, behind manage_require'),
  ('public.e2e_staff_tenant', 'test fixture that inserts members (service role, e2e restaurants only)');
create function pg_temp.readers() returns table (fn text, gated boolean) language sql as $$
  select n.nspname || '.' || p.proname, p.prosrc ~ 'tenant_is_active'
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname in ('public', 'private') and p.prokind = 'f'
    and (p.prosrc ~* '\m[a-z_0-9]+\.active\M' or (p.prosrc ~* 'tenant_members' and p.prosrc ~* '\mactive\M'));
$$;
select is((select coalesce(array_agg(r.fn order by r.fn), '{}') from pg_temp.readers() r where not r.gated and r.fn not in (select fn from active_readers_allowlist)),
  '{}'::text[], 'no function reads tenant_members.active without calling tenant_is_active or being on the allowlist');
select is((select array_agg(r.fn order by r.fn) from pg_temp.readers() r where r.gated),
  array['private.gr_colleagues', 'private.has_role', 'private.is_member', 'private.manage_access', 'public.manage_open_session', 'public.member_context', 'public.touch_member_seen', 'public.update_my_display_name'],
  'the gated readers are exactly is_member, has_role, member_context, manage_access, manage_open_session, touch_member_seen, update_my_display_name and gr_colleagues (the hand-off list of spec 008)');
select is((select coalesce(array_agg(a.fn order by a.fn), '{}') from active_readers_allowlist a where a.fn not in (select r.fn from pg_temp.readers() r)),
  '{}'::text[], 'every allowlist entry still reads the column (no stale entry)');
select is((select coalesce(array_agg(a.fn order by a.fn), '{}') from active_readers_allowlist a join pg_temp.readers() r on r.fn = a.fn where r.gated),
  '{}'::text[], 'and none of them needs to be on it any more (a gated function is not allowlisted)');
-- the chain that does not read the column itself reaches it
select is((select count(*)::int from pg_proc p where p.oid = 'private.manage_require(uuid,text)'::regprocedure and p.prosrc ~ 'manage_access'), 1, 'manage_require goes through manage_access');
select is((select count(*)::int from pg_proc p where p.oid = 'private.pos_require_role(uuid,tenant_role[],text)'::regprocedure and p.prosrc ~ 'has_role'), 1, 'pos_require_role goes through has_role');
-- the detector sees what it should: a probe with an unusual alias, then dropped
create function public.zz_probe_reader(p_t uuid) returns boolean language sql security definer set search_path = '' as
  $$ select exists (select 1 from public.tenant_members zz where zz.tenant_id = p_t and zz.active) $$;
select is((select r.fn from pg_temp.readers() r where r.fn = 'public.zz_probe_reader' and not r.gated), 'public.zz_probe_reader', 'the scan catches a reader with an unusual alias (zz.active)');
drop function public.zz_probe_reader(uuid);
-- the realtime policy decides through is_member
select is((select count(*)::int from pg_policies where schemaname = 'realtime' and tablename = 'messages' and not (coalesce(qual, '') ~ 'is_member|has_role' or coalesce(with_check, '') ~ 'is_member|has_role')), 0, 'every realtime.messages policy decides through is_member or has_role (so it follows tenant_is_active)');
select isnt((select count(*)::int from pg_policies where schemaname = 'realtime' and tablename = 'messages' and (qual ~ 'is_member|has_role' or with_check ~ 'is_member|has_role')), 0, 'and there is at least one');

select * from finish();
rollback;
