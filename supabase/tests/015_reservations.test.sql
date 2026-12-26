-- Spec 004 (reservations), task E1: the schema, the availability rules (mirroring SLOT_CASES and
-- PICK_TABLE_CASES of apps/web/lib/domain/reservations/cases.ts), the guest and staff functions, tenant
-- isolation, the exclusion constraint, the outbox claim, phone normalisation, admin country and the demo reset.
begin;
select no_plan();

-- ================================================================== fixtures (as postgres)
-- A: the main tenant (Full plan, 4 tables). B: another tenant. M: Menu plan (no reservations). L: one 2-seat table.
-- C0/C1/C2: availability cases (no table / one 4-seat table / 2 and 4 seats). P, P2: table choice. D: a demo tenant.
insert into auth.users (id, instance_id, aud, role, email) values
  ('00000000-0000-0000-0015-0000000000a1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'owner-a@res.local'),
  ('00000000-0000-0000-0015-0000000000a2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'manager-a@res.local'),
  ('00000000-0000-0000-0015-0000000000a3', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'host-a@res.local'),
  ('00000000-0000-0000-0015-0000000000a4', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'waiter-a@res.local'),
  ('00000000-0000-0000-0015-0000000000b1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'owner-b@res.local'),
  ('00000000-0000-0000-0015-0000000000c1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'owner-m@res.local'),
  ('00000000-0000-0000-0015-0000000000e1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'owner-l@res.local'),
  ('00000000-0000-0000-0015-0000000000f1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'admin@res.local');
insert into private.platform_admins (user_id) values ('00000000-0000-0000-0015-0000000000f1');
insert into public.tenants (id, slug, name, plan_code, phone, is_demo) values
  ('a0000000-0000-0000-0015-000000000001', 'res-a', 'Res A', 'full', '+40 21 555 0001', false),
  ('b0000000-0000-0000-0015-000000000002', 'res-b', 'Res B', 'full', null, false),
  ('e0000000-0000-0000-0015-000000000003', 'res-m', 'Res M', 'menu', null, false),
  ('1a000000-0000-0000-0015-000000000004', 'res-l', 'Res L', 'full', null, false),
  ('c0000000-0000-0000-0015-000000000007', 'res-c0', 'Res C0', 'full', null, false),
  ('c0000000-0000-0000-0015-000000000005', 'res-c1', 'Res C1', 'full', null, false),
  ('c2000000-0000-0000-0015-000000000006', 'res-c2', 'Res C2', 'full', null, false),
  ('d1000000-0000-0000-0015-000000000008', 'res-p', 'Res P', 'full', null, false),
  ('d2000000-0000-0000-0015-000000000009', 'res-p2', 'Res P2', 'full', null, false),
  ('dddddddd-0000-0000-0015-00000000000a', 'res-d', 'Res D', 'full', null, true),
  ('f0000000-0000-0000-0015-00000000000b', 'res-r', 'Res R', 'full', null, false);
insert into public.tenant_members (tenant_id, user_id, role) values
  ('a0000000-0000-0000-0015-000000000001', '00000000-0000-0000-0015-0000000000a1', 'owner'),
  ('a0000000-0000-0000-0015-000000000001', '00000000-0000-0000-0015-0000000000a2', 'manager'),
  ('a0000000-0000-0000-0015-000000000001', '00000000-0000-0000-0015-0000000000a3', 'host'),
  ('a0000000-0000-0000-0015-000000000001', '00000000-0000-0000-0015-0000000000a4', 'waiter'),
  ('b0000000-0000-0000-0015-000000000002', '00000000-0000-0000-0015-0000000000b1', 'owner'),
  ('e0000000-0000-0000-0015-000000000003', '00000000-0000-0000-0015-0000000000c1', 'owner'),
  ('1a000000-0000-0000-0015-000000000004', '00000000-0000-0000-0015-0000000000e1', 'owner');
insert into public.areas (id, tenant_id, name) values
  ('a0000000-0000-0000-0015-0000000000a1', 'a0000000-0000-0000-0015-000000000001', 'Hall A'), ('b0000000-0000-0000-0015-0000000000a1', 'b0000000-0000-0000-0015-000000000002', 'Hall B'),
  ('1a000000-0000-0000-0015-0000000000a1', '1a000000-0000-0000-0015-000000000004', 'Hall L'), ('c0000000-0000-0000-0015-0000000000a1', 'c0000000-0000-0000-0015-000000000005', 'Hall'),
  ('c2000000-0000-0000-0015-0000000000a1', 'c2000000-0000-0000-0015-000000000006', 'Hall'), ('d1000000-0000-0000-0015-0000000000a1', 'd1000000-0000-0000-0015-000000000008', 'Hall'),
  ('d2000000-0000-0000-0015-0000000000a1', 'd2000000-0000-0000-0015-000000000009', 'Hall'),
  ('f0000000-0000-0000-0015-0000000000a1', 'f0000000-0000-0000-0015-00000000000b', 'Hall');
insert into public.dining_tables (id, tenant_id, area_id, label, seats) values
  ('a0000000-0000-0000-0015-0000000000d1', 'a0000000-0000-0000-0015-000000000001', 'a0000000-0000-0000-0015-0000000000a1', 'A1', 2),
  ('a0000000-0000-0000-0015-0000000000d2', 'a0000000-0000-0000-0015-000000000001', 'a0000000-0000-0000-0015-0000000000a1', 'A2', 4),
  ('a0000000-0000-0000-0015-0000000000d3', 'a0000000-0000-0000-0015-000000000001', 'a0000000-0000-0000-0015-0000000000a1', 'A3', 4),
  ('a0000000-0000-0000-0015-0000000000d4', 'a0000000-0000-0000-0015-000000000001', 'a0000000-0000-0000-0015-0000000000a1', 'A4', 8),
  ('b0000000-0000-0000-0015-0000000000d1', 'b0000000-0000-0000-0015-000000000002', 'b0000000-0000-0000-0015-0000000000a1', 'B1', 4),
  ('1a000000-0000-0000-0015-0000000000d1', '1a000000-0000-0000-0015-000000000004', '1a000000-0000-0000-0015-0000000000a1', 'L1', 2),
  ('c0000000-0000-0000-0015-0000000000d1', 'c0000000-0000-0000-0015-000000000005', 'c0000000-0000-0000-0015-0000000000a1', 'T1', 4),
  ('c2000000-0000-0000-0015-0000000000d1', 'c2000000-0000-0000-0015-000000000006', 'c2000000-0000-0000-0015-0000000000a1', 'T1', 2),
  ('c2000000-0000-0000-0015-0000000000d2', 'c2000000-0000-0000-0015-000000000006', 'c2000000-0000-0000-0015-0000000000a1', 'T2', 4),
  -- P: table choice (a 6, b 2, c 4); P2: three 4-seat tables with ids in a known order
  ('d1000000-0000-0000-0015-0000000000d1', 'd1000000-0000-0000-0015-000000000008', 'd1000000-0000-0000-0015-0000000000a1', 'a', 6),
  ('d1000000-0000-0000-0015-0000000000d2', 'd1000000-0000-0000-0015-000000000008', 'd1000000-0000-0000-0015-0000000000a1', 'b', 2),
  ('d1000000-0000-0000-0015-0000000000d3', 'd1000000-0000-0000-0015-000000000008', 'd1000000-0000-0000-0015-0000000000a1', 'c', 4),
  ('d2000000-0000-0000-0015-0000000000d9', 'd2000000-0000-0000-0015-000000000009', 'd2000000-0000-0000-0015-0000000000a1', 't9', 4),
  ('d2000000-0000-0000-0015-0000000000d2', 'd2000000-0000-0000-0015-000000000009', 'd2000000-0000-0000-0015-0000000000a1', 't10', 4),
  ('f0000000-0000-0000-0015-0000000000d1', 'f0000000-0000-0000-0015-00000000000b', 'f0000000-0000-0000-0015-0000000000a1', 'R1', 8),
  ('d2000000-0000-0000-0015-0000000000d5', 'd2000000-0000-0000-0015-000000000009', 'd2000000-0000-0000-0015-0000000000a1', 't2', 4);
-- every weekday 10:00-23:00 for A, B, M, L (Monday = 0)
insert into public.opening_hours (tenant_id, weekday, opens_at, closes_at)
select t.id, w, '10:00', '23:00' from (values ('a0000000-0000-0000-0015-000000000001'::uuid), ('b0000000-0000-0000-0015-000000000002'), ('e0000000-0000-0000-0015-000000000003'), ('1a000000-0000-0000-0015-000000000004'), ('f0000000-0000-0000-0015-00000000000b')) t(id), generate_series(0, 6) w;

-- helpers --------------------------------------------------------------------------------------------
-- personas: act_auth (RLS applies), act_anon, act_service, act_pg (back to the superuser)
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
-- a local time on day today+n in Bucharest, as an instant
create function pg_temp.at(p_n int, p_t time) returns timestamptz language sql security definer as $$
  select private.res_local_to_utc(((now() at time zone 'Europe/Bucharest')::date + p_n) + p_t, 'Europe/Bucharest');
$$;
-- the slot with local label p_label as 'start/end/reason' (UTC, minutes), null when absent
create function pg_temp.slot(p_t uuid, p_day date, p_party int, p_now timestamptz, p_label text) returns text language sql security definer as $$
  select to_char(s.starts_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI') || '/' || to_char(s.ends_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI')
         || '/' || coalesce(s.reason, '-')
  from private.res_slots(p_t, p_day, p_party, p_now, true) s
  where to_char(s.starts_at at time zone 'Europe/Bucharest', 'HH24:MI') = p_label;
$$;
create function pg_temp.slot_count(p_t uuid, p_day date, p_party int, p_now timestamptz) returns int language sql as $$
  select count(*)::int from private.res_slots(p_t, p_day, p_party, p_now, true);
$$;
-- a booking inserted directly (as postgres)
create function pg_temp.ins(p_tenant uuid, p_table uuid, p_start timestamptz, p_end timestamptz, p_status text, p_party int default 2,
                            p_phone text default '+40722000001') returns uuid language sql as $$
  insert into public.reservations (tenant_id, starts_at, ends_at, party, name, phone, email, notify_channel, status, table_id, source, manage_token_hash)
  values (p_tenant, p_start, p_end, p_party, 'Direct Guest', p_phone, 'direct@example.com', 'email', p_status, p_table, 'staff', extensions.digest(gen_random_uuid()::text, 'sha256'))
  returning id;
$$;
create function pg_temp.n(p_sql text) returns int language plpgsql as $$
declare v int;
begin execute p_sql into v; return v; end $$;
-- the Realtime messages of a topic, newest last
-- the outcome of a statement: 'sqlstate|message|detail', or 'ok'
create function pg_temp.err(p_sql text) returns text language plpgsql as $$
declare s text; m text; d text;
begin
  execute p_sql;
  return 'ok';
exception when others then
  get stacked diagnostics s = returned_sqlstate, m = message_text, d = pg_exception_detail;
  return s || '|' || m || '|' || d;
end $$;
-- the reservation behind a token kept in ctx
create function pg_temp.rid(p_key text) returns uuid language sql security definer as $$
  select r.id from public.reservations r where r.manage_token_hash = extensions.digest((select v from ctx where k = p_key), 'sha256');
$$;
-- claim notifications like `deliver` does; the number of rows claimed
create function pg_temp.claim(p_ids uuid[]) returns int language plpgsql as $$
declare n int;
begin
  update public.notifications set status = 'sending', attempts = attempts + 1 where id = any (p_ids) and status = 'queued';
  get diagnostics n = row_count;
  return n;
end $$;

-- ================================================================== grants and structure
select is((select count(*)::int from pg_extension e join pg_namespace n on n.oid = e.extnamespace
           where e.extname = 'btree_gist' and n.nspname = 'extensions'), 1, 'btree_gist is installed in the extensions schema');
select is((select country from public.tenants where id = 'a0000000-0000-0000-0015-000000000001'), 'RO', 'tenants.country defaults to RO');
select is(has_column_privilege('authenticated', 'public.tenants', 'country', 'select'), false, 'authenticated cannot read tenants.country');
select is(has_column_privilege('anon', 'public.tenants', 'country', 'select'), false, 'anon cannot read tenants.country');
select is(has_column_privilege('authenticated', 'public.tenants', 'country', 'update'), false, 'nobody updates tenants.country from a client');
select is(has_column_privilege('authenticated', 'public.reservations', 'manage_token_hash', 'select'), false, 'the token hash is not readable by clients');
select is(has_column_privilege('authenticated', 'public.reservations', 'status', 'select'), true, 'staff read the other reservation columns');
select is((select count(*)::int from unnest(array['public.reservations', 'public.reservation_events', 'public.reservation_settings', 'public.notifications']) t
           where has_table_privilege('authenticated', t, 'insert') or has_table_privilege('authenticated', t, 'update')
              or has_table_privilege('authenticated', t, 'delete') or has_table_privilege('authenticated', t, 'truncate')), 0, 'clients have no write privilege on the four tables');
select is((select count(*)::int from unnest(array['public.reservations', 'public.reservation_events', 'public.reservation_settings', 'public.notifications']) t
           where has_table_privilege('anon', t, 'select')), 0, 'anon cannot select from the four tables');
select is((select count(*)::int from pg_tables where schemaname = 'public' and tablename in ('reservations', 'reservation_events', 'reservation_settings', 'notifications') and rowsecurity), 4, 'RLS is on for all four tables');
-- service_role (the deliver job): read, and update four columns of notifications
select is(has_table_privilege('service_role', 'public.notifications', 'select'), true, 'service_role reads notifications');
select is(has_table_privilege('service_role', 'public.notifications', 'insert') or has_table_privilege('service_role', 'public.notifications', 'delete'), false, 'service_role cannot insert or delete notifications');
select is((select count(*)::int from unnest(array['status', 'attempts', 'last_error', 'sent_at']) c where has_column_privilege('service_role', 'public.notifications', c, 'update')), 4, 'service_role updates status, attempts, last_error and sent_at');
select is((select count(*)::int from unnest(array['tenant_id', 'reservation_id', 'channel', 'recipient', 'template', 'params', 'created_at']) c where has_column_privilege('service_role', 'public.notifications', c, 'update')), 0, 'and no other column');
select is((select count(*)::int from unnest(array['public.reservations', 'public.reservation_events', 'public.reservation_settings']) t
           where has_table_privilege('service_role', t, 'insert') or has_table_privilege('service_role', t, 'update')
              or has_table_privilege('service_role', t, 'delete') or has_table_privilege('service_role', t, 'truncate')), 0, 'service_role cannot write the other three tables either');
select is(has_column_privilege('service_role', 'public.reservations', 'manage_token_hash', 'select'), false, 'service_role cannot read the token hash');
select is(has_column_privilege('service_role', 'public.reservations', 'name', 'select'), true, 'but reads the rest of the reservation, to render a message');
-- function grants
select is((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'reservation\_%' and has_function_privilege('anon', p.oid, 'execute')), 3, 'anon executes exactly the three public reads (the two guest writes are server-only, #255)');
select is((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'reservation\_%' and has_function_privilege('authenticated', p.oid, 'execute')), 16, 'authenticated executes the three public reads and thirteen staff functions (erase guest details is the thirteenth)');
select is((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'reservation\_%' and has_function_privilege('service_role', p.oid, 'execute')), 2, 'service_role executes only the two guest writes (reservation_create_guest, reservation_cancel_guest)');
select is((select count(*)::int from pg_proc p where p.pronamespace = 'private'::regnamespace and p.proname like 'res\_%'
           and (has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('anon', p.oid, 'execute'))), 0, 'no private helper is executable by clients');
-- the read policies use has_role (not is_member): a role outside the four sees nothing (spec 006's kitchen role)
select is((select count(*)::int from pg_policies where schemaname = 'public' and tablename in ('reservations', 'reservation_events', 'reservation_settings', 'notifications')
           and cmd = 'SELECT' and qual like '%has_role%' and qual not like '%is_member%' and qual like '%owner%manager%host%waiter%' and qual like '%tenant_has_feature%'), 4, 'the four read policies use has_role(owner, manager, host, waiter) and the feature');
select is((select count(*)::int from pg_policies where schemaname = 'public' and tablename in ('reservations', 'reservation_events', 'reservation_settings', 'notifications') and cmd <> 'SELECT'), 0, 'there is no write policy');
-- defaults of a missing settings row equal the table defaults
insert into public.reservation_settings (tenant_id) values ('d2000000-0000-0000-0015-000000000009');
select is((select (s.duration, s.min_lead, s.horizon_days, s.max_party, s.auto_confirm_max, s.accepting)::text from public.reservation_settings s where s.tenant_id = 'd2000000-0000-0000-0015-000000000009'),
          (select (s.duration, s.min_lead, s.horizon_days, s.max_party, s.auto_confirm_max, s.accepting)::text from private.res_settings('d1000000-0000-0000-0015-000000000008') s), 'private.res_settings defaults equal the column defaults');
delete from public.reservation_settings where tenant_id = 'd2000000-0000-0000-0015-000000000009';

-- ================================================================== phone normalisation (mirror of packages/shared phone.ts)
select is(private.normalize_phone('0721234567', 'RO'), '+40721234567', 'phone: national RO');
select is(private.normalize_phone('+40 721 234 567', 'RO'), '+40721234567', 'phone: + input');
select is(private.normalize_phone('0040721234567', 'RO'), '+40721234567', 'phone: 00 prefix');
select is(private.normalize_phone('+40 0721 234 567', 'RO'), '+40721234567', 'phone: a stray trunk 0 after the code is dropped');
select is(private.normalize_phone('06 30 123 4567', 'HU'), '+36301234567', 'phone: HU trunk 06');
select is(private.normalize_phone('+44 7911 123456', 'RO'), '+447911123456', 'phone: another country with +');
select is(private.normalize_phone('+1 202 555 0123', 'RO'), '+12025550123', 'phone: a code without a rule is taken as it is');
select is(private.normalize_phone('072123456', 'RO'), null, 'phone: too short for RO');
select is(private.normalize_phone('07212345678', 'RO'), null, 'phone: too long for RO');
select is(private.normalize_phone('07a1234567', 'RO'), null, 'phone: letters refused');
select is(private.normalize_phone('(0721) 234-567', 'RO'), null, 'phone: only digits, spaces and + are accepted');
select is(private.normalize_phone('', 'RO'), null, 'phone: empty');
select is(private.normalize_phone('+0721234567', 'RO'), null, 'phone: + then 0');
select is(private.normalize_phone('0721234567', 'XX'), null, 'phone: unknown default country');

-- ================================================================== availability: cases of cases.ts
-- C2 bookings: t1 booked 15:00-17:00Z, t2 seated 16:00-18:00Z; cancelled, declined, no_show and requested never block
select pg_temp.ins('c2000000-0000-0000-0015-000000000006', 'c2000000-0000-0000-0015-0000000000d1', timestamptz '2027-06-16T15:00Z', timestamptz '2027-06-16T17:00Z', 'booked');
select pg_temp.ins('c2000000-0000-0000-0015-000000000006', 'c2000000-0000-0000-0015-0000000000d2', timestamptz '2027-06-16T16:00Z', timestamptz '2027-06-16T18:00Z', 'seated');
select pg_temp.ins('c2000000-0000-0000-0015-000000000006', 'c2000000-0000-0000-0015-0000000000d2', timestamptz '2027-06-16T13:00Z', timestamptz '2027-06-16T15:00Z', 'cancelled');
select pg_temp.ins('c2000000-0000-0000-0015-000000000006', 'c2000000-0000-0000-0015-0000000000d2', timestamptz '2027-06-16T14:00Z', timestamptz '2027-06-16T16:00Z', 'declined');
select pg_temp.ins('c2000000-0000-0000-0015-000000000006', 'c2000000-0000-0000-0015-0000000000d2', timestamptz '2027-06-16T14:00Z', timestamptz '2027-06-16T16:00Z', 'no_show');
select pg_temp.ins('c2000000-0000-0000-0015-000000000006', null, timestamptz '2027-06-16T13:00Z', timestamptz '2027-06-16T21:00Z' - interval '3 hours', 'requested');
-- case: overnight 18:00-02:00
delete from public.opening_hours where tenant_id = 'c0000000-0000-0000-0015-000000000005';
insert into public.opening_hours (tenant_id, weekday, opens_at, closes_at) values ('c0000000-0000-0000-0015-000000000005', 4, '18:00', '02:00');
select is(pg_temp.slot_count('c0000000-0000-0000-0015-000000000005', date '2027-06-18', 2, timestamptz '2027-06-10T00:00:00Z'), 32, 'slots: overnight 18:00-02:00: count');
select is(pg_temp.slot('c0000000-0000-0000-0015-000000000005', date '2027-06-18', 2, timestamptz '2027-06-10T00:00:00Z', '18:00'), '2027-06-18T15:00/2027-06-18T17:00/-', 'slots: overnight 18:00-02:00: 18:00');
select is(pg_temp.slot('c0000000-0000-0000-0015-000000000005', date '2027-06-18', 2, timestamptz '2027-06-10T00:00:00Z', '23:45'), '2027-06-18T20:45/2027-06-18T22:45/-', 'slots: overnight 18:00-02:00: 23:45');
select is(pg_temp.slot('c0000000-0000-0000-0015-000000000005', date '2027-06-18', 2, timestamptz '2027-06-10T00:00:00Z', '00:00'), '2027-06-18T21:00/2027-06-18T23:00/-', 'slots: overnight 18:00-02:00: 00:00');
select is(pg_temp.slot('c0000000-0000-0000-0015-000000000005', date '2027-06-18', 2, timestamptz '2027-06-10T00:00:00Z', '00:15'), '2027-06-18T21:15/2027-06-18T23:15/closed', 'slots: overnight 18:00-02:00: 00:15');
select is(pg_temp.slot('c0000000-0000-0000-0015-000000000005', date '2027-06-18', 2, timestamptz '2027-06-10T00:00:00Z', '00:30'), '2027-06-18T21:30/2027-06-18T23:30/closed', 'slots: overnight 18:00-02:00: 00:30');
select is(pg_temp.slot('c0000000-0000-0000-0015-000000000005', date '2027-06-18', 2, timestamptz '2027-06-10T00:00:00Z', '01:45'), '2027-06-18T22:45/2027-06-19T00:45/closed', 'slots: overnight 18:00-02:00: 01:45');
select is(pg_temp.slot('c0000000-0000-0000-0015-000000000005', date '2027-06-18', 2, timestamptz '2027-06-10T00:00:00Z', '02:00'), null, 'slots: overnight 18:00-02:00: 02:00 is absent');
select is(pg_temp.slot('c0000000-0000-0000-0015-000000000005', date '2027-06-18', 2, timestamptz '2027-06-10T00:00:00Z', '17:45'), null, 'slots: overnight 18:00-02:00: 17:45 is absent');
-- case: day after an overnight row has no slots
delete from public.opening_hours where tenant_id = 'c0000000-0000-0000-0015-000000000005';
insert into public.opening_hours (tenant_id, weekday, opens_at, closes_at) values ('c0000000-0000-0000-0015-000000000005', 4, '18:00', '02:00');
select is(pg_temp.slot_count('c0000000-0000-0000-0015-000000000005', date '2027-06-19', 2, timestamptz '2027-06-10T00:00:00Z'), 0, 'slots: day after an overnight row has no slots: count');
-- case: spring DST night
delete from public.opening_hours where tenant_id = 'c0000000-0000-0000-0015-000000000005';
insert into public.opening_hours (tenant_id, weekday, opens_at, closes_at) values ('c0000000-0000-0000-0015-000000000005', 5, '22:00', '06:00');
select is(pg_temp.slot_count('c0000000-0000-0000-0015-000000000005', date '2027-03-27', 2, timestamptz '2027-03-20T00:00:00Z'), 28, 'slots: spring DST night: count');
select is(pg_temp.slot('c0000000-0000-0000-0015-000000000005', date '2027-03-27', 2, timestamptz '2027-03-20T00:00:00Z', '22:00'), '2027-03-27T20:00/2027-03-27T22:00/-', 'slots: spring DST night: 22:00');
select is(pg_temp.slot('c0000000-0000-0000-0015-000000000005', date '2027-03-27', 2, timestamptz '2027-03-20T00:00:00Z', '02:00'), '2027-03-28T00:00/2027-03-28T02:00/-', 'slots: spring DST night: 02:00');
select is(pg_temp.slot('c0000000-0000-0000-0015-000000000005', date '2027-03-27', 2, timestamptz '2027-03-20T00:00:00Z', '02:45'), '2027-03-28T00:45/2027-03-28T02:45/-', 'slots: spring DST night: 02:45');
select is(pg_temp.slot('c0000000-0000-0000-0015-000000000005', date '2027-03-27', 2, timestamptz '2027-03-20T00:00:00Z', '04:00'), '2027-03-28T01:00/2027-03-28T03:00/-', 'slots: spring DST night: 04:00');
select is(pg_temp.slot('c0000000-0000-0000-0015-000000000005', date '2027-03-27', 2, timestamptz '2027-03-20T00:00:00Z', '04:15'), '2027-03-28T01:15/2027-03-28T03:15/closed', 'slots: spring DST night: 04:15');
select is(pg_temp.slot('c0000000-0000-0000-0015-000000000005', date '2027-03-27', 2, timestamptz '2027-03-20T00:00:00Z', '03:00'), null, 'slots: spring DST night: 03:00 is absent');
select is(pg_temp.slot('c0000000-0000-0000-0015-000000000005', date '2027-03-27', 2, timestamptz '2027-03-20T00:00:00Z', '03:15'), null, 'slots: spring DST night: 03:15 is absent');
select is(pg_temp.slot('c0000000-0000-0000-0015-000000000005', date '2027-03-27', 2, timestamptz '2027-03-20T00:00:00Z', '03:30'), null, 'slots: spring DST night: 03:30 is absent');
select is(pg_temp.slot('c0000000-0000-0000-0015-000000000005', date '2027-03-27', 2, timestamptz '2027-03-20T00:00:00Z', '03:45'), null, 'slots: spring DST night: 03:45 is absent');
-- case: autumn DST night
delete from public.opening_hours where tenant_id = 'c0000000-0000-0000-0015-000000000005';
insert into public.opening_hours (tenant_id, weekday, opens_at, closes_at) values ('c0000000-0000-0000-0015-000000000005', 5, '22:00', '06:00');
select is(pg_temp.slot_count('c0000000-0000-0000-0015-000000000005', date '2027-10-30', 2, timestamptz '2027-10-20T00:00:00Z'), 32, 'slots: autumn DST night: count');
select is(pg_temp.slot('c0000000-0000-0000-0015-000000000005', date '2027-10-30', 2, timestamptz '2027-10-20T00:00:00Z', '22:00'), '2027-10-30T19:00/2027-10-30T21:00/-', 'slots: autumn DST night: 22:00');
select is(pg_temp.slot('c0000000-0000-0000-0015-000000000005', date '2027-10-30', 2, timestamptz '2027-10-20T00:00:00Z', '02:45'), '2027-10-30T23:45/2027-10-31T01:45/-', 'slots: autumn DST night: 02:45');
select is(pg_temp.slot('c0000000-0000-0000-0015-000000000005', date '2027-10-30', 2, timestamptz '2027-10-20T00:00:00Z', '03:00'), '2027-10-31T00:00/2027-10-31T02:00/-', 'slots: autumn DST night: 03:00');
select is(pg_temp.slot('c0000000-0000-0000-0015-000000000005', date '2027-10-30', 2, timestamptz '2027-10-20T00:00:00Z', '03:45'), '2027-10-31T00:45/2027-10-31T02:45/-', 'slots: autumn DST night: 03:45');
select is(pg_temp.slot('c0000000-0000-0000-0015-000000000005', date '2027-10-30', 2, timestamptz '2027-10-20T00:00:00Z', '04:00'), '2027-10-31T02:00/2027-10-31T04:00/-', 'slots: autumn DST night: 04:00');
select is(pg_temp.slot('c0000000-0000-0000-0015-000000000005', date '2027-10-30', 2, timestamptz '2027-10-20T00:00:00Z', '04:15'), '2027-10-31T02:15/2027-10-31T04:15/closed', 'slots: autumn DST night: 04:15');
-- case: reasons past, too_soon, free at now + min_lead
delete from public.opening_hours where tenant_id = 'c0000000-0000-0000-0015-000000000005';
insert into public.opening_hours (tenant_id, weekday, opens_at, closes_at) values ('c0000000-0000-0000-0015-000000000005', 2, '10:00', '23:00'), ('c0000000-0000-0000-0015-000000000005', 3, '10:00', '23:00');
select is(pg_temp.slot_count('c0000000-0000-0000-0015-000000000005', date '2027-06-16', 2, timestamptz '2027-06-16T09:00:00Z'), 52, 'slots: reasons past, too_soon, free at now + min_lead: count');
select is(pg_temp.slot('c0000000-0000-0000-0015-000000000005', date '2027-06-16', 2, timestamptz '2027-06-16T09:00:00Z', '10:00'), '2027-06-16T07:00/2027-06-16T09:00/past', 'slots: reasons past, too_soon, free at now + min_lead: 10:00');
select is(pg_temp.slot('c0000000-0000-0000-0015-000000000005', date '2027-06-16', 2, timestamptz '2027-06-16T09:00:00Z', '11:45'), '2027-06-16T08:45/2027-06-16T10:45/past', 'slots: reasons past, too_soon, free at now + min_lead: 11:45');
select is(pg_temp.slot('c0000000-0000-0000-0015-000000000005', date '2027-06-16', 2, timestamptz '2027-06-16T09:00:00Z', '12:00'), '2027-06-16T09:00/2027-06-16T11:00/too_soon', 'slots: reasons past, too_soon, free at now + min_lead: 12:00');
select is(pg_temp.slot('c0000000-0000-0000-0015-000000000005', date '2027-06-16', 2, timestamptz '2027-06-16T09:00:00Z', '12:45'), '2027-06-16T09:45/2027-06-16T11:45/too_soon', 'slots: reasons past, too_soon, free at now + min_lead: 12:45');
select is(pg_temp.slot('c0000000-0000-0000-0015-000000000005', date '2027-06-16', 2, timestamptz '2027-06-16T09:00:00Z', '13:00'), '2027-06-16T10:00/2027-06-16T12:00/-', 'slots: reasons past, too_soon, free at now + min_lead: 13:00');
select is(pg_temp.slot('c0000000-0000-0000-0015-000000000005', date '2027-06-16', 2, timestamptz '2027-06-16T09:00:00Z', '20:45'), '2027-06-16T17:45/2027-06-16T19:45/-', 'slots: reasons past, too_soon, free at now + min_lead: 20:45');
select is(pg_temp.slot('c0000000-0000-0000-0015-000000000005', date '2027-06-16', 2, timestamptz '2027-06-16T09:00:00Z', '21:00'), '2027-06-16T18:00/2027-06-16T20:00/-', 'slots: reasons past, too_soon, free at now + min_lead: 21:00');
select is(pg_temp.slot('c0000000-0000-0000-0015-000000000005', date '2027-06-16', 2, timestamptz '2027-06-16T09:00:00Z', '21:15'), '2027-06-16T18:15/2027-06-16T20:15/closed', 'slots: reasons past, too_soon, free at now + min_lead: 21:15');
select is(pg_temp.slot('c0000000-0000-0000-0015-000000000005', date '2027-06-16', 2, timestamptz '2027-06-16T09:00:00Z', '09:45'), null, 'slots: reasons past, too_soon, free at now + min_lead: 09:45 is absent');
select is(pg_temp.slot('c0000000-0000-0000-0015-000000000005', date '2027-06-16', 2, timestamptz '2027-06-16T09:00:00Z', '23:00'), null, 'slots: reasons past, too_soon, free at now + min_lead: 23:00 is absent');
-- case: closing boundary
delete from public.opening_hours where tenant_id = 'c0000000-0000-0000-0015-000000000005';
insert into public.opening_hours (tenant_id, weekday, opens_at, closes_at) values ('c0000000-0000-0000-0015-000000000005', 2, '10:00', '23:00'), ('c0000000-0000-0000-0015-000000000005', 3, '10:00', '23:00');
select is(pg_temp.slot_count('c0000000-0000-0000-0015-000000000005', date '2027-06-16', 2, timestamptz '2027-06-15T00:00:00Z'), 52, 'slots: closing boundary: count');
select is(pg_temp.slot('c0000000-0000-0000-0015-000000000005', date '2027-06-16', 2, timestamptz '2027-06-15T00:00:00Z', '21:00'), '2027-06-16T18:00/2027-06-16T20:00/-', 'slots: closing boundary: 21:00');
select is(pg_temp.slot('c0000000-0000-0000-0015-000000000005', date '2027-06-16', 2, timestamptz '2027-06-15T00:00:00Z', '21:15'), '2027-06-16T18:15/2027-06-16T20:15/closed', 'slots: closing boundary: 21:15');
select is(pg_temp.slot('c0000000-0000-0000-0015-000000000005', date '2027-06-16', 2, timestamptz '2027-06-15T00:00:00Z', '22:45'), '2027-06-16T19:45/2027-06-16T21:45/closed', 'slots: closing boundary: 22:45');
-- case: precedence: past and too_soon win over closed
delete from public.opening_hours where tenant_id = 'c0000000-0000-0000-0015-000000000005';
insert into public.opening_hours (tenant_id, weekday, opens_at, closes_at) values ('c0000000-0000-0000-0015-000000000005', 2, '10:00', '23:00'), ('c0000000-0000-0000-0015-000000000005', 3, '10:00', '23:00');
select is(pg_temp.slot_count('c0000000-0000-0000-0015-000000000005', date '2027-06-16', 2, timestamptz '2027-06-16T19:30:00Z'), 52, 'slots: precedence: past and too_soon win over closed: count');
select is(pg_temp.slot('c0000000-0000-0000-0015-000000000005', date '2027-06-16', 2, timestamptz '2027-06-16T19:30:00Z', '22:00'), '2027-06-16T19:00/2027-06-16T21:00/past', 'slots: precedence: past and too_soon win over closed: 22:00');
select is(pg_temp.slot('c0000000-0000-0000-0015-000000000005', date '2027-06-16', 2, timestamptz '2027-06-16T19:30:00Z', '22:45'), '2027-06-16T19:45/2027-06-16T21:45/too_soon', 'slots: precedence: past and too_soon win over closed: 22:45');
-- case: closing time inside the spring gap
delete from public.opening_hours where tenant_id = 'c0000000-0000-0000-0015-000000000005';
insert into public.opening_hours (tenant_id, weekday, opens_at, closes_at) values ('c0000000-0000-0000-0015-000000000005', 5, '22:00', '03:30');
select is(pg_temp.slot_count('c0000000-0000-0000-0015-000000000005', date '2027-03-27', 2, timestamptz '2027-03-20T00:00:00Z'), 20, 'slots: closing time inside the spring gap: count');
select is(pg_temp.slot('c0000000-0000-0000-0015-000000000005', date '2027-03-27', 2, timestamptz '2027-03-20T00:00:00Z', '00:30'), '2027-03-27T22:30/2027-03-28T00:30/-', 'slots: closing time inside the spring gap: 00:30');
select is(pg_temp.slot('c0000000-0000-0000-0015-000000000005', date '2027-03-27', 2, timestamptz '2027-03-20T00:00:00Z', '00:45'), '2027-03-27T22:45/2027-03-28T00:45/closed', 'slots: closing time inside the spring gap: 00:45');
-- case: closing time inside the repeated autumn hour
delete from public.opening_hours where tenant_id = 'c0000000-0000-0000-0015-000000000005';
insert into public.opening_hours (tenant_id, weekday, opens_at, closes_at) values ('c0000000-0000-0000-0015-000000000005', 5, '22:00', '03:30');
select is(pg_temp.slot_count('c0000000-0000-0000-0015-000000000005', date '2027-10-30', 2, timestamptz '2027-10-20T00:00:00Z'), 22, 'slots: closing time inside the repeated autumn hour: count');
select is(pg_temp.slot('c0000000-0000-0000-0015-000000000005', date '2027-10-30', 2, timestamptz '2027-10-20T00:00:00Z', '01:30'), '2027-10-30T22:30/2027-10-31T00:30/-', 'slots: closing time inside the repeated autumn hour: 01:30');
select is(pg_temp.slot('c0000000-0000-0000-0015-000000000005', date '2027-10-30', 2, timestamptz '2027-10-20T00:00:00Z', '01:45'), '2027-10-30T22:45/2027-10-31T00:45/closed', 'slots: closing time inside the repeated autumn hour: 01:45');
-- case: a whole past day is past
delete from public.opening_hours where tenant_id = 'c0000000-0000-0000-0015-000000000005';
insert into public.opening_hours (tenant_id, weekday, opens_at, closes_at) values ('c0000000-0000-0000-0015-000000000005', 2, '10:00', '23:00'), ('c0000000-0000-0000-0015-000000000005', 3, '10:00', '23:00');
select is(pg_temp.slot_count('c0000000-0000-0000-0015-000000000005', date '2027-06-09', 2, timestamptz '2027-06-16T09:00:00Z'), 52, 'slots: a whole past day is past: count');
select is(pg_temp.slot('c0000000-0000-0000-0015-000000000005', date '2027-06-09', 2, timestamptz '2027-06-16T09:00:00Z', '12:00'), '2027-06-09T09:00/2027-06-09T11:00/past', 'slots: a whole past day is past: 12:00');
-- case: horizon: today + 14 is open
delete from public.opening_hours where tenant_id = 'c0000000-0000-0000-0015-000000000005';
insert into public.opening_hours (tenant_id, weekday, opens_at, closes_at) values ('c0000000-0000-0000-0015-000000000005', 2, '10:00', '23:00'), ('c0000000-0000-0000-0015-000000000005', 3, '10:00', '23:00');
select is(pg_temp.slot_count('c0000000-0000-0000-0015-000000000005', date '2027-06-30', 2, timestamptz '2027-06-16T09:00:00Z'), 52, 'slots: horizon: today + 14 is open: count');
select is(pg_temp.slot('c0000000-0000-0000-0015-000000000005', date '2027-06-30', 2, timestamptz '2027-06-16T09:00:00Z', '12:00'), '2027-06-30T09:00/2027-06-30T11:00/-', 'slots: horizon: today + 14 is open: 12:00');
-- case: horizon: 15 days ahead is closed
delete from public.opening_hours where tenant_id = 'c0000000-0000-0000-0015-000000000005';
insert into public.opening_hours (tenant_id, weekday, opens_at, closes_at) values ('c0000000-0000-0000-0015-000000000005', 2, '10:00', '23:00'), ('c0000000-0000-0000-0015-000000000005', 3, '10:00', '23:00');
select is(pg_temp.slot_count('c0000000-0000-0000-0015-000000000005', date '2027-07-01', 2, timestamptz '2027-06-16T09:00:00Z'), 52, 'slots: horizon: 15 days ahead is closed: count');
select is(pg_temp.slot('c0000000-0000-0000-0015-000000000005', date '2027-07-01', 2, timestamptz '2027-06-16T09:00:00Z', '12:00'), '2027-07-01T09:00/2027-07-01T11:00/closed', 'slots: horizon: 15 days ahead is closed: 12:00');
-- case: capacity and overlap, party 2
delete from public.opening_hours where tenant_id = 'c2000000-0000-0000-0015-000000000006';
insert into public.opening_hours (tenant_id, weekday, opens_at, closes_at) values ('c2000000-0000-0000-0015-000000000006', 2, '10:00', '23:00'), ('c2000000-0000-0000-0015-000000000006', 3, '10:00', '23:00');
select is(pg_temp.slot_count('c2000000-0000-0000-0015-000000000006', date '2027-06-16', 2, timestamptz '2027-06-15T00:00:00Z'), 52, 'slots: capacity and overlap, party 2: count');
select is(pg_temp.slot('c2000000-0000-0000-0015-000000000006', date '2027-06-16', 2, timestamptz '2027-06-15T00:00:00Z', '16:00'), '2027-06-16T13:00/2027-06-16T15:00/-', 'slots: capacity and overlap, party 2: 16:00');
select is(pg_temp.slot('c2000000-0000-0000-0015-000000000006', date '2027-06-16', 2, timestamptz '2027-06-15T00:00:00Z', '17:00'), '2027-06-16T14:00/2027-06-16T16:00/-', 'slots: capacity and overlap, party 2: 17:00');
select is(pg_temp.slot('c2000000-0000-0000-0015-000000000006', date '2027-06-16', 2, timestamptz '2027-06-15T00:00:00Z', '18:00'), '2027-06-16T15:00/2027-06-16T17:00/full', 'slots: capacity and overlap, party 2: 18:00');
select is(pg_temp.slot('c2000000-0000-0000-0015-000000000006', date '2027-06-16', 2, timestamptz '2027-06-15T00:00:00Z', '19:30'), '2027-06-16T16:30/2027-06-16T18:30/full', 'slots: capacity and overlap, party 2: 19:30');
select is(pg_temp.slot('c2000000-0000-0000-0015-000000000006', date '2027-06-16', 2, timestamptz '2027-06-15T00:00:00Z', '20:00'), '2027-06-16T17:00/2027-06-16T19:00/-', 'slots: capacity and overlap, party 2: 20:00');
-- case: capacity and overlap, party 3
delete from public.opening_hours where tenant_id = 'c2000000-0000-0000-0015-000000000006';
insert into public.opening_hours (tenant_id, weekday, opens_at, closes_at) values ('c2000000-0000-0000-0015-000000000006', 2, '10:00', '23:00'), ('c2000000-0000-0000-0015-000000000006', 3, '10:00', '23:00');
select is(pg_temp.slot_count('c2000000-0000-0000-0015-000000000006', date '2027-06-16', 3, timestamptz '2027-06-15T00:00:00Z'), 52, 'slots: capacity and overlap, party 3: count');
select is(pg_temp.slot('c2000000-0000-0000-0015-000000000006', date '2027-06-16', 3, timestamptz '2027-06-15T00:00:00Z', '16:00'), '2027-06-16T13:00/2027-06-16T15:00/-', 'slots: capacity and overlap, party 3: 16:00');
select is(pg_temp.slot('c2000000-0000-0000-0015-000000000006', date '2027-06-16', 3, timestamptz '2027-06-15T00:00:00Z', '17:00'), '2027-06-16T14:00/2027-06-16T16:00/-', 'slots: capacity and overlap, party 3: 17:00');
select is(pg_temp.slot('c2000000-0000-0000-0015-000000000006', date '2027-06-16', 3, timestamptz '2027-06-15T00:00:00Z', '17:15'), '2027-06-16T14:15/2027-06-16T16:15/full', 'slots: capacity and overlap, party 3: 17:15');
select is(pg_temp.slot('c2000000-0000-0000-0015-000000000006', date '2027-06-16', 3, timestamptz '2027-06-15T00:00:00Z', '20:00'), '2027-06-16T17:00/2027-06-16T19:00/full', 'slots: capacity and overlap, party 3: 20:00');
select is(pg_temp.slot('c2000000-0000-0000-0015-000000000006', date '2027-06-16', 3, timestamptz '2027-06-15T00:00:00Z', '21:00'), '2027-06-16T18:00/2027-06-16T20:00/-', 'slots: capacity and overlap, party 3: 21:00');
-- case: biggest-table limit
delete from public.opening_hours where tenant_id = 'c2000000-0000-0000-0015-000000000006';
insert into public.opening_hours (tenant_id, weekday, opens_at, closes_at) values ('c2000000-0000-0000-0015-000000000006', 2, '10:00', '23:00'), ('c2000000-0000-0000-0015-000000000006', 3, '10:00', '23:00');
select is(pg_temp.slot_count('c2000000-0000-0000-0015-000000000006', date '2027-06-16', 5, timestamptz '2027-06-15T00:00:00Z'), 52, 'slots: biggest-table limit: count');
select is(pg_temp.slot('c2000000-0000-0000-0015-000000000006', date '2027-06-16', 5, timestamptz '2027-06-15T00:00:00Z', '12:00'), '2027-06-16T09:00/2027-06-16T11:00/full', 'slots: biggest-table limit: 12:00');
select is(pg_temp.slot('c2000000-0000-0000-0015-000000000006', date '2027-06-16', 5, timestamptz '2027-06-15T00:00:00Z', '21:00'), '2027-06-16T18:00/2027-06-16T20:00/full', 'slots: biggest-table limit: 21:00');
select is(pg_temp.slot('c2000000-0000-0000-0015-000000000006', date '2027-06-16', 5, timestamptz '2027-06-15T00:00:00Z', '22:15'), '2027-06-16T19:15/2027-06-16T21:15/closed', 'slots: biggest-table limit: 22:15');
-- case: no table at all
delete from public.opening_hours where tenant_id = 'c0000000-0000-0000-0015-000000000007';
insert into public.opening_hours (tenant_id, weekday, opens_at, closes_at) values ('c0000000-0000-0000-0015-000000000007', 2, '10:00', '23:00'), ('c0000000-0000-0000-0015-000000000007', 3, '10:00', '23:00');
select is(pg_temp.slot_count('c0000000-0000-0000-0015-000000000007', date '2027-06-16', 1, timestamptz '2027-06-15T00:00:00Z'), 52, 'slots: no table at all: count');
select is(pg_temp.slot('c0000000-0000-0000-0015-000000000007', date '2027-06-16', 1, timestamptz '2027-06-15T00:00:00Z', '12:00'), '2027-06-16T09:00/2027-06-16T11:00/full', 'slots: no table at all: 12:00');

-- ================================================================== table choice (PICK_TABLE_CASES)
-- P: a 6 seats, b 2, c 4. Range 16:00Z-18:00Z; a busy booking is 17:00Z-19:00Z.
select is(private.res_pick_table('d1000000-0000-0000-0015-000000000008', timestamptz '2027-06-16T16:00Z', timestamptz '2027-06-16T18:00Z', 2), 'd1000000-0000-0000-0015-0000000000d2'::uuid, 'pick: smallest fitting table');
select pg_temp.ins('d1000000-0000-0000-0015-000000000008', 'd1000000-0000-0000-0015-0000000000d2', timestamptz '2027-06-16T17:00Z', timestamptz '2027-06-16T19:00Z', 'seated');
select is(private.res_pick_table('d1000000-0000-0000-0015-000000000008', timestamptz '2027-06-16T16:00Z', timestamptz '2027-06-16T18:00Z', 2), 'd1000000-0000-0000-0015-0000000000d3'::uuid, 'pick: skips a table with an overlapping seated booking');
delete from public.reservations where tenant_id = 'd1000000-0000-0000-0015-000000000008';
select pg_temp.ins('d1000000-0000-0000-0015-000000000008', 'd1000000-0000-0000-0015-0000000000d2', timestamptz '2027-06-16T17:00Z', timestamptz '2027-06-16T19:00Z', 'cancelled');
select pg_temp.ins('d1000000-0000-0000-0015-000000000008', 'd1000000-0000-0000-0015-0000000000d2', timestamptz '2027-06-16T17:00Z', timestamptz '2027-06-16T19:00Z', 'declined');
select pg_temp.ins('d1000000-0000-0000-0015-000000000008', 'd1000000-0000-0000-0015-0000000000d2', timestamptz '2027-06-16T17:00Z', timestamptz '2027-06-16T19:00Z', 'no_show');
select is(private.res_pick_table('d1000000-0000-0000-0015-000000000008', timestamptz '2027-06-16T16:00Z', timestamptz '2027-06-16T18:00Z', 2), 'd1000000-0000-0000-0015-0000000000d2'::uuid, 'pick: cancelled, declined and no_show do not block');
select is(private.res_pick_table('d2000000-0000-0000-0015-000000000009', timestamptz '2027-06-16T16:00Z', timestamptz '2027-06-16T18:00Z', 3), 'd2000000-0000-0000-0015-0000000000d2'::uuid, 'pick: ties on seats go to the lowest id');
delete from public.reservations where tenant_id = 'd1000000-0000-0000-0015-000000000008';
select pg_temp.ins('d1000000-0000-0000-0015-000000000008', 'd1000000-0000-0000-0015-0000000000d2', timestamptz '2027-06-16T18:00Z', timestamptz '2027-06-16T20:00Z', 'booked');
select is(private.res_pick_table('d1000000-0000-0000-0015-000000000008', timestamptz '2027-06-16T16:00Z', timestamptz '2027-06-16T18:00Z', 2), 'd1000000-0000-0000-0015-0000000000d2'::uuid, 'pick: touching ranges do not overlap');
select is(private.res_pick_table('d1000000-0000-0000-0015-000000000008', timestamptz '2027-06-16T16:00Z', timestamptz '2027-06-16T18:00Z', 9), null, 'pick: nothing fits a party above the biggest table');
delete from public.reservations where tenant_id = 'd1000000-0000-0000-0015-000000000008';
select pg_temp.ins('d1000000-0000-0000-0015-000000000008', 'd1000000-0000-0000-0015-0000000000d3', timestamptz '2027-06-16T17:00Z', timestamptz '2027-06-16T19:00Z', 'booked');
select pg_temp.ins('d1000000-0000-0000-0015-000000000008', 'd1000000-0000-0000-0015-0000000000d1', timestamptz '2027-06-16T17:00Z', timestamptz '2027-06-16T19:00Z', 'booked');
select is(private.res_pick_table('d1000000-0000-0000-0015-000000000008', timestamptz '2027-06-16T16:00Z', timestamptz '2027-06-16T18:00Z', 4), null, 'pick: nothing fits when every fitting table is taken');
select is(private.res_pick_table('d1000000-0000-0000-0015-000000000008', timestamptz '2027-06-16T16:00Z', timestamptz '2027-06-16T18:00Z', 4, (select id from public.reservations where table_id = 'd1000000-0000-0000-0015-0000000000d3')), 'd1000000-0000-0000-0015-0000000000d3'::uuid, 'pick: p_exclude leaves one booking out');

-- ================================================================== exclusion constraint and checks (direct inserts)
select pg_temp.ins('a0000000-0000-0000-0015-000000000001', 'a0000000-0000-0000-0015-0000000000d1', pg_temp.at(9, '19:00'), pg_temp.at(9, '19:00') + interval '2 hours', 'booked');
select is(split_part(pg_temp.err(format($q$select pg_temp.ins('a0000000-0000-0000-0015-000000000001', 'a0000000-0000-0000-0015-0000000000d1', %L, %L, 'booked')$q$, pg_temp.at(9, '20:00'), pg_temp.at(9, '20:00') + interval '2 hours')), '|', 1),
  '23P01', 'a direct overlapping insert on the same table fails on the exclusion constraint (23P01)');
select is(split_part(pg_temp.err(format($q$select pg_temp.ins('a0000000-0000-0000-0015-000000000001', 'a0000000-0000-0000-0015-0000000000d1', %L, %L, 'seated')$q$, pg_temp.at(9, '20:00'), pg_temp.at(9, '20:00') + interval '2 hours')), '|', 1), '23P01', 'a seated overlap fails too');
select is(pg_temp.err(format($q$select pg_temp.ins('a0000000-0000-0000-0015-000000000001', 'a0000000-0000-0000-0015-0000000000d1', %L, %L, 'booked')$q$, pg_temp.at(9, '21:00'), pg_temp.at(9, '21:00') + interval '2 hours')), 'ok', 'a touching range is fine');
select is(pg_temp.err(format($q$select pg_temp.ins('a0000000-0000-0000-0015-000000000001', 'a0000000-0000-0000-0015-0000000000d1', %L, %L, 'cancelled')$q$, pg_temp.at(9, '19:30'), pg_temp.at(9, '19:30') + interval '2 hours')), 'ok', 'a cancelled overlap is fine');
select is(pg_temp.err(format($q$select pg_temp.ins('a0000000-0000-0000-0015-000000000001', 'a0000000-0000-0000-0015-0000000000d2', %L, %L, 'booked')$q$, pg_temp.at(9, '19:30'), pg_temp.at(9, '19:30') + interval '2 hours')), 'ok', 'the same time on another table is fine');
select is(pg_temp.err(format($q$select pg_temp.ins('b0000000-0000-0000-0015-000000000002', 'b0000000-0000-0000-0015-0000000000d1', %L, %L, 'booked')$q$, pg_temp.at(9, '19:30'), pg_temp.at(9, '19:30') + interval '2 hours')), 'ok', 'another tenant is independent');
select is(split_part(pg_temp.err(format($q$select pg_temp.ins('a0000000-0000-0000-0015-000000000001', 'b0000000-0000-0000-0015-0000000000d1', %L, %L, 'booked')$q$, pg_temp.at(9, '04:00'), pg_temp.at(9, '04:00') + interval '2 hours')), '|', 1), '23503', 'a table of another tenant is refused by the composite foreign key');
select is(split_part(pg_temp.err(format($q$select pg_temp.ins('a0000000-0000-0000-0015-000000000001', null, %L, %L, 'booked')$q$, pg_temp.at(9, '04:00'), pg_temp.at(9, '04:00') + interval '2 hours')), '|', 1), '23514', 'booked needs a table');
select is(split_part(pg_temp.err(format($q$select pg_temp.ins('a0000000-0000-0000-0015-000000000001', 'a0000000-0000-0000-0015-0000000000d1', %L, %L, 'requested')$q$, pg_temp.at(9, '04:00'), pg_temp.at(9, '04:00') + interval '2 hours')), '|', 1), '23514', 'a request holds no table');
select is(split_part(pg_temp.err(format($q$select pg_temp.ins('a0000000-0000-0000-0015-000000000001', null, %L, %L, 'requested')$q$, pg_temp.at(9, '04:00'), pg_temp.at(9, '04:00') + interval '20 minutes')), '|', 1), '23514', 'a duration under 30 minutes is refused');
select is(split_part(pg_temp.err(format($q$select pg_temp.ins('a0000000-0000-0000-0015-000000000001', null, %L, %L, 'requested')$q$, pg_temp.at(9, '04:00'), pg_temp.at(9, '04:00') + interval '301 minutes')), '|', 1), '23514', 'a duration over 300 minutes is refused');
select is(split_part(pg_temp.err(format($q$select pg_temp.ins('a0000000-0000-0000-0015-000000000001', null, %L, %L, 'requested', 2, '0722000001')$q$, pg_temp.at(9, '04:00'), pg_temp.at(9, '04:00') + interval '2 hours')), '|', 1), '23514', 'a phone that is not E.164 is refused');
select is(split_part(pg_temp.err($q$insert into public.reservations (tenant_id, starts_at, ends_at, party, name, phone, notify_channel, status, source, manage_token_hash)
  values ('a0000000-0000-0000-0015-000000000001', now() + interval '30 days', now() + interval '30 days 2 hours', 2, 'No Mail', '+40722000009', 'email', 'requested', 'staff', extensions.digest('x', 'sha256'))$q$), '|', 1), '23514', 'the email channel needs an address');
delete from public.reservations where tenant_id in ('a0000000-0000-0000-0015-000000000001', 'b0000000-0000-0000-0015-000000000002');

-- ================================================================== guest: public config and availability (anon)
select pg_temp.act_anon();
select is((select (c.accepting, c.max_party, c.biggest_table, c.horizon_days, c.duration, c.country)::text from public.reservation_public_config('res-a') c), '(t,8,8,14,120,RO)', 'config: the settings the page needs');
select is((select available from public.reservation_availability('res-a', (now() at time zone 'Europe/Bucharest')::date + 3, 2) where local_time = '19:00'), true, 'availability: a free evening time is available');
select is((select count(*)::int from public.reservation_availability('res-a', (now() at time zone 'Europe/Bucharest')::date + 3, 2)), 52, 'availability: 10:00 to 23:00 in 15-minute steps (52 starting times)');
select is((select to_jsonb(s) - 'starts_at' - 'local_time' - 'available' - 'reason' from public.reservation_availability('res-a', (now() at time zone 'Europe/Bucharest')::date + 3, 2) s limit 1), '{}'::jsonb, 'availability: times and reasons only, no table ids or counts');
select is((select reason from public.reservation_availability('res-a', (now() at time zone 'Europe/Bucharest')::date + 3, 2) where local_time = '22:00'), 'closed', 'availability: a time that would end after closing is closed');
select is((select count(*)::int from public.reservation_availability('res-a', (now() at time zone 'Europe/Bucharest')::date - 2, 2) where reason = 'past'), 52, 'availability: a past day is listed as past');
select is(split_part(pg_temp.err($$select * from public.reservation_availability('res-a', current_date + 3, 0)$$), '|', 1), '22023', 'availability: party 0 refused');
select is(split_part(pg_temp.err($$select * from public.reservation_availability('res-a', current_date + 3, 9)$$), '|', 1), '22023', 'availability: a party above max_party refused');
select is(split_part(pg_temp.err($$select * from public.reservation_availability('nope', current_date + 3, 2)$$), '|', 1), 'RS001', 'availability: unknown slug is not_found');
select is(split_part(pg_temp.err($$select * from public.reservation_availability('res-m', current_date + 3, 2)$$), '|', 1), 'PL001', 'availability: a Menu-plan tenant is not in plan');
select is(split_part(pg_temp.err($$select * from public.reservation_public_config('res-m')$$), '|', 1), 'PL001', 'config: not in plan');

-- ================================================================== guest: create
select pg_temp.act_service();
with c as (select * from public.reservation_create_guest('res-a', pg_temp.at(3, '19:00'), 2, '  Ana Pop ', '0722 111 222', 'Ana@Example.com', 'email', 'Window please'))
insert into ctx select 'tok1', token from c union all select 'nid1', notification_ids[1]::text from c union all select 'st1', status from c;
select pg_temp.act_anon();
select pg_temp.act_pg();
select matches((select v from ctx where k = 'tok1'), '^[0-9a-f]{32}$', 'create: a 128-bit hex token');
select is((select v from ctx where k = 'st1'), 'booked', 'create: a small party is booked on the spot');
select is((select (r.name, r.phone, r.email, r.notify_channel, r.note, r.source, r.status)::text from public.reservations r where r.id = pg_temp.rid('tok1')),
          '("Ana Pop",+40722111222,ana@example.com,email,"Window please",online,booked)', 'create: details trimmed, phone E.164, email lower-cased');
select is((select d.label from public.dining_tables d join public.reservations r on r.table_id = d.id where r.id = pg_temp.rid('tok1')), 'A1', 'create: the smallest fitting table (A1, 2 seats)');
select is((select r.ends_at - r.starts_at from public.reservations r where r.id = pg_temp.rid('tok1')), interval '2 hours', 'create: ends_at = starts_at + duration');
select is((select r.created_by from public.reservations r where r.id = pg_temp.rid('tok1')), null, 'create: a guest booking has no created_by');
select is((select (manage_token_hash = extensions.digest((select v from ctx where k = 'tok1'), 'sha256')) from public.reservations where id = pg_temp.rid('tok1')), true, 'create: only the sha256 of the token is stored');
select is((select count(*)::int from public.reservations r where r::text like '%' || (select v from ctx where k = 'tok1') || '%'), 0, 'create: the raw token appears nowhere in the row');
select is((select (n.status, n.template, n.channel, n.recipient, n.params::text)::text from public.notifications n where n.id = (select v::uuid from ctx where k = 'nid1')),
          '(queued,reservation_confirmed,email,ana@example.com,{})', 'create: one queued confirmation in the outbox, no body and no copy of the name');
select is((select (e.actor, e.action)::text from public.reservation_events e where e.reservation_id = pg_temp.rid('tok1')), '(guest,created)', 'create: an event by the guest');
select is((select array(select jsonb_object_keys(payload) order by 1)::text from realtime.messages where topic = 'tenant:a0000000-0000-0000-0015-000000000001:reservations' and payload->>'id' = pg_temp.rid('tok1')::text and payload->>'action' = 'created'),
          '{action,id,starts_at,status,table_id}', 'create: the Realtime payload has only id, action, status, starts_at and table_id');
select is((select count(*)::int from realtime.messages where topic = 'tenant:a0000000-0000-0000-0015-000000000001:reservations' and private), (select count(*)::int from realtime.messages where topic = 'tenant:a0000000-0000-0000-0015-000000000001:reservations'), 'create: Realtime messages are private');

select pg_temp.act_anon();
-- a larger party is a request: no table, a "request received" message
select pg_temp.act_service();
with c as (select * from public.reservation_create_guest('res-a', pg_temp.at(3, '19:00'), 7, 'Group Lead', '+40 722 333 111', 'group@example.com', 'email', null))
insert into ctx select 'tokR1', token from c union all select 'nidR1', notification_ids[1]::text from c union all select 'stR1', status from c;
select pg_temp.act_anon();
select pg_temp.act_pg();
select is((select v from ctx where k = 'stR1'), 'requested', 'create: a party above auto_confirm_max is requested');
select is((select r.table_id from public.reservations r where r.id = pg_temp.rid('tokR1')), null, 'create: a request holds no table');
select is((select n.template from public.notifications n where n.id = (select v::uuid from ctx where k = 'nidR1')), 'reservation_requested', 'create: a request queues "request received"');
select pg_temp.act_anon();
select pg_temp.act_service();
select is(split_part(pg_temp.err($$select * from public.reservation_create_guest('res-a', pg_temp.at(5, '12:00'), 2, 'X', 'abc', 'x@example.com', 'email', null)$$), '|', 1), '22023', 'create: a bad phone is refused');
select is(pg_temp.err($$select * from public.reservation_create_guest('res-a', pg_temp.at(5, '12:00'), 2, 'X', '0722 000 000', null, 'email', null)$$), '22023|invalid_input|email', 'create: the email channel needs an email (detail names the field)');
select is(split_part(pg_temp.err($$select * from public.reservation_create_guest('res-a', pg_temp.at(5, '12:00'), 2, '   ', '0722 000 000', 'x@example.com', 'email', null)$$), '|', 1), '22023', 'create: an empty name is refused');
select is(split_part(pg_temp.err($$select * from public.reservation_create_guest('res-a', pg_temp.at(5, '12:00'), 2, repeat('n', 61), '0722 000 000', 'x@example.com', 'email', null)$$), '|', 1), '22023', 'create: a name over 60 characters is refused');
select is(split_part(pg_temp.err($$select * from public.reservation_create_guest('res-a', pg_temp.at(5, '12:00'), 2, 'X', '0722 000 000', 'x@example.com', 'email', repeat('n', 301))$$), '|', 1), '22023', 'create: a note over 300 characters is refused');
select is(split_part(pg_temp.err($$select * from public.reservation_create_guest('res-a', pg_temp.at(5, '12:00'), 2, 'X', '0722 000 000', 'x@example.com', 'sms', null)$$), '|', 1), '22023', 'create: an unknown channel is refused');
select is(split_part(pg_temp.err($$select * from public.reservation_create_guest('res-a', pg_temp.at(5, '12:00'), 9, 'X', '0722 000 000', 'x@example.com', 'email', null)$$), '|', 1), '22023', 'create: a party above max_party is refused');
select is(split_part(pg_temp.err($$select * from public.reservation_create_guest('res-a', pg_temp.at(5, '12:00'), 2, 'X', '0722 000 000', 'not-an-email', 'email', null)$$), '|', 1), '22023', 'create: a bad email is refused');
select is(pg_temp.err($$select * from public.reservation_create_guest('res-a', now() - interval '1 day', 2, 'X', '0722 000 000', 'x@example.com', 'email', null)$$), 'RS003|slot_unavailable|past', 'create: a past time is refused');
select is(pg_temp.err($$select * from public.reservation_create_guest('res-a', pg_temp.at(5, '03:00'), 2, 'X', '0722 000 000', 'x@example.com', 'email', null)$$), 'RS003|slot_unavailable|closed', 'create: a closed time is refused');
select is(pg_temp.err($$select * from public.reservation_create_guest('res-a', pg_temp.at(5, '12:07'), 2, 'X', '0722 000 000', 'x@example.com', 'email', null)$$), 'RS003|slot_unavailable|closed', 'create: a time off the grid is refused');
select is(pg_temp.err($$select * from public.reservation_create_guest('res-a', pg_temp.at(30, '12:00'), 2, 'X', '0722 000 000', 'x@example.com', 'email', null)$$), 'RS003|slot_unavailable|closed', 'create: a time beyond the horizon is refused');
select is(split_part(pg_temp.err($$select * from public.reservation_create_guest('nope', pg_temp.at(5, '12:00'), 2, 'X', '0722 000 000', 'x@example.com', 'email', null)$$), '|', 1), 'RS001', 'create: unknown slug');
select is(split_part(pg_temp.err($$select * from public.reservation_create_guest('res-m', pg_temp.at(5, '12:00'), 2, 'X', '0722 000 000', 'x@example.com', 'email', null)$$), '|', 1), 'PL001', 'create: a Menu-plan tenant is not in plan');
select pg_temp.act_anon();

-- abuse limits: 2 future active bookings per phone and per email
select pg_temp.act_service();
select lives_ok($$select * from public.reservation_create_guest('res-a', pg_temp.at(4, '18:00'), 2, 'Limit One', '0722 444 555', 'l1@example.com', 'email', null)$$, 'limit: first booking of a phone');
select lives_ok($$select * from public.reservation_create_guest('res-a', pg_temp.at(4, '20:00'), 2, 'Limit One', '0722 444 555', 'l2@example.com', 'email', null)$$, 'limit: second booking of the phone');
select is(pg_temp.err($$select * from public.reservation_create_guest('res-a', pg_temp.at(5, '18:00'), 2, 'Limit One', '0722 444 555', 'l3@example.com', 'email', null)$$), 'RS008|limit_reached|phone', 'limit: a third booking for the phone is refused');
select is(pg_temp.err($$select * from public.reservation_create_guest('res-a', pg_temp.at(5, '18:00'), 2, 'Limit One', '+40 722 444 555', 'l4@example.com', 'email', null)$$), 'RS008|limit_reached|phone', 'limit: the same phone written differently is the same phone');
select lives_ok($$select * from public.reservation_create_guest('res-a', pg_temp.at(5, '18:00'), 2, 'Mail One', '0722 555 001', 'same@example.com', 'email', null)$$, 'limit: first booking of an email');
select lives_ok($$select * from public.reservation_create_guest('res-a', pg_temp.at(5, '20:00'), 2, 'Mail One', '0722 555 002', 'Same@Example.com', 'email', null)$$, 'limit: second booking of the email');
select is(pg_temp.err($$select * from public.reservation_create_guest('res-a', pg_temp.at(6, '18:00'), 2, 'Mail One', '0722 555 003', 'same@example.com', 'email', null)$$), 'RS008|limit_reached|email', 'limit: a third booking for the email is refused');
select pg_temp.act_anon();

-- last table: two creates for it, exactly one succeeds (one 2-seat table in L)
select pg_temp.act_anon();
select pg_temp.act_service();
select lives_ok($$select * from public.reservation_create_guest('res-l', pg_temp.at(3, '19:00'), 2, 'First', '0722 600 001', 'f1@example.com', 'email', null)$$, 'last table: the first create succeeds');
select is(pg_temp.err($$select * from public.reservation_create_guest('res-l', pg_temp.at(3, '19:00'), 2, 'Second', '0722 600 002', 'f2@example.com', 'email', null)$$), 'RS003|slot_unavailable|full', 'last table: the second create for the same time gets "full"');
select is(pg_temp.err($$select * from public.reservation_create_guest('res-l', pg_temp.at(3, '19:30'), 2, 'Third', '0722 600 003', 'f3@example.com', 'email', null)$$), 'RS003|slot_unavailable|full', 'last table: an overlapping time is full too');
select is(pg_temp.err($$select * from public.reservation_create_guest('res-l', pg_temp.at(3, '21:00'), 3, 'Big', '0722 600 004', 'f4@example.com', 'email', null)$$), 'RS003|slot_unavailable|full', 'last table: a party above the biggest table is full');
select pg_temp.act_anon();
select pg_temp.act_pg();
select is((select count(*)::int from public.reservations where tenant_id = '1a000000-0000-0000-0015-000000000004' and status = 'booked'), 1, 'last table: exactly one booking exists');

-- control characters in the name and note are refused
select pg_temp.act_anon();
select pg_temp.act_service();
select is(pg_temp.err($$select * from public.reservation_create_guest('res-a', pg_temp.at(5, '12:00'), 2, E'Evil\nName', '0722 000 000', 'x@example.com', 'email', null)$$), '22023|invalid_input|name', 'create: a line break in the name is refused');
select is(pg_temp.err($$select * from public.reservation_create_guest('res-a', pg_temp.at(5, '12:00'), 2, 'Bell', '0722 000 000', 'x@example.com', 'email', E'ring\x07')$$), '22023|invalid_input|note', 'create: a control character in the note is refused');
select is(split_part(pg_temp.err($$select * from public.reservation_create_guest('res-r', pg_temp.at(5, '12:00'), 2, 'Line Breaks', '0722 610 000', 'lb@example.com', 'email', E'line one\nline two\ttabbed')$$), '|', 1), 'ok', 'create: a note may have line breaks and tabs');
select pg_temp.act_anon();
select pg_temp.act_pg();
select is(split_part(pg_temp.err($$insert into public.reservations (tenant_id, starts_at, ends_at, party, name, phone, notify_channel, status, source, manage_token_hash) values ('a0000000-0000-0000-0015-000000000001', now() + interval '30 days', now() + interval '30 days 2 hours', 2, E'Bad\nName', '+40722000009', 'phone', 'requested', 'staff', extensions.digest('y', 'sha256'))$$), '|', 1), '23514', 'a line break in the name is refused by the constraint too');

-- tenant-wide caps on the public create (R: one 8-seat table)
select pg_temp.act_pg();
insert into public.reservations (tenant_id, starts_at, ends_at, party, name, phone, email, notify_channel, status, table_id, source, manage_token_hash)
select 'f0000000-0000-0000-0015-00000000000b', pg_temp.at(20 + (g % 5), '12:00') + make_interval(mins => g), pg_temp.at(20 + (g % 5), '12:00') + make_interval(mins => g + 120), 8,
  'Flood ' || g, '+4072200' || lpad(g::text, 4, '0'), 'flood' || g || '@example.com', 'email', 'requested', null, 'online', extensions.digest('flood' || g, 'sha256')
from generate_series(1, 20) g;
select pg_temp.act_anon();
select pg_temp.act_service();
select is(pg_temp.err($$select * from public.reservation_create_guest('res-r', pg_temp.at(3, '19:00'), 8, 'One More', '0722 620 001', 'more@example.com', 'email', null)$$), 'RS008|limit_reached|requests', 'cap: 20 open online requests is the limit for requests');
select is(split_part(pg_temp.err($$select * from public.reservation_create_guest('res-r', pg_temp.at(3, '19:00'), 2, 'Booked Fine', '0722 620 002', 'fine@example.com', 'email', null)$$), '|', 1), 'ok', 'cap: a small party is still booked');
select pg_temp.act_anon();
select pg_temp.act_pg();
insert into public.reservations (tenant_id, starts_at, ends_at, party, name, phone, email, notify_channel, status, table_id, source, manage_token_hash)
select 'f0000000-0000-0000-0015-00000000000b', pg_temp.at(40, '12:00'), pg_temp.at(40, '12:00') + interval '2 hours', 2, 'Cancelled ' || g, '+4072300' || lpad(g::text, 4, '0'), 'c' || g || '@example.com', 'email', 'cancelled', null, 'online', extensions.digest('c' || g, 'sha256')
from generate_series(1, 40) g;
select pg_temp.act_anon();
select pg_temp.act_service();
select is(pg_temp.err($$select * from public.reservation_create_guest('res-r', pg_temp.at(3, '21:00'), 2, 'Too Many', '0722 620 003', 'many@example.com', 'email', null)$$), 'RS008|limit_reached|rate', 'cap: 60 online creates in an hour is the limit, cancelled ones included');
select pg_temp.act_anon();

-- ================================================================== guest: lookup and cancel by link
select pg_temp.act_anon();
select is((select (l.starts_at = pg_temp.at(3, '19:00'), l.ends_at = pg_temp.at(3, '21:00'), l.party, l.first_name, l.status, l.restaurant_name, l.restaurant_phone)::text
           from public.reservation_lookup('res-a', (select v from ctx where k = 'tok1')) l), '(t,t,2,Ana,booked,"Res A","+40 21 555 0001")', 'lookup: date and time, party, first name, status, restaurant name and phone');
select is((select array_agg(c order by c)::text from (select jsonb_object_keys(to_jsonb(l)) c from public.reservation_lookup('res-a', (select v from ctx where k = 'tok1')) l) k),
          '{ends_at,first_name,party,restaurant_name,restaurant_phone,starts_at,status}', 'lookup: exactly the allowed fields (never the phone, email, note or an id)');
select is(pg_temp.err(format($q$select * from public.reservation_lookup('res-a', %L)$q$, repeat('a', 32))), 'RS001|not_found|', 'lookup: an unknown token is not_found');
select is(pg_temp.err(format($q$select * from public.reservation_lookup('res-b', %L)$q$, (select v from ctx where k = 'tok1'))), 'RS001|not_found|', 'lookup: another tenant''s token gives the same not_found');
select is(pg_temp.err($$select * from public.reservation_lookup('res-a', 'not-a-token')$$), 'RS001|not_found|', 'lookup: a malformed token gives the same not_found');
select is(pg_temp.err(format($q$select * from public.reservation_lookup('nope', %L)$q$, (select v from ctx where k = 'tok1'))), 'RS001|not_found|', 'lookup: an unknown slug gives the same not_found');
select pg_temp.act_service();
select is(pg_temp.err(format($q$select * from public.reservation_cancel_guest('res-b', %L)$q$, (select v from ctx where k = 'tok1'))), 'RS001|not_found|', 'cancel: another tenant''s token is not_found');
select pg_temp.act_anon();
-- the link outlives a downgrade
select pg_temp.act_pg();
update public.tenants set plan_code = 'menu' where id = 'a0000000-0000-0000-0015-000000000001';
select pg_temp.act_anon();
select is((select l.status from public.reservation_lookup('res-a', (select v from ctx where k = 'tok1')) l), 'booked', 'lookup still works after a downgrade');
select pg_temp.act_service();
select is(split_part(pg_temp.err($$select * from public.reservation_create_guest('res-a', pg_temp.at(5, '12:00'), 2, 'X', '0722 000 000', 'x@example.com', 'email', null)$$), '|', 1), 'PL001', 'but booking needs the plan');
select is(public.reservation_cancel_guest('res-a', (select v from ctx where k = 'tok1')), 'cancelled', 'cancel by link works after a downgrade');
select pg_temp.act_anon();
select pg_temp.act_pg();
update public.tenants set plan_code = 'full' where id = 'a0000000-0000-0000-0015-000000000001';
select pg_temp.act_anon();
select pg_temp.act_service();
select is(public.reservation_cancel_guest('res-a', (select v from ctx where k = 'tok1')), 'cancelled', 'cancel is idempotent');
select pg_temp.act_anon();
select pg_temp.act_pg();
select is((select count(*)::int from public.reservation_events where reservation_id = pg_temp.rid('tok1') and action = 'cancelled'), 1, 'cancel: one event, the repeat changed nothing');
select is((select count(*)::int from public.notifications where reservation_id = pg_temp.rid('tok1')), 1, 'cancel: a guest cancel queues no message');
select is((select count(*)::int from public.reservations where id = pg_temp.rid('tok1') and status = 'cancelled' and table_id is not null), 1, 'cancel: the booking is cancelled and keeps its table for history');
select pg_temp.act_anon();
-- the limit counts active bookings only: the cancelled one frees a slot
select pg_temp.act_service();
select lives_ok($$select * from public.reservation_create_guest('res-a', pg_temp.at(3, '19:00'), 2, 'Ana Pop', '0722 111 222', 'ana@example.com', 'email', null)$$, 'limit: a cancelled booking no longer counts, and its table is free again');
select pg_temp.act_anon();
-- after the start time: refused. A booking that started an hour ago, with a known token.
select pg_temp.act_pg();
insert into ctx values ('tokPast', repeat('b', 32));
insert into public.reservations (tenant_id, starts_at, ends_at, party, name, phone, email, notify_channel, status, table_id, source, manage_token_hash)
values ('a0000000-0000-0000-0015-000000000001', now() - interval '1 hour', now() + interval '1 hour', 2, 'Late Guest', '+40722000077', 'late@example.com', 'email', 'booked', 'a0000000-0000-0000-0015-0000000000d3', 'online', extensions.digest(repeat('b', 32), 'sha256'));
select pg_temp.act_anon();
select pg_temp.act_service();
select is(pg_temp.err(format($q$select public.reservation_cancel_guest('res-a', %L)$q$, repeat('b', 32))), 'RS010|already_started|', 'cancel: refused after the start time');
select pg_temp.act_anon();
select is((select l.status from public.reservation_lookup('res-a', repeat('b', 32)) l), 'booked', 'cancel: the refused booking is unchanged');
select pg_temp.act_pg();
update public.reservations set status = 'seated' where manage_token_hash = extensions.digest(repeat('b', 32), 'sha256');
select pg_temp.act_anon();
select pg_temp.act_service();
select is(pg_temp.err(format($q$select public.reservation_cancel_guest('res-a', %L)$q$, repeat('b', 32))), 'RS007|invalid_transition|seated', 'cancel: a seated booking cannot be cancelled by the guest');
select pg_temp.act_anon();
select pg_temp.act_pg();
delete from public.reservations where manage_token_hash = extensions.digest(repeat('b', 32), 'sha256');

-- ================================================================== staff: create
select pg_temp.act_auth('00000000-0000-0000-0015-0000000000a3');
with c as (select * from public.reservation_create('a0000000-0000-0000-0015-000000000001', pg_temp.at(6, '18:00'), 2, 'Host Booked', '0722 700 001', null, 'phone', 'by phone'))
insert into ctx select 's1', id::text from c union all select 's1n', cardinality(notification_ids)::text from c union all select 's1st', status from c;
select pg_temp.act_auth('00000000-0000-0000-0015-0000000000a4');
with c as (select * from public.reservation_create('a0000000-0000-0000-0015-000000000001', pg_temp.at(6, '18:00'), 2, 'Waiter Booked', '0722 700 002', 'w@example.com', 'email', null)) insert into ctx select 's2', id::text from c;
select pg_temp.act_auth('00000000-0000-0000-0015-0000000000a2');
with c as (select * from public.reservation_create('a0000000-0000-0000-0015-000000000001', pg_temp.at(6, '18:00'), 7, 'Big Table', '0722 700 003', null, 'phone', null)) insert into ctx select 's3', id::text from c union all select 's3st', status from c;
select pg_temp.act_auth('00000000-0000-0000-0015-0000000000a1');
with c as (select * from public.reservation_create('a0000000-0000-0000-0015-000000000001', pg_temp.at(6, '18:00'), 2, 'Chosen Table', '0722 700 004', null, 'phone', null, 'a0000000-0000-0000-0015-0000000000d3')) insert into ctx select 's4', id::text from c;
select is(pg_temp.err($$select public.reservation_create('a0000000-0000-0000-0015-000000000001', pg_temp.at(6, '18:00'), 2, 'Nope', '0722 700 005', null, 'phone', null)$$), 'RS003|slot_unavailable|full', 'staff create: every table taken is full');
with c as (select * from public.reservation_create('a0000000-0000-0000-0015-000000000001', pg_temp.at(6, '21:00'), 2, 'Explicit A1', '0722 700 006', null, 'phone', null, 'a0000000-0000-0000-0015-0000000000d1')) insert into ctx select 's6', id::text from c;
select is(pg_temp.err($$select public.reservation_create('a0000000-0000-0000-0015-000000000001', pg_temp.at(6, '21:00'), 2, 'Same Table', '0722 700 007', null, 'phone', null, 'a0000000-0000-0000-0015-0000000000d1')$$), 'RS005|table_unavailable|taken', 'staff create: a taken table is refused');
select is(pg_temp.err($$select public.reservation_create('a0000000-0000-0000-0015-000000000001', pg_temp.at(6, '21:00'), 3, 'Small Table', '0722 700 007', null, 'phone', null, 'a0000000-0000-0000-0015-0000000000d1')$$), 'RS005|table_unavailable|capacity', 'staff create: a table that is too small is refused');
select is(pg_temp.err($$select public.reservation_create('a0000000-0000-0000-0015-000000000001', pg_temp.at(6, '21:00'), 2, 'Foreign Table', '0722 700 007', null, 'phone', null, 'b0000000-0000-0000-0015-0000000000d1')$$), 'RS005|table_unavailable|unknown', 'staff create: another tenant''s table is unknown');
with c as (select * from public.reservation_create('a0000000-0000-0000-0015-000000000001', pg_temp.at(6, '21:00'), 2, 'Gets A2', '0722 700 008', null, 'phone', null)) insert into ctx select 's7', id::text from c union all select 's7t', table_id::text from c;
with c as (select * from public.reservation_create('a0000000-0000-0000-0015-000000000001', pg_temp.at(6, '21:00'), 4, 'Gets A3', '0722 700 009', null, 'phone', null)) insert into ctx select 's8', id::text from c;
select pg_temp.act_pg();
select is((select v from ctx where k = 's1st'), 'booked', 'staff create: booked');
select is((select v::int from ctx where k = 's1n'), 0, 'staff create: no message is queued');
select is((select d.label from public.dining_tables d join public.reservations r on r.table_id = d.id where r.id = (select v::uuid from ctx where k = 's1')), 'A1', 'staff create: smallest fit (A1)');
select is((select d.label from public.dining_tables d join public.reservations r on r.table_id = d.id where r.id = (select v::uuid from ctx where k = 's2')), 'A2', 'staff create: next smallest free (A2, lowest id of the two 4-seat tables)');
select is((select (r.status, d.label)::text from public.reservations r join public.dining_tables d on d.id = r.table_id where r.id = (select v::uuid from ctx where k = 's3')), '(booked,A4)', 'staff create: staff override auto_confirm_max for a party of 7');
select is((select (r.source, r.created_by::text)::text from public.reservations r where r.id = (select v::uuid from ctx where k = 's1')), '(staff,00000000-0000-0000-0015-0000000000a3)', 'staff create: source staff and created_by');
select is((select (e.actor, e.action)::text from public.reservation_events e where e.reservation_id = (select v::uuid from ctx where k = 's1')), '(00000000-0000-0000-0015-0000000000a3,created)', 'staff create: an event by the staff member');
select is((select count(*)::int from public.notifications n where n.reservation_id in (select v::uuid from ctx where k in ('s1', 's2', 's3', 's4'))), 0, 'staff create: no outbox rows');

-- ================================================================== staff: assign table, change
select pg_temp.act_auth('00000000-0000-0000-0015-0000000000a4');
select is(pg_temp.err(format($q$select public.reservation_assign_table('a0000000-0000-0000-0015-000000000001', %L, 'a0000000-0000-0000-0015-0000000000d1')$q$, (select v from ctx where k = 's7'))), 'RS005|table_unavailable|taken', 'assign: moving onto a taken table is refused');
select is(pg_temp.err(format($q$select public.reservation_assign_table('a0000000-0000-0000-0015-000000000001', %L, 'a0000000-0000-0000-0015-0000000000d3')$q$, (select v from ctx where k = 's7'))), 'RS005|table_unavailable|taken', 'assign: onto another taken table is refused');
select is(pg_temp.err(format($q$select public.reservation_assign_table('a0000000-0000-0000-0015-000000000001', %L, 'a0000000-0000-0000-0015-0000000000d1')$q$, (select v from ctx where k = 's8'))), 'RS005|table_unavailable|capacity', 'assign: a table that is too small is refused');
select is(pg_temp.err(format($q$select public.reservation_assign_table('a0000000-0000-0000-0015-000000000001', %L, 'b0000000-0000-0000-0015-0000000000d1')$q$, (select v from ctx where k = 's8'))), 'RS005|table_unavailable|unknown', 'assign: another tenant''s table is refused');
select is(pg_temp.err(format($q$select public.reservation_assign_table('a0000000-0000-0000-0015-000000000001', %L, null)$q$, (select v from ctx where k = 's8'))), '22023|invalid_input|table_id', 'assign: a table is required');
with c as (select * from public.reservation_assign_table('a0000000-0000-0000-0015-000000000001', (select v::uuid from ctx where k = 's7'), 'a0000000-0000-0000-0015-0000000000d4'))
insert into ctx select 's7a_t', table_id::text from c union all select 's7a_n', notification_ids[1]::text from c;
select is((select v from ctx where k = 's7a_t'), 'a0000000-0000-0000-0015-0000000000d4', 'assign: a free table that fits is assigned');
with c as (select * from public.reservation_assign_table('a0000000-0000-0000-0015-000000000001', (select v::uuid from ctx where k = 's7'), 'a0000000-0000-0000-0015-0000000000d4'))
insert into ctx select 's7b_n', cardinality(notification_ids)::text from c;
select is((select v::int from ctx where k = 's7b_n'), 0, 'assign: the same table is a no-op without a message');
select pg_temp.act_pg();
select is((select (n.template, n.params::text, n.status)::text from public.notifications n where n.id = (select v::uuid from ctx where k = 's7a_n')), '(reservation_changed,"{""change"": ""table""}",queued)', 'assign: the guest is told');
select is((select count(*)::int from public.reservation_events where reservation_id = (select v::uuid from ctx where k = 's7') and action = 'table_assigned'), 1, 'assign: one event');
select pg_temp.act_auth('00000000-0000-0000-0015-0000000000a3');
select is(pg_temp.err(format($q$select public.reservation_assign_table('a0000000-0000-0000-0015-000000000001', %L, 'a0000000-0000-0000-0015-0000000000d4')$q$, pg_temp.rid('tokR1'))), 'RS007|invalid_transition|requested', 'assign: a requested booking has no table to change');

-- change time or party (s7: party 2 at 21:00 on A4 now)
select is(pg_temp.err(format($q$select public.reservation_change('a0000000-0000-0000-0015-000000000001', %L, %L)$q$, (select v from ctx where k = 's7'), pg_temp.at(6, '18:00'))), 'RS003|slot_unavailable|full', 'change: a full time is refused');
select is(pg_temp.err(format($q$select public.reservation_change('a0000000-0000-0000-0015-000000000001', %L)$q$, (select v from ctx where k = 's7'))), '22023|invalid_input|starts_at', 'change: something must change');
with c as (select * from public.reservation_change('a0000000-0000-0000-0015-000000000001', (select v::uuid from ctx where k = 's7'), null, 5)) insert into ctx select 'ch1_n', cardinality(notification_ids)::text from c union all select 'ch1_t', table_id::text from c;
select is((select v from ctx where k = 'ch1_t'), 'a0000000-0000-0000-0015-0000000000d4', 'change: a bigger party keeps a table that still fits');
select is((select v::int from ctx where k = 'ch1_n'), 0, 'change: a party change alone sends no message');
with c as (select * from public.reservation_change('a0000000-0000-0000-0015-000000000001', (select v::uuid from ctx where k = 's7'), pg_temp.at(6, '20:00'), null)) insert into ctx select 'ch2_n', notification_ids[1]::text from c union all select 'ch2_s', starts_at::text from c;
select pg_temp.act_pg();
select is((select r.starts_at = pg_temp.at(6, '20:00') and r.party = 5 and r.ends_at = pg_temp.at(6, '22:00') from public.reservations r where r.id = (select v::uuid from ctx where k = 's7')), true, 'change: the time moved, availability checked again with the booking itself left out');
select is((select (n.template, n.params->>'change', (n.params->>'previous_starts_at')::timestamptz = pg_temp.at(6, '21:00'))::text from public.notifications n where n.id = (select v::uuid from ctx where k = 'ch2_n')), '(reservation_changed,time,t)', 'change: a time change tells the guest, with the previous time');
select is((select count(*)::int from public.reservation_events where reservation_id = (select v::uuid from ctx where k = 's7') and action = 'changed'), 2, 'change: an event per change');
select pg_temp.act_auth('00000000-0000-0000-0015-0000000000a3');
select is(pg_temp.err(format($q$select public.reservation_change('a0000000-0000-0000-0015-000000000001', %L, %L)$q$, (select v from ctx where k = 's8'), pg_temp.at(6, '12:07'))), 'RS003|slot_unavailable|closed', 'change: an off-grid time is refused');

-- ================================================================== staff: confirm, decline
select pg_temp.act_auth('00000000-0000-0000-0015-0000000000a1');
with c as (select * from public.reservation_create('a0000000-0000-0000-0015-000000000001', pg_temp.at(3, '19:00'), 8, 'Blocker', '0722 700 020', null, 'phone', null)) insert into ctx select 'blk', id::text from c;
select pg_temp.act_auth('00000000-0000-0000-0015-0000000000a4');
select is(pg_temp.err(format($q$select public.reservation_confirm('a0000000-0000-0000-0015-000000000001', %L)$q$, pg_temp.rid('tokR1'))), 'RS003|slot_unavailable|full', 'confirm: availability is checked again (no table free)');
select pg_temp.act_auth('00000000-0000-0000-0015-0000000000a2');
with c as (select * from public.reservation_cancel('a0000000-0000-0000-0015-000000000001', (select v::uuid from ctx where k = 'blk'), 'Guest called')) insert into ctx select 'blk_n', cardinality(notification_ids)::text from c;
select pg_temp.act_auth('00000000-0000-0000-0015-0000000000a3');
with c as (select * from public.reservation_confirm('a0000000-0000-0000-0015-000000000001', pg_temp.rid('tokR1'))) insert into ctx select 'cf_n', notification_ids[1]::text from c union all select 'cf_t', table_id::text from c union all select 'cf_s', status from c;
select is((select v from ctx where k = 'cf_s'), 'booked', 'confirm: a request becomes booked');
select is((select v from ctx where k = 'cf_t'), 'a0000000-0000-0000-0015-0000000000d4', 'confirm: with the smallest free fitting table (A4 for 7)');
select pg_temp.act_pg();
select is((select (n.template, n.status)::text from public.notifications n where n.id = (select v::uuid from ctx where k = 'cf_n')), '(reservation_confirmed,queued)', 'confirm: queues the confirmation');
select pg_temp.act_auth('00000000-0000-0000-0015-0000000000a3');
select is(pg_temp.err(format($q$select public.reservation_confirm('a0000000-0000-0000-0015-000000000001', %L)$q$, pg_temp.rid('tokR1'))), 'RS007|invalid_transition|booked', 'confirm: only a requested booking');
select pg_temp.act_anon();
select pg_temp.act_service();
with c as (select * from public.reservation_create_guest('res-a', pg_temp.at(7, '19:00'), 7, 'Decline Me', '0722 800 001', 'd1@example.com', 'email', null)) insert into ctx select 'tokR2', token from c;
select pg_temp.act_anon();
select pg_temp.act_auth('00000000-0000-0000-0015-0000000000a3');
select is(pg_temp.err(format($q$select public.reservation_decline('a0000000-0000-0000-0015-000000000001', %L, '  ')$q$, pg_temp.rid('tokR2'))), '22023|invalid_input|reason', 'decline: a reason is required');
with c as (select * from public.reservation_decline('a0000000-0000-0000-0015-000000000001', pg_temp.rid('tokR2'), 'Fully booked')) insert into ctx select 'dc_n', notification_ids[1]::text from c union all select 'dc_s', status from c;
select is((select v from ctx where k = 'dc_s'), 'declined', 'decline: a request becomes declined');
select pg_temp.act_pg();
select is((select (n.template, n.params->>'reason')::text from public.notifications n where n.id = (select v::uuid from ctx where k = 'dc_n')), '(reservation_declined,"Fully booked")', 'decline: the reason goes to the guest');
select pg_temp.act_auth('00000000-0000-0000-0015-0000000000a3');
select is(pg_temp.err(format($q$select public.reservation_decline('a0000000-0000-0000-0015-000000000001', %L, 'again')$q$, pg_temp.rid('tokR2'))), 'RS007|invalid_transition|declined', 'decline: only a requested booking');
select is(pg_temp.err(format($q$select public.reservation_arrived('a0000000-0000-0000-0015-000000000001', %L)$q$, pg_temp.rid('tokR2'))), 'RS007|invalid_transition|declined', 'arrived: a declined booking cannot be seated');

-- ================================================================== staff: arrived
with c as (select * from public.reservation_create('a0000000-0000-0000-0015-000000000001', pg_temp.at(8, '19:00'), 2, 'Arrives One', '0722 900 001', null, 'phone', null)) insert into ctx select 'a1', id::text from c;
with c as (select * from public.reservation_create('a0000000-0000-0000-0015-000000000001', pg_temp.at(8, '19:00'), 3, 'Arrives Host', '0722 900 002', null, 'phone', null)) insert into ctx select 'a2', id::text from c;
with c as (select * from public.reservation_create('a0000000-0000-0000-0015-000000000001', pg_temp.at(8, '19:00'), 3, 'Arrives Busy', '0722 900 003', null, 'phone', null)) insert into ctx select 'a3', id::text from c;
select pg_temp.act_pg();
insert into public.orders (tenant_id, table_id, guest_count, opened_by)
values ('a0000000-0000-0000-0015-000000000001', 'a0000000-0000-0000-0015-0000000000d3', 3, '00000000-0000-0000-0015-0000000000a4');
select is((select d.label from public.dining_tables d join public.reservations r on r.table_id = d.id where r.id = (select v::uuid from ctx where k = 'a3')), 'A3', 'arrived: fixture, booking a3 is on A3 which has an open order');
select pg_temp.act_auth('00000000-0000-0000-0015-0000000000a4');
select is((select status from public.reservation_arrived('a0000000-0000-0000-0015-000000000001', (select v::uuid from ctx where k = 'a1'))), 'seated', 'arrived: a waiter seats the booking');
select pg_temp.act_pg();
select is((select (o.guest_count, o.opened_by::text, o.status)::text from public.orders o join public.reservations r on r.table_id = o.table_id where r.id = (select v::uuid from ctx where k = 'a1')), '(2,00000000-0000-0000-0015-0000000000a4,open)', 'arrived: a waiter opens the order for the party (pos_open_order)');
select pg_temp.act_auth('00000000-0000-0000-0015-0000000000a4');
select is((select status from public.reservation_arrived('a0000000-0000-0000-0015-000000000001', (select v::uuid from ctx where k = 'a1'))), 'seated', 'arrived: idempotent when seated');
select pg_temp.act_pg();
select is((select count(*)::int from public.orders o join public.reservations r on r.table_id = o.table_id where r.id = (select v::uuid from ctx where k = 'a1')), 1, 'arrived: and opens no second order');
select pg_temp.act_auth('00000000-0000-0000-0015-0000000000a3');
select is((select status from public.reservation_arrived('a0000000-0000-0000-0015-000000000001', (select v::uuid from ctx where k = 'a2'))), 'seated', 'arrived: a host seats the booking');
select pg_temp.act_pg();
select is((select count(*)::int from public.orders o join public.reservations r on r.table_id = o.table_id where r.id = (select v::uuid from ctx where k = 'a2')), 0, 'arrived: a host opens no order (the waiter does on the first action)');
select pg_temp.act_auth('00000000-0000-0000-0015-0000000000a2');
select is(pg_temp.err(format($q$select public.reservation_arrived('a0000000-0000-0000-0015-000000000001', %L)$q$, (select v from ctx where k = 'a3'))), 'RS006|table_occupied|A3', 'arrived: a table with an open order is refused, with the table label');
select pg_temp.act_pg();
select is((select status from public.reservations where id = (select v::uuid from ctx where k = 'a3')), 'booked', 'arrived: the refused booking stays booked');
select is((select (count(*), max(guest_count))::text from public.orders where tenant_id = 'a0000000-0000-0000-0015-000000000001' and table_id = 'a0000000-0000-0000-0015-0000000000d3'), '(1,3)', 'arrived: the party is never attached to the previous guests'' order');

-- ================================================================== staff: no-show, cancel
select pg_temp.act_pg();
insert into ctx select 'ns1', pg_temp.ins('a0000000-0000-0000-0015-000000000001', 'a0000000-0000-0000-0015-0000000000d2', now() - interval '20 minutes', now() + interval '100 minutes', 'booked', 2, '+40722000011')::text;
insert into ctx select 'ns2', pg_temp.ins('a0000000-0000-0000-0015-000000000001', 'a0000000-0000-0000-0015-0000000000d1', now() - interval '10 minutes', now() + interval '110 minutes', 'booked', 2, '+40722000012')::text;
select pg_temp.act_auth('00000000-0000-0000-0015-0000000000a4');
select is((select status from public.reservation_no_show('a0000000-0000-0000-0015-000000000001', (select v::uuid from ctx where k = 'ns1'))), 'no_show', 'no-show: 20 minutes after the start');
select is((select status from public.reservation_no_show('a0000000-0000-0000-0015-000000000001', (select v::uuid from ctx where k = 'ns1'))), 'no_show', 'no-show: idempotent');
select is(pg_temp.err(format($q$select public.reservation_no_show('a0000000-0000-0000-0015-000000000001', %L)$q$, (select v from ctx where k = 'ns2'))), 'RS009|too_early|', 'no-show: not before start + 15 minutes');
select is(pg_temp.err(format($q$select public.reservation_no_show('a0000000-0000-0000-0015-000000000001', %L)$q$, (select v from ctx where k = 's1'))), 'RS009|too_early|', 'no-show: not for a future booking');
select is(pg_temp.err(format($q$select public.reservation_no_show('a0000000-0000-0000-0015-000000000001', %L)$q$, (select v from ctx where k = 'a1'))), 'RS007|invalid_transition|seated', 'no-show: not for a seated booking');
select is(pg_temp.err(format($q$select public.reservation_cancel('a0000000-0000-0000-0015-000000000001', %L, '')$q$, (select v from ctx where k = 's2'))), '22023|invalid_input|reason', 'cancel: a reason is required');
select is(pg_temp.err(format($q$select public.reservation_cancel('a0000000-0000-0000-0015-000000000001', %L, 'x')$q$, (select v from ctx where k = 'a1'))), 'RS007|invalid_transition|seated', 'cancel: not a seated booking');
with c as (select * from public.reservation_cancel('a0000000-0000-0000-0015-000000000001', (select v::uuid from ctx where k = 's2'), ' Guest is ill ')) insert into ctx select 'cn_n', notification_ids[1]::text from c union all select 'cn_s', status from c;
select is((select v from ctx where k = 'cn_s'), 'cancelled', 'cancel: sets cancelled');
with c as (select * from public.reservation_cancel('a0000000-0000-0000-0015-000000000001', (select v::uuid from ctx where k = 's2'), 'again')) insert into ctx select 'cn2_n', cardinality(notification_ids)::text from c;
select is((select v::int from ctx where k = 'cn2_n'), 0, 'cancel: idempotent, no second message');
select pg_temp.act_pg();
select is((select (n.template, n.params->>'reason')::text from public.notifications n where n.id = (select v::uuid from ctx where k = 'cn_n')), '(reservation_cancelled,"Guest is ill")', 'cancel: the trimmed reason goes to the guest');
select is((select count(*)::int from public.notifications where reservation_id = (select v::uuid from ctx where k = 's2')), 1, 'cancel: exactly one message');
select is((select details->>'reason' from public.reservation_events where reservation_id = (select v::uuid from ctx where k = 's2') and action = 'cancelled'), 'Guest is ill', 'cancel: the reason is in the event');
select pg_temp.act_auth('00000000-0000-0000-0015-0000000000a4');
select is(pg_temp.err(format($q$select public.reservation_change('a0000000-0000-0000-0015-000000000001', %L, null, 3)$q$, (select v from ctx where k = 's2'))), 'RS007|invalid_transition|cancelled', 'change: not a cancelled booking');

-- the Realtime payload of every action carries no personal data
select pg_temp.act_pg();
select is((select count(*)::int from realtime.messages where topic = 'tenant:a0000000-0000-0000-0015-000000000001:reservations' and (payload ?| array['name', 'phone', 'email', 'note', 'reason'])), 0, 'realtime: payloads never carry the name, phone, email, note or reason');
select is((select array_agg(distinct payload->>'action' order by payload->>'action')::text from realtime.messages where topic = 'tenant:a0000000-0000-0000-0015-000000000001:reservations'),
          '{arrived,cancelled,changed,confirmed,created,declined,no_show,table_assigned}', 'realtime: every writer broadcast its action');

-- ================================================================== staff: settings, helpers
select pg_temp.act_auth('00000000-0000-0000-0015-0000000000a3');
select is((select (s.duration, s.min_lead, s.horizon_days, s.max_party, s.auto_confirm_max, s.accepting)::text from public.reservation_get_settings('a0000000-0000-0000-0015-000000000001') s), '(120,60,14,8,6,t)', 'settings: a host reads them (defaults while no row exists)');
select ok((select s.created_at is not null and s.updated_at is not null from public.reservation_get_settings('a0000000-0000-0000-0015-000000000001') s), 'settings: the defaults of a missing row carry timestamps, so the staff screen can parse them (#247)');
select is(split_part(pg_temp.err($$select public.reservation_update_settings('a0000000-0000-0000-0015-000000000001', 90, 60, 14, 8, 6, true)$$), '|', 1), '42501', 'settings: a host cannot change them');
select pg_temp.act_auth('00000000-0000-0000-0015-0000000000a4');
select is(split_part(pg_temp.err($$select public.reservation_update_settings('a0000000-0000-0000-0015-000000000001', 90, 60, 14, 8, 6, true)$$), '|', 1), '42501', 'settings: a waiter cannot change them');
select pg_temp.act_auth('00000000-0000-0000-0015-0000000000b1');
select is(split_part(pg_temp.err($$select public.reservation_update_settings('a0000000-0000-0000-0015-000000000001', 90, 60, 14, 8, 6, true)$$), '|', 1), '42501', 'settings: another tenant''s owner cannot change them');
select pg_temp.act_auth('00000000-0000-0000-0015-0000000000a2');
select is(pg_temp.err($$select public.reservation_update_settings('a0000000-0000-0000-0015-000000000001', 20, 60, 14, 8, 6, true)$$), '22023|invalid_input|duration', 'settings: duration below 30 refused');
select is(pg_temp.err($$select public.reservation_update_settings('a0000000-0000-0000-0015-000000000001', 301, 60, 14, 8, 6, true)$$), '22023|invalid_input|duration', 'settings: duration above 300 refused');
select is(pg_temp.err($$select public.reservation_update_settings('a0000000-0000-0000-0015-000000000001', 90, -1, 14, 8, 6, true)$$), '22023|invalid_input|min_lead', 'settings: min_lead refused');
select is(pg_temp.err($$select public.reservation_update_settings('a0000000-0000-0000-0015-000000000001', 90, 60, 61, 8, 6, true)$$), '22023|invalid_input|horizon_days', 'settings: horizon above 60 refused');
select is(pg_temp.err($$select public.reservation_update_settings('a0000000-0000-0000-0015-000000000001', 90, 60, 14, 0, 6, true)$$), '22023|invalid_input|max_party', 'settings: max_party refused');
select is(pg_temp.err($$select public.reservation_update_settings('a0000000-0000-0000-0015-000000000001', 90, 60, 14, 8, 51, true)$$), '22023|invalid_input|auto_confirm_max', 'settings: auto_confirm_max refused');
select is(pg_temp.err($$select public.reservation_update_settings('a0000000-0000-0000-0015-000000000001', 90, 60, 14, 8, 6, null)$$), '22023|invalid_input|accepting', 'settings: accepting required');
select is((select s.duration from public.reservation_update_settings('a0000000-0000-0000-0015-000000000001', 90, 60, 14, 8, 6, true) s), 90, 'settings: a manager saves them');
with c as (select * from public.reservation_create('a0000000-0000-0000-0015-000000000001', pg_temp.at(10, '18:00'), 2, 'Ninety', '0722 910 001', null, 'phone', null)) insert into ctx select 'ninety', id::text from c;
select pg_temp.act_pg();
select is((select r.ends_at - r.starts_at from public.reservations r where r.id = (select v::uuid from ctx where k = 'ninety')), interval '90 minutes', 'settings: the new duration applies to new bookings');
select is((select count(*)::int from public.reservation_settings where tenant_id = 'a0000000-0000-0000-0015-000000000001'), 1, 'settings: one row per tenant');
select pg_temp.act_auth('00000000-0000-0000-0015-0000000000a1');
select lives_ok($$select public.reservation_update_settings('a0000000-0000-0000-0015-000000000001', 120, 60, 14, 4, 1, false)$$, 'settings: an owner closes online booking and sets max_party 4, auto_confirm_max 1');
select pg_temp.act_anon();
select is(pg_temp.err($$select * from public.reservation_availability('res-a', current_date + 3, 2)$$), 'RS002|booking_closed|', 'accepting off: availability says booking_closed');
select pg_temp.act_service();
select is(pg_temp.err($$select * from public.reservation_create_guest('res-a', pg_temp.at(11, '18:00'), 2, 'Closed', '0722 920 001', 'c1@example.com', 'email', null)$$), 'RS002|booking_closed|', 'accepting off: create says booking_closed');
select pg_temp.act_anon();
select is((select c.accepting from public.reservation_public_config('res-a') c), false, 'accepting off: the config says so');
select pg_temp.act_auth('00000000-0000-0000-0015-0000000000a1');
select lives_ok($$select public.reservation_update_settings('a0000000-0000-0000-0015-000000000001', 120, 60, 14, 4, 1, true)$$, 'settings: back on');
select pg_temp.act_anon();
select is(split_part(pg_temp.err($$select * from public.reservation_availability('res-a', current_date + 3, 5)$$), '|', 1), '22023', 'max_party 4: a party of 5 is refused');
select pg_temp.act_service();
select is(pg_temp.err($$select * from public.reservation_create_guest('res-a', pg_temp.at(11, '18:00'), 2, 'Req Two', '0722 920 002', 'c2@example.com', 'email', null)$$), 'ok', 'auto_confirm_max 1: a party of 2 is requested');
select pg_temp.act_anon();
select pg_temp.act_pg();
select is((select r.status from public.reservations r where r.name = 'Req Two' and r.tenant_id = 'a0000000-0000-0000-0015-000000000001'), 'requested', 'auto_confirm_max 1: and so it is a request');
select pg_temp.act_auth('00000000-0000-0000-0015-0000000000a1');
select lives_ok($$select public.reservation_update_settings('a0000000-0000-0000-0015-000000000001', 120, 60, 14, 8, 6, true)$$, 'settings: restored');

select pg_temp.act_auth('00000000-0000-0000-0015-0000000000a3');
select is((select count(*)::int from public.reservation_staff_availability('a0000000-0000-0000-0015-000000000001', (now() at time zone 'Europe/Bucharest')::date, 2) where reason = 'too_soon'), 0, 'staff availability: no min_lead for staff');
select is((select count(*)::int from public.reservation_staff_availability('a0000000-0000-0000-0015-000000000001', (now() at time zone 'Europe/Bucharest')::date + 12, 2) where available), 45, 'staff availability: a free day lists its times up to the last one that ends by closing');
select is((select array_agg(f.label order by f.seats, f.table_id)::text from public.reservation_free_tables('a0000000-0000-0000-0015-000000000001', pg_temp.at(12, '19:00'), 3) f), '{A2,A3,A4}', 'free tables: the ones that fit, smallest first');
select is((select array_agg(f.label)::text from public.reservation_free_tables('a0000000-0000-0000-0015-000000000001', pg_temp.at(8, '19:00'), 2) f), '{A4}', 'free tables: seated and booked ones are left out');
select is(pg_temp.err(format($q$select * from public.reservation_free_tables('a0000000-0000-0000-0015-000000000001', %L, 2, %L)$q$, pg_temp.at(8, '19:00'), (select v from ctx where k = 'a2'))), 'ok', 'free tables: p_exclude_id accepted');

-- ================================================================== isolation and roles
-- A's members (all four roles) read A's rows
select pg_temp.act_auth('00000000-0000-0000-0015-0000000000a1');
select cmp_ok((select count(*)::int from public.reservations), '>', 5, 'owner A reads reservations');
select pg_temp.act_auth('00000000-0000-0000-0015-0000000000a2');
select cmp_ok((select count(*)::int from public.reservation_events), '>', 5, 'manager A reads events');
select pg_temp.act_auth('00000000-0000-0000-0015-0000000000a3');
select cmp_ok((select count(*)::int from public.notifications), '>', 3, 'host A reads notifications');
select pg_temp.act_auth('00000000-0000-0000-0015-0000000000a4');
select cmp_ok((select count(*)::int from public.reservation_settings), '>=', 1, 'waiter A reads settings');
select cmp_ok((select count(*)::int from public.reservations where tenant_id <> 'a0000000-0000-0000-0015-000000000001'), '=', 0, 'and only tenant A rows');
-- B and M members see nothing of A
select pg_temp.act_pg();
select pg_temp.ins('b0000000-0000-0000-0015-000000000002', 'b0000000-0000-0000-0015-0000000000d1', pg_temp.at(5, '19:00'), pg_temp.at(5, '19:00') + interval '2 hours', 'booked');
insert into public.reservation_settings (tenant_id, duration) values ('b0000000-0000-0000-0015-000000000002', 100);
select pg_temp.ins('e0000000-0000-0000-0015-000000000003', null, pg_temp.at(5, '19:00'), pg_temp.at(5, '19:00') + interval '2 hours', 'requested');
select pg_temp.act_auth('00000000-0000-0000-0015-0000000000b1');
select is((select count(*)::int from public.reservations where tenant_id <> 'b0000000-0000-0000-0015-000000000002'), 0, 'owner B cannot read A''s reservations');
select is((select count(*)::int from public.reservations), 1, 'owner B reads exactly B''s');
select is((select count(*)::int from public.reservation_events), 0, 'owner B reads none of the events');
select is((select count(*)::int from public.notifications), 0, 'owner B reads none of the notifications');
select is((select count(*)::int from public.reservation_settings where tenant_id <> 'b0000000-0000-0000-0015-000000000002'), 0, 'owner B cannot read A''s settings');
select is(pg_temp.err(format($q$select public.reservation_cancel('b0000000-0000-0000-0015-000000000002', %L, 'x')$q$, (select v from ctx where k = 's1'))), 'RS001|not_found|', 'a foreign reservation id is not_found');
select is(split_part(pg_temp.err(format($q$select public.reservation_confirm('a0000000-0000-0000-0015-000000000001', %L)$q$, pg_temp.rid('tokR1'))), '|', 1), '42501', 'owner B cannot act on tenant A');
select is(split_part(pg_temp.err($$select public.reservation_create('a0000000-0000-0000-0015-000000000001', pg_temp.at(5, '12:00'), 2, 'Intruder', '0722 930 001', null, 'phone', null)$$), '|', 1), '42501', 'owner B cannot create in A');
select is(split_part(pg_temp.err($$select public.reservation_get_settings('a0000000-0000-0000-0015-000000000001')$$), '|', 1), '42501', 'owner B cannot read A''s settings through the function');
select pg_temp.act_auth('00000000-0000-0000-0015-0000000000c1');
select is((select count(*)::int from public.reservations), 0, 'a Menu-plan owner reads no reservations (the plan lacks the feature)');
select is(split_part(pg_temp.err($$select public.reservation_create('e0000000-0000-0000-0015-000000000003', pg_temp.at(5, '12:00'), 2, 'Menu Plan', '0722 930 002', null, 'phone', null)$$), '|', 1), 'PL001', 'a Menu-plan tenant cannot create');
select is(split_part(pg_temp.err($$select public.reservation_get_settings('e0000000-0000-0000-0015-000000000003')$$), '|', 1), 'PL001', 'a Menu-plan tenant cannot read settings');
-- anonymous
select pg_temp.act_anon();
select is(split_part(pg_temp.err($$select count(*) from public.reservations$$), '|', 1), '42501', 'anon cannot select reservations');
select is(split_part(pg_temp.err($$select count(*) from public.notifications$$), '|', 1), '42501', 'anon cannot select notifications');
select is(split_part(pg_temp.err($$select count(*) from public.reservation_events$$), '|', 1), '42501', 'anon cannot select events');
select is(split_part(pg_temp.err($$select count(*) from public.reservation_settings$$), '|', 1), '42501', 'anon cannot select settings');
select is(split_part(pg_temp.err($$select public.reservation_cancel('a0000000-0000-0000-0015-000000000001', gen_random_uuid(), 'x')$$), '|', 1), '42501', 'anon cannot call a staff function');
-- no direct writes, for members either
select pg_temp.act_auth('00000000-0000-0000-0015-0000000000a1');
select is(split_part(pg_temp.err($$insert into public.reservations (tenant_id, starts_at, ends_at, party, name, phone, notify_channel, status, source, manage_token_hash) values ('a0000000-0000-0000-0015-000000000001', now(), now() + interval '2 hours', 2, 'X', '+40722000001', 'phone', 'requested', 'staff', extensions.digest('x', 'sha256'))$$), '|', 1), '42501', 'an owner cannot insert a reservation directly');
select is(split_part(pg_temp.err($$update public.reservations set status = 'cancelled'$$), '|', 1), '42501', 'an owner cannot update reservations directly');
select is(split_part(pg_temp.err($$delete from public.reservations$$), '|', 1), '42501', 'an owner cannot delete reservations directly');
select is(split_part(pg_temp.err($$update public.notifications set status = 'sent'$$), '|', 1), '42501', 'an owner cannot update notifications');
select is(split_part(pg_temp.err($$delete from public.notifications$$), '|', 1), '42501', 'an owner cannot delete notifications');
select is(split_part(pg_temp.err($$insert into public.reservation_events (tenant_id, reservation_id, actor, action) values ('a0000000-0000-0000-0015-000000000001', gen_random_uuid(), 'guest', 'created')$$), '|', 1), '42501', 'an owner cannot insert events');
select is(split_part(pg_temp.err($$update public.reservation_settings set duration = 60$$), '|', 1), '42501', 'an owner cannot update settings directly');
select is(split_part(pg_temp.err($$select manage_token_hash from public.reservations$$), '|', 1), '42501', 'staff cannot read the token hash');
-- the plan feature gates reads
select pg_temp.act_pg();
update public.tenants set plan_code = 'service' where id = 'a0000000-0000-0000-0015-000000000001';
select pg_temp.act_auth('00000000-0000-0000-0015-0000000000a4');
select is((select count(*)::int from public.reservations), 0, 'a downgrade hides the reservations from staff');
select is((select count(*)::int from public.notifications), 0, 'and the outbox');
select pg_temp.act_pg();
update public.tenants set plan_code = 'full' where id = 'a0000000-0000-0000-0015-000000000001';

-- Realtime channel authorization (the :reservations topic)
select pg_temp.act_pg();
select realtime.send('{}'::jsonb, 'reservation', 'tenant:e0000000-0000-0000-0015-000000000003:reservations', true);
select realtime.send('{}'::jsonb, 'reservation', 'tenant:b0000000-0000-0000-0015-000000000002:reservations', true);
select pg_temp.act_auth('00000000-0000-0000-0015-0000000000a4');
select set_config('realtime.topic', 'tenant:a0000000-0000-0000-0015-000000000001:reservations', true);
select cmp_ok((select count(*)::int from realtime.messages where extension = 'broadcast'), '>', 0, 'realtime: a waiter of A reads the :reservations channel');
select pg_temp.act_auth('00000000-0000-0000-0015-0000000000a3');
select cmp_ok((select count(*)::int from realtime.messages where extension = 'broadcast'), '>', 0, 'realtime: so does a host');
select pg_temp.act_auth('00000000-0000-0000-0015-0000000000b1');
select is((select count(*)::int from realtime.messages), 0, 'realtime: B''s owner cannot read A''s channel');
select set_config('realtime.topic', 'tenant:b0000000-0000-0000-0015-000000000002:reservations', true);
select cmp_ok((select count(*)::int from realtime.messages), '>', 0, 'realtime: but reads their own');
select pg_temp.act_auth('00000000-0000-0000-0015-0000000000c1');
select set_config('realtime.topic', 'tenant:e0000000-0000-0000-0015-000000000003:reservations', true);
select is((select count(*)::int from realtime.messages), 0, 'realtime: a Menu-plan member reads nothing (no feature)');
select pg_temp.act_anon();
select set_config('realtime.topic', 'tenant:a0000000-0000-0000-0015-000000000001:reservations', true);
select is((select count(*)::int from realtime.messages), 0, 'realtime: anon reads nothing');
select pg_temp.act_auth('00000000-0000-0000-0015-0000000000a4');
select set_config('realtime.topic', 'tenant:a0000000-0000-0000-0015-000000000001:reservations:extra', true);
select is((select count(*)::int from realtime.messages), 0, 'realtime: a topic with a suffix reads nothing');
select is(split_part(pg_temp.err($$insert into realtime.messages (topic, extension, payload, event, private) values ('tenant:a0000000-0000-0000-0015-000000000001:reservations', 'broadcast', '{}', 'x', true)$$), '|', 1), '42501', 'realtime: clients cannot publish');

-- ================================================================== the outbox claim (service_role, like deliver)
select pg_temp.act_pg();
insert into ctx select 'ob' || row_number() over (order by id), id::text from (select id from public.notifications where tenant_id = 'a0000000-0000-0000-0015-000000000001' and status = 'queued' order by id limit 3) q;
select pg_temp.act_service();
select is(pg_temp.claim(array[(select v::uuid from ctx where k = 'ob1'), (select v::uuid from ctx where k = 'ob2')]), 2, 'deliver: the claim takes the queued rows it was given');
select is(pg_temp.claim(array[(select v::uuid from ctx where k = 'ob1'), (select v::uuid from ctx where k = 'ob2')]), 0, 'deliver: a repeated claim takes nothing, so nothing is sent twice');
select is(pg_temp.claim(array[(select v::uuid from ctx where k = 'ob3')]), 1, 'deliver: another row is claimed on its own');
select is((select count(*)::int from public.notifications where id = (select v::uuid from ctx where k = 'ob1') and status = 'sending' and attempts = 1), 1, 'deliver: a claimed row is sending with attempts = 1');
select lives_ok($$update public.notifications set status = 'sent', sent_at = now(), attempts = attempts + 0 where id = (select v::uuid from ctx where k = 'ob1') and status = 'sending'$$, 'deliver: marks a row sent');
select lives_ok($$update public.notifications set status = 'failed', last_error = 'timeout' where id = (select v::uuid from ctx where k = 'ob2')$$, 'deliver: marks a row failed with an error');
select lives_ok($$update public.notifications set status = 'held' where id = (select v::uuid from ctx where k = 'ob3')$$, 'deliver: holds a row');
select is(split_part(pg_temp.err($$update public.notifications set status = 'queued' where id = (select v::uuid from ctx where k = 'ob1')$$), '|', 1), '23514', 'deliver: a sent row can never go back');
select is(split_part(pg_temp.err($$update public.notifications set status = 'sending' where id = (select v::uuid from ctx where k = 'ob1')$$), '|', 1), '23514', 'deliver: nor be claimed again');
select is(split_part(pg_temp.err($$update public.notifications set status = 'sent' where id = (select v::uuid from ctx where k = 'ob2')$$), '|', 1), '23514', 'deliver: failed cannot jump to sent without a claim');
select is(pg_temp.claim(array[(select v::uuid from ctx where k = 'ob2')]), 0, 'deliver: the claim only takes queued rows (a failed one is left to a retry job)');
select is(split_part(pg_temp.err($$update public.notifications set recipient = 'x@example.com'$$), '|', 1), '42501', 'service_role cannot change the recipient');
select is(split_part(pg_temp.err($$update public.notifications set template = 'reservation_declined'$$), '|', 1), '42501', 'service_role cannot change the template');
select is(split_part(pg_temp.err($$delete from public.notifications$$), '|', 1), '42501', 'service_role cannot delete outbox rows');
select is(split_part(pg_temp.err($$insert into public.notifications (tenant_id, reservation_id, channel, recipient, template) select tenant_id, reservation_id, channel, recipient, template from public.notifications limit 1$$), '|', 1), '42501', 'service_role cannot insert outbox rows');
select cmp_ok((select count(*)::int from public.notifications), '>', 0, 'service_role reads the outbox');
select pg_temp.act_pg();
select is(split_part(pg_temp.err($$update public.notifications set sent_at = now() where status = 'held' and tenant_id = 'a0000000-0000-0000-0015-000000000001'$$), '|', 1), '23514', 'a sent_at without status sent is refused');
select lives_ok($$update public.notifications set status = 'queued' where status = 'held' and tenant_id = 'a0000000-0000-0000-0015-000000000001'$$, 'a held row can be released later');

-- ================================================================== admin: tenants.country
select pg_temp.act_service();
select is((select (public.admin_create_tenant('00000000-0000-0000-0015-0000000000f1', 'Casa Res', 'casa-res', 'Europe/Bucharest', 'RON', 'full')).country), 'RO', 'admin_create_tenant: country defaults to RO');
select is((select (public.admin_create_tenant('00000000-0000-0000-0015-0000000000f1', 'Casa DE', 'casa-de', 'Europe/Berlin', 'EUR', 'full', 'DE')).country), 'DE', 'admin_create_tenant: p_country');
select is(pg_temp.err($$select public.admin_create_tenant('00000000-0000-0000-0015-0000000000f1', 'Casa XX', 'casa-xx', 'Europe/Bucharest', 'RON', 'full', 'XX')$$), '22023|invalid_input|country', 'admin_create_tenant: an unknown country is refused');
select is(pg_temp.err($$select public.admin_create_tenant('00000000-0000-0000-0015-0000000000f1', 'Casa XX', 'casa-xx', 'Europe/Bucharest', 'RON', 'full', 'ro')$$), '22023|invalid_input|country', 'admin_create_tenant: the code is upper case');
select is(pg_temp.err($$select public.admin_create_tenant('00000000-0000-0000-0015-0000000000f1', 'Casa XX', 'casa-xx', 'Europe/Bucharest', 'RON', 'full', null)$$), '22023|invalid_input|country', 'admin_create_tenant: null is refused');
select is((select (public.admin_update_tenant('00000000-0000-0000-0015-0000000000f1', (select id from public.tenants where slug = 'casa-de'), 'Casa DE 2', 'Europe/Berlin')).country), 'DE', 'admin_update_tenant: an omitted country keeps the current one');
select is((select (public.admin_update_tenant('00000000-0000-0000-0015-0000000000f1', (select id from public.tenants where slug = 'casa-de'), 'Casa DE 2', 'Europe/Berlin', 'FR')).country), 'FR', 'admin_update_tenant: p_country changes it');
select is(pg_temp.err($$select public.admin_update_tenant('00000000-0000-0000-0015-0000000000f1', (select id from public.tenants where slug = 'casa-de'), 'Casa DE 2', 'Europe/Berlin', 'XX')$$), '22023|invalid_input|country', 'admin_update_tenant: an unknown country is refused');
select is(pg_temp.err($$select public.admin_update_tenant('00000000-0000-0000-0015-0000000000a1', (select id from public.tenants where slug = 'casa-de'), 'X', 'Europe/Berlin', 'FR')$$), '42501|forbidden|', 'admin_update_tenant: still bound to a platform admin id');
select pg_temp.act_pg();
select is((select count(*)::int from private.admin_audit where action = 'create_tenant' and details->>'country' = 'DE'), 1, 'admin audit records the country');
select is(has_function_privilege('authenticated', 'public.admin_create_tenant(uuid,text,text,text,text,text,text)', 'execute') or has_function_privilege('anon', 'public.admin_create_tenant(uuid,text,text,text,text,text,text)', 'execute')
          or has_function_privilege('authenticated', 'public.admin_update_tenant(uuid,uuid,text,text,text)', 'execute'), false, 'the admin functions stay service_role only');
select is(has_function_privilege('service_role', 'public.admin_create_tenant(uuid,text,text,text,text,text,text)', 'execute') and has_function_privilege('service_role', 'public.admin_update_tenant(uuid,uuid,text,text,text)', 'execute'), true, 'and service_role can run them');
select is((select count(*)::int from pg_proc where proname in ('admin_create_tenant', 'admin_update_tenant') and pronamespace = 'public'::regnamespace), 2, 'no old signature is left behind');
select pg_temp.act_pg();
select is(split_part(pg_temp.err($$update public.tenants set country = 'XX' where id = 'a0000000-0000-0000-0015-000000000001'$$), '|', 1), '23514', 'tenants.country is one of the 16 countries');

-- ================================================================== demo: seed and reset
-- a demo tenant without a floor: reset clears everything and restores the default settings
select pg_temp.act_pg();
insert into ctx select 'dres', pg_temp.ins('dddddddd-0000-0000-0015-00000000000a', null, now() + interval '30 days', now() + interval '30 days 2 hours', 'requested')::text;
insert into public.reservation_events (tenant_id, reservation_id, actor, action) values ('dddddddd-0000-0000-0015-00000000000a', (select v::uuid from ctx where k = 'dres'), 'guest', 'created');
insert into public.notifications (tenant_id, reservation_id, channel, recipient, template) values ('dddddddd-0000-0000-0015-00000000000a', (select v::uuid from ctx where k = 'dres'), 'email', 'direct@example.com', 'reservation_requested');
insert into public.reservation_settings (tenant_id, duration) values ('dddddddd-0000-0000-0015-00000000000a', 60);
select lives_ok($$select private.reset_demo_tenant('dddddddd-0000-0000-0015-00000000000a')$$, 'reset: runs on a demo tenant with reservations');
select is((select (select count(*) from public.reservations where tenant_id = 'dddddddd-0000-0000-0015-00000000000a')::int + (select count(*) from public.reservation_events where tenant_id = 'dddddddd-0000-0000-0015-00000000000a')::int
                 + (select count(*) from public.notifications where tenant_id = 'dddddddd-0000-0000-0015-00000000000a')::int), 0, 'reset: reservations, events and notifications are deleted');
select is((select duration from public.reservation_settings where tenant_id = 'dddddddd-0000-0000-0015-00000000000a'), 120, 'reset: the settings are back to the defaults');
select is(split_part(pg_temp.err($$select private.seed_demo_reservations('a0000000-0000-0000-0015-000000000001')$$), '|', 1), 'PL004', 'seed: refuses a tenant that is not a demo');
select is(split_part(pg_temp.err($$select private.reset_demo_tenant('a0000000-0000-0000-0015-000000000001')$$), '|', 1), 'PL004', 'reset: refuses a tenant that is not a demo');
-- the seeded bistro: 11 bookings, 4 held messages
select is((select count(*)::int from public.reservations where tenant_id = '10000000-0000-0000-0000-000000000001'), 11, 'seed: bistro has its bookings');
select is((select count(*)::int from public.notifications where tenant_id = '10000000-0000-0000-0000-000000000001' and status = 'held'), 4, 'seed: bistro has held outbox rows');
select is((select count(*)::int from public.reservations where tenant_id = '10000000-0000-0000-0000-000000000001' and status = 'requested'), 1, 'seed: one requested booking');
select is((select (r.status, d.label)::text from public.reservations r join public.dining_tables d on d.id = r.table_id where r.tenant_id = '10000000-0000-0000-0000-000000000001' and r.status = 'seated'), '(seated,S2)', 'seed: a seated booking on S2 (the sample floor''s seated order)');
select is((select count(*)::int from public.reservations where tenant_id = '10000000-0000-0000-0000-000000000001' and starts_at > now() and status in ('booked', 'requested')), 8, 'seed: bookings today and on the next days');
select is((select count(*)::int from public.reservations r where r.tenant_id = '10000000-0000-0000-0000-000000000001' and not exists (select 1 from public.reservation_events e where e.reservation_id = r.id)), 0, 'seed: every booking has an event');
select is((select count(*)::int from public.reservations where tenant_id = '10000000-0000-0000-0000-000000000001' and phone !~ '^\+40721000[0-9]{3}$'), 0, 'seed: only fictional phone numbers');
select is((select count(*)::int from public.reservations where tenant_id = '10000000-0000-0000-0000-000000000001' and email !~ '@example\.com$'), 0, 'seed: only example.com emails');
-- dirty the bistro, then reset
delete from public.notifications where tenant_id = '10000000-0000-0000-0000-000000000001';
delete from public.reservation_events where tenant_id = '10000000-0000-0000-0000-000000000001';
delete from public.reservations where tenant_id = '10000000-0000-0000-0000-000000000001' and name = 'Ana Barbu';
select pg_temp.ins('10000000-0000-0000-0000-000000000001', 'd0000000-0000-0000-0001-000000000010', pg_temp.at(20, '12:00'), pg_temp.at(20, '12:00') + interval '2 hours', 'booked');
insert into public.reservation_settings (tenant_id, duration) values ('10000000-0000-0000-0000-000000000001', 45) on conflict (tenant_id) do update set duration = 60, accepting = false;
select lives_ok($$select private.reset_demo_tenant('10000000-0000-0000-0000-000000000001')$$, 'reset: runs on the bistro');
select is((select count(*)::int from public.reservations where tenant_id = '10000000-0000-0000-0000-000000000001'), 11, 'reset: the bookings are re-seeded');
select is((select count(*)::int from public.reservations where tenant_id = '10000000-0000-0000-0000-000000000001' and name in ('Direct Guest')), 0, 'reset: a stray booking is gone');
select is((select count(*)::int from public.notifications where tenant_id = '10000000-0000-0000-0000-000000000001' and status = 'held'), 4, 'reset: the held messages are back');
select is((select count(*)::int from public.reservation_events where tenant_id = '10000000-0000-0000-0000-000000000001'), 12, 'reset: events are back (11 created, 1 arrived)');
select is((select (duration, accepting)::text from public.reservation_settings where tenant_id = '10000000-0000-0000-0000-000000000001'), '(120,t)', 'reset: the settings are restored');
select lives_ok($$select private.seed_demo_reservations('10000000-0000-0000-0000-000000000001')$$, 'seed: a second run is harmless');
select is((select count(*)::int from public.reservations where tenant_id = '10000000-0000-0000-0000-000000000001'), 11, 'seed: and adds nothing');
select is(has_function_privilege('authenticated', 'private.seed_demo_reservations(uuid)', 'execute') or has_function_privilege('anon', 'private.seed_demo_reservations(uuid)', 'execute'), false, 'seed: not executable by clients');

select * from finish();
rollback;
