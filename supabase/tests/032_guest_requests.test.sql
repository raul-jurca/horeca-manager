-- Spec 008 (guest requests), part 008a: table codes, guest requests, the guest functions, the staff functions, the order
-- and member triggers, expiry, the prune, the Realtime topic and the demo.
--
-- Persona helpers: act_pg / act_anon / act_service / act_auth(user) / act_mng(user) (act_mng also opens a manage session).
-- err(sql) runs a statement and returns 'ok' or 'SQLSTATE|message|detail'; a refused call rolls its own effects back.
-- NOTE: now() is the start of this one transaction. A request "made 31 minutes ago" is inserted with now() - 31 minutes.
begin;
select no_plan();

-- ================================================================== fixtures (as postgres)
create temp table ids (k text primary key, id uuid not null);
grant select on ids to public;
insert into ids
select k, ('32b00000-0000-0000-0000-' || lpad((row_number() over (order by k))::text, 12, '0'))::uuid
from unnest(array['oa', 'ma', 'ha', 'wa', 'wa2', 'wa3', 'ka', 'ob', 'wb', 'oc', 'wc', 'wh', 'od', 'oh']) as k;
create function pg_temp.u(p_k text) returns uuid language sql stable as $$ select id from ids where k = p_k $$;
create function pg_temp.tn(p_k text) returns uuid language sql immutable as $$
  select ('32a00000-0000-0000-0000-' || lpad(ascii(p_k)::text, 12, '0'))::uuid $$;   -- tenant keys are single letters
create function pg_temp.tb(p_t text, p_n int) returns uuid language sql immutable as $$
  select ('32d00000-0000-0000-0000-' || lpad(ascii(p_t)::text || lpad(p_n::text, 3, '0'), 12, '0'))::uuid $$;

insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at)
select i.id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', i.k || '@gr.local', now() from ids i;

-- A: Full, no opening hours. B: Full. C: Service (no guest_requests). H: Full, closed now. D: demo, closed now.
-- K: Full, for the tenant cap. M and S: opening hours spanning midnight and a DST gap.
insert into public.tenants (id, slug, name, plan_code, is_demo, timezone) values
  (pg_temp.tn('A'), 'gr-a', 'Guest A', 'full', false, 'Europe/Bucharest'),
  (pg_temp.tn('B'), 'gr-b', 'Guest B', 'full', false, 'Europe/Bucharest'),
  (pg_temp.tn('C'), 'gr-c', 'Guest C', 'service', false, 'Europe/Bucharest'),
  (pg_temp.tn('H'), 'gr-h', 'Guest H', 'full', false, 'UTC'),
  (pg_temp.tn('D'), 'gr-d', 'Guest D', 'full', true, 'UTC'),
  (pg_temp.tn('K'), 'gr-k', 'Guest K', 'full', false, 'UTC'),
  (pg_temp.tn('M'), 'gr-m', 'Guest M', 'full', false, 'Europe/Bucharest'),
  (pg_temp.tn('S'), 'gr-s', 'Guest S', 'full', false, 'Europe/Bucharest');
insert into public.tenant_members (tenant_id, user_id, role, display_name) values
  (pg_temp.tn('A'), pg_temp.u('oa'), 'owner', 'Olga'),
  (pg_temp.tn('A'), pg_temp.u('ma'), 'manager', 'Mara'),
  (pg_temp.tn('A'), pg_temp.u('ha'), 'host', 'Hana'),
  (pg_temp.tn('A'), pg_temp.u('wa'), 'waiter', 'Wanda'),
  (pg_temp.tn('A'), pg_temp.u('wa2'), 'waiter', 'Walt'),
  (pg_temp.tn('A'), pg_temp.u('wa3'), 'waiter', 'Wren'),
  (pg_temp.tn('A'), pg_temp.u('ka'), 'kitchen', 'Kai'),
  (pg_temp.tn('B'), pg_temp.u('ob'), 'owner', 'Bea'),
  (pg_temp.tn('B'), pg_temp.u('wb'), 'waiter', 'Walter B'),
  (pg_temp.tn('C'), pg_temp.u('oc'), 'owner', 'Cleo'),
  (pg_temp.tn('C'), pg_temp.u('wc'), 'waiter', 'Walter C'),
  (pg_temp.tn('H'), pg_temp.u('wh'), 'waiter', 'Walter H'),
  (pg_temp.tn('D'), pg_temp.u('od'), 'owner', 'Dora');
-- Wren is switched off from the start: not a valid assignee
update public.tenant_members set active = false where user_id = pg_temp.u('wa3');

insert into public.areas (id, tenant_id, name, sort_order)
select pg_temp.tb(t, 0), pg_temp.tn(t), 'Hall ' || t, 1 from unnest(array['A', 'B', 'C', 'H', 'D', 'K', 'M', 'S']) t;
-- A: T1..T9 (T9 is archived later); the others have T1 (and H, D a second table)
insert into public.dining_tables (id, tenant_id, area_id, label, seats, pos_x, pos_y)
select pg_temp.tb('A', n), pg_temp.tn('A'), pg_temp.tb('A', 0), 'T' || n, 4, (n - 1) * 2, 0 from generate_series(1, 9) n;
insert into public.dining_tables (id, tenant_id, area_id, label, seats, pos_x, pos_y)
select pg_temp.tb(t, n), pg_temp.tn(t), pg_temp.tb(t, 0), 'T' || n, 4, (n - 1) * 2, 0
from unnest(array['B', 'C', 'K', 'M', 'S']) t, generate_series(1, 1) n;
insert into public.dining_tables (id, tenant_id, area_id, label, seats, pos_x, pos_y)
select pg_temp.tb(t, n), pg_temp.tn(t), pg_temp.tb(t, 0), 'T' || n, 4, (n - 1) * 2, 0
from unnest(array['H', 'D']) t, generate_series(1, 2) n;

-- H and D: one row three weekdays ahead (never today, never spilling into today): closed now. M: Friday 22:00 to 02:00.
-- S: Saturday 18:00 to 04:00 (04:00 is the end of the DST gap on 2027-03-28: the case "spring change" of hours-cases.ts).
insert into public.opening_hours (tenant_id, weekday, opens_at, closes_at)
select pg_temp.tn(t), (extract(isodow from now() at time zone 'UTC')::int - 1 + 3) % 7, '10:00', '12:00' from unnest(array['H', 'D']) t;
insert into public.opening_hours (tenant_id, weekday, opens_at, closes_at) values
  (pg_temp.tn('M'), 4, '22:00', '02:00'),
  (pg_temp.tn('S'), 5, '18:00', '04:00');

-- the tokens, readable by every persona through settings (a table_codes select is not for everybody)
create function pg_temp.keep_tokens() returns void language sql as $$
  select set_config('tok.' || replace(t.slug, '-', '_') || '_' || lower(d.label), c.token, false)
  from public.table_codes c
  join public.dining_tables d on d.tenant_id = c.tenant_id and d.id = c.table_id
  join public.tenants t on t.id = c.tenant_id where t.slug like 'gr-%' $$;
select pg_temp.keep_tokens();
create function pg_temp.tok(p_slug text, p_label text) returns text language sql stable as $$
  select current_setting('tok.' || replace(p_slug, '-', '_') || '_' || lower(p_label)) $$;
create function pg_temp.g(p_k text) returns text language sql stable as $$ select current_setting('t.' || p_k) $$;
-- requests made through the guest functions, with the one-time secret they returned
create temp table made (k text primary key, id uuid, secret text);
grant all on made to public;
create function pg_temp.mid(p_k text) returns uuid language sql stable as $$ select id from made where k = p_k $$;
create function pg_temp.msecret(p_k text) returns text language sql stable as $$ select secret from made where k = p_k $$;

-- ---- personas
create function pg_temp.act_pg() returns void language sql as $$
  select set_config('role', 'postgres', true), set_config('request.jwt.claims', '', true) $$;
create function pg_temp.act_anon() returns void language sql as $$
  select set_config('request.jwt.claims', '', true), set_config('role', 'anon', true) $$;
create function pg_temp.act_service() returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true), set_config('role', 'service_role', true) $$;
create function pg_temp.act_auth(p_k text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(p_k), 'role', 'authenticated')::text, true),
         set_config('role', 'authenticated', true) $$;
create function pg_temp.sid(p_user uuid) returns uuid language sql immutable as $$ select md5(p_user::text)::uuid $$;
create function pg_temp.open_manage_session(p_user uuid) returns uuid language sql security definer as $$
  insert into auth.sessions (id, user_id) values (pg_temp.sid(p_user), p_user) on conflict (id) do nothing;
  insert into private.manage_sessions (user_id, tenant_id, session_id)
  select m.user_id, m.tenant_id, pg_temp.sid(p_user) from public.tenant_members m where m.user_id = p_user
  on conflict (user_id, tenant_id, session_id) do update set issued_at = now(), last_seen_at = now(), revoked_at = null;
  select pg_temp.sid(p_user);
$$;
create function pg_temp.act_mng(p_k text) returns void language plpgsql as $$
begin
  perform pg_temp.open_manage_session(pg_temp.u(p_k));
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(p_k), 'role', 'authenticated', 'session_id', pg_temp.sid(pg_temp.u(p_k)))::text, true);
  perform set_config('role', 'authenticated', true);
end $$;
create function pg_temp.err(p_sql text) returns text language plpgsql as $$
declare s text; m text; d text;
begin
  execute p_sql;
  return 'ok';
exception when others then
  get stacked diagnostics s = returned_sqlstate, m = message_text, d = pg_exception_detail;
  return s || '|' || m || '|' || coalesce(d, '');
end $$;
create function pg_temp.st(p_sql text) returns text language sql as $$ select split_part(pg_temp.err(p_sql), '|', 1) $$;

-- a live request made directly (as postgres), for the staff and expiry tests
create function pg_temp.mk(p_label text, p_kind text, p_status text, p_created_ago interval, p_taken_ago interval default null,
                           p_extras text[] default '{}', p_tenant text default 'A') returns uuid language plpgsql as $$
declare v_id uuid := gen_random_uuid();
begin
  insert into public.guest_requests (id, tenant_id, table_id, kind, extras, payment, separate, status, taken_by, created_at, taken_at, resolved_at)
  values (v_id, pg_temp.tn(p_tenant), (select d.id from public.dining_tables d where d.tenant_id = pg_temp.tn(p_tenant) and d.label = p_label), p_kind,
          case when p_kind = 'extras' then p_extras else '{}' end, case when p_kind = 'bill' then 'card' end, case when p_kind = 'bill' then false end,
          p_status, case when p_status = 'taken' then pg_temp.u('wa') end, now() - p_created_ago,
          case when p_status in ('taken', 'done') then now() - coalesce(p_taken_ago, p_created_ago) end,
          case when p_status in ('done', 'cancelled', 'expired') then now() - coalesce(p_taken_ago, p_created_ago) end);
  return v_id;
end $$;

-- ================================================================== 1. table codes
select is((select count(*)::int from public.dining_tables d where not exists (select 1 from public.table_codes c where c.table_id = d.id)), 0, 'codes: every table that exists has a code (the backfill and the trigger)');
select is((select count(*)::int from public.table_codes where token !~ '^[A-Za-z0-9_-]{22}$'), 0, 'codes: every token is 22 base64url characters');
select is((select count(distinct token)::int from public.table_codes), (select count(*)::int from public.table_codes), 'codes: the tokens are distinct');
select is((select count(*)::int from public.table_codes c where c.tenant_id = pg_temp.tn('A')), 9, 'codes: tenant A has one per table');
insert into public.dining_tables (id, tenant_id, area_id, label, seats, pos_x, pos_y) values (pg_temp.tb('A', 50), pg_temp.tn('A'), pg_temp.tb('A', 0), 'NEW', 2, 0, 5);
select is((select count(*)::int from public.table_codes where table_id = pg_temp.tb('A', 50)), 1, 'codes: a new table gets its code at once (trigger)');
select set_config('t.new_token', (select token from public.table_codes where table_id = pg_temp.tb('A', 50)), false);
update public.dining_tables set label = 'NEW2', pos_x = 4 where id = pg_temp.tb('A', 50);
select is((select token from public.table_codes where table_id = pg_temp.tb('A', 50)), pg_temp.g('new_token'), 'codes: renaming or moving the table keeps the code');
delete from public.dining_tables where id = pg_temp.tb('A', 50);
select is((select count(*)::int from public.table_codes where table_id = pg_temp.tb('A', 50)), 0, 'codes: deleting the table deletes its code');
select throws_ok($$update public.table_codes set token = 'short' where table_id = (select table_id from public.table_codes limit 1)$$, '23514', null, 'codes: the token format is a check');
select throws_ok($$update public.table_codes set token = (select token from public.table_codes c2 where c2.table_id = pg_temp.tb('A', 2)) where table_id = pg_temp.tb('A', 1)$$, '23505', null, 'codes: a token is unique');

-- visibility: owner and manager of A read A's codes; waiter, host, kitchen nothing; B nothing of A's; anon is refused
select pg_temp.act_auth('oa');
select is((select count(*)::int from public.table_codes where tenant_id = pg_temp.tn('A')), 9, 'codes RLS: the owner of A reads A''s nine codes');
select is((select count(*)::int from public.table_codes where tenant_id <> pg_temp.tn('A')), 0, 'codes RLS: and no other restaurant''s');
select pg_temp.act_auth('ma');
select is((select count(*)::int from public.table_codes), 9, 'codes RLS: the manager of A reads them too');
select pg_temp.act_auth('wa');
select is((select count(*)::int from public.table_codes), 0, 'codes RLS: a waiter reads none');
select pg_temp.act_auth('ha');
select is((select count(*)::int from public.table_codes), 0, 'codes RLS: a host reads none');
select pg_temp.act_auth('ka');
select is((select count(*)::int from public.table_codes), 0, 'codes RLS: kitchen reads none');
select pg_temp.act_auth('ob');
select is((select count(*)::int from public.table_codes where tenant_id = pg_temp.tn('A')), 0, 'codes RLS: B''s owner reads none of A''s');
select is((select count(*)::int from public.table_codes), 1, 'codes RLS: only B''s own');
select pg_temp.act_auth('oc');
select is((select count(*)::int from public.table_codes), 0, 'codes RLS: a Service-plan owner reads none (no guest_requests)');
select pg_temp.act_anon();
select is(pg_temp.st('select * from public.table_codes'), '42501', 'codes RLS: anon has no grant');
-- nobody writes directly
select pg_temp.act_auth('oa');
select is(pg_temp.st($$insert into public.table_codes (table_id, tenant_id) values (gen_random_uuid(), pg_temp.tn('A'))$$), '42501', 'codes write: the owner cannot insert');
select is(pg_temp.st($$update public.table_codes set token = repeat('a', 22)$$), '42501', 'codes write: the owner cannot update');
select is(pg_temp.st($$delete from public.table_codes$$), '42501', 'codes write: the owner cannot delete');
select pg_temp.act_anon();
select is(pg_temp.st($$update public.table_codes set token = repeat('a', 22)$$), '42501', 'codes write: anon cannot update');
select pg_temp.act_service();
select is(pg_temp.st('select * from public.table_codes'), '42501', 'codes: the service role has no direct grant either (the functions are its door)');
select is(pg_temp.st($$update public.table_codes set token = repeat('a', 22)$$), '42501', 'codes write: nor can it update');
select pg_temp.act_pg();

-- ================================================================== 2. tenant_open_at (AC 9): midnight, DST, no hours
select is(private.tenant_open_at(pg_temp.tn('A'), now()), true, 'open_at: a tenant with no hours rows is open');
select is(private.tenant_open_at(pg_temp.tn('M'), '2027-01-15 19:59:00+00'), false, 'open_at: Friday 21:59 local, an hour before the span opens: closed');
select is(private.tenant_open_at(pg_temp.tn('M'), '2027-01-15 20:00:00+00'), true, 'open_at: Friday 22:00 local: open');
select is(private.tenant_open_at(pg_temp.tn('M'), '2027-01-15 23:59:59+00'), true, 'open_at: Saturday 01:59 local, inside the span that crosses midnight: open');
select is(private.tenant_open_at(pg_temp.tn('M'), '2027-01-16 00:00:00+00'), false, 'open_at: Saturday 02:00 local, the span has ended: closed');
select is(private.tenant_open_at(pg_temp.tn('M'), '2027-01-16 20:00:00+00'), false, 'open_at: Saturday 22:00 has no row: closed');
select is(private.tenant_open_at(pg_temp.tn('S'), '2027-03-27 15:59:00+00'), false, 'open_at DST: Saturday 17:59 local: closed');
select is(private.tenant_open_at(pg_temp.tn('S'), '2027-03-27 16:00:00+00'), true, 'open_at DST: Saturday 18:00 local: open');
select is(private.tenant_open_at(pg_temp.tn('S'), '2027-03-28 00:59:59+00'), true, 'open_at DST: 02:59 local, just before the clocks jump: open');
select is(private.tenant_open_at(pg_temp.tn('S'), '2027-03-28 01:00:00+00'), false, 'open_at DST: 04:00 local (01:00Z), the end of the row: closed (the end is 01:00Z, as in hours-cases.ts)');
select is(private.tenant_open_at(pg_temp.tn('H'), now()), false, 'open_at: H, whose only row is three days ahead: closed now');
select is(private.guest_request_state('open', now() - interval '29 minutes', null, now()), 'open', 'state: open at 29 minutes');
select is(private.guest_request_state('open', now() - interval '30 minutes', null, now()), 'expired', 'state: open at 30 minutes is expired');
select is(private.guest_request_state('taken', now() - interval '3 hours', now() - interval '59 minutes', now()), 'taken', 'state: taken at 59 minutes');
select is(private.guest_request_state('taken', now() - interval '3 hours', now() - interval '60 minutes', now()), 'done', 'state: taken at 60 minutes is done');
select is(private.guest_request_state('cancelled', now() - interval '3 hours', null, now()), 'cancelled', 'state: a resolved status is kept');

-- ================================================================== 3. the table constraints (as postgres)
select pg_temp.mk('T9', 'call', 'open', interval '1 minute');
select throws_ok($$select pg_temp.mk('T9', 'call', 'open', interval '2 minutes')$$, '23505', null, 'index: one open call per table');
select throws_ok($$select pg_temp.mk('T9', 'call', 'taken', interval '2 minutes', interval '1 minute')$$, '23505', null, 'index: a taken call counts too');
select lives_ok($$select pg_temp.mk('T9', 'call', 'done', interval '2 hours', interval '90 minutes')$$, 'index: a done call does not');
select pg_temp.mk('T9', 'extras', 'open', interval '1 minute', null, array['water']);
select throws_ok($$select pg_temp.mk('T9', 'extras', 'open', interval '2 minutes', null, array['napkins'])$$, '23505', null, 'index: one open extras request per table');
select lives_ok($$select pg_temp.mk('T9', 'extras', 'taken', interval '5 minutes', interval '3 minutes', array['napkins'])$$, 'index: a taken extras request does not block');
select throws_ok($$insert into public.guest_requests (tenant_id, table_id, kind, extras) values (pg_temp.tn('A'), pg_temp.tb('A', 8), 'call', array['water'])$$, '23514', null, 'check: a call has no extras');
select throws_ok($$insert into public.guest_requests (tenant_id, table_id, kind, extras) values (pg_temp.tn('A'), pg_temp.tb('A', 8), 'extras', array['water', 'water'])$$, '23514', null, 'check: extras are distinct');
select throws_ok($$insert into public.guest_requests (tenant_id, table_id, kind, extras) values (pg_temp.tn('A'), pg_temp.tb('A', 8), 'extras', array['pizza'])$$, '23514', null, 'check: extras come from the fixed list');
select throws_ok($$insert into public.guest_requests (tenant_id, table_id, kind) values (pg_temp.tn('A'), pg_temp.tb('A', 8), 'bill')$$, '23514', null, 'check: a bill request has a payment and a separate flag');
select throws_ok($$insert into public.guest_requests (tenant_id, table_id, kind, payment, separate) values (pg_temp.tn('A'), pg_temp.tb('A', 8), 'call', 'card', false)$$, '23514', null, 'check: only a bill request has a payment');
select throws_ok($$insert into public.guest_requests (tenant_id, table_id, kind, status, resolved_at, secret_hash) values (pg_temp.tn('A'), pg_temp.tb('A', 8), 'call', 'done', now(), extensions.digest('x', 'sha256'))$$, '23514', null, 'check: the secret hash exists only while the request is open');
select throws_ok($$insert into public.guest_requests (tenant_id, table_id, kind, status) values (pg_temp.tn('A'), pg_temp.tb('A', 8), 'call', 'taken')$$, '23514', null, 'check: a taken request has a taken time');
select throws_ok($$insert into public.guest_requests (tenant_id, table_id, kind, status) values (pg_temp.tn('A'), pg_temp.tb('A', 8), 'call', 'done')$$, '23514', null, 'check: a done request has a resolved time');
select throws_ok($$insert into public.guest_requests (tenant_id, table_id, kind) values (pg_temp.tn('A'), pg_temp.tb('B', 1), 'call')$$, '23503', null, 'composite key: a request cannot name another tenant''s table');
delete from public.guest_requests where tenant_id = pg_temp.tn('A');

-- ================================================================== 4. guest_request_create: lookups, plan, tenant, input
select pg_temp.act_service();
select is(pg_temp.st(format($$select * from public.guest_request_create('gr-a', %L, 'call')$$, 'AAAAAAAAAAAAAAAAAAAAAA')), 'GR001', 'create: an unknown token is GR001');
select is(pg_temp.st(format($$select * from public.guest_request_create('gr-b', %L, 'call')$$, pg_temp.tok('gr-a', 'T1'))), 'GR001', 'create: A''s token with B''s slug is GR001');
select is(pg_temp.st(format($$select * from public.guest_request_create('gr-a', %L, 'call')$$, pg_temp.tok('gr-b', 'T1'))), 'GR001', 'create: B''s token with A''s slug is GR001, the same as an unknown one');
select is(pg_temp.st($$select * from public.guest_request_create('no-such', 'AAAAAAAAAAAAAAAAAAAAAA', 'call')$$), 'GR001', 'create: an unknown slug is GR001');
select is(pg_temp.st($$select * from public.guest_request_create('gr-a', 'not a token', 'call')$$), 'GR001', 'create: a malformed token is GR001');
select is(pg_temp.err($$select * from public.guest_request_create('gr-a', 'AAAAAAAAAAAAAAAAAAAAAA', 'call')$$), pg_temp.err(format($$select * from public.guest_request_create('gr-b', %L, 'call')$$, pg_temp.tok('gr-a', 'T1'))), 'create: the answer does not say whether the token ever existed');
select is(pg_temp.st(format($$select * from public.guest_request_create('gr-c', %L, 'call')$$, pg_temp.tok('gr-c', 'T1'))), 'PL001', 'create: a restaurant without guest_requests is PL001');
select is(pg_temp.st(format($$select * from public.guest_request_create('gr-a', %L, 'wave')$$, pg_temp.tok('gr-a', 'T1'))), '22023', 'create: an unknown kind is 22023');
select is(pg_temp.st(format($$select * from public.guest_request_create('gr-a', %L, 'extras', array['pizza'])$$, pg_temp.tok('gr-a', 'T1'))), '22023', 'create: an unknown extra is 22023');
select is(pg_temp.st(format($$select * from public.guest_request_create('gr-a', %L, 'extras', '{}')$$, pg_temp.tok('gr-a', 'T1'))), '22023', 'create: an empty extras request is 22023');
select is(pg_temp.st(format($$select * from public.guest_request_create('gr-a', %L, 'extras')$$, pg_temp.tok('gr-a', 'T1'))), '22023', 'create: extras without items is 22023');
select is(pg_temp.st(format($$select * from public.guest_request_create('gr-a', %L, 'call', array['water'])$$, pg_temp.tok('gr-a', 'T1'))), '22023', 'create: a call with extras is 22023');
select is(pg_temp.st(format($$select * from public.guest_request_create('gr-a', %L, 'bill')$$, pg_temp.tok('gr-a', 'T2'))), '22023', 'create: a bill request without a payment is 22023');
select is(pg_temp.st(format($$select * from public.guest_request_create('gr-a', %L, 'bill', null, 'cheque', false)$$, pg_temp.tok('gr-a', 'T2'))), '22023', 'create: an unknown payment is 22023');
select is(pg_temp.st(format($$select * from public.guest_request_create('gr-a', %L, 'call', null, 'card')$$, pg_temp.tok('gr-a', 'T1'))), '22023', 'create: a call with a payment is 22023');
select pg_temp.act_pg();
update public.tenants set deactivated_at = now() where id = pg_temp.tn('A');
select pg_temp.act_service();
select is(pg_temp.st(format($$select * from public.guest_request_create('gr-a', %L, 'call')$$, pg_temp.tok('gr-a', 'T1'))), 'QU010', 'create: a deactivated restaurant is QU010 (tenant_deactivated)');
select is(pg_temp.st(format($$select * from public.guest_request_cancel('gr-a', %L, gen_random_uuid(), repeat('a', 64))$$, pg_temp.tok('gr-a', 'T1'))), 'QU010', 'cancel: and so is a cancel');
select pg_temp.act_anon();
select is(pg_temp.st(format($$select * from public.guest_request_status('gr-a', %L)$$, pg_temp.tok('gr-a', 'T1'))), 'QU010', 'status: and the status read');
select pg_temp.act_pg();
update public.tenants set deactivated_at = null where id = pg_temp.tn('A');
select is((select count(*)::int from public.guest_requests where tenant_id in (pg_temp.tn('A'), pg_temp.tn('B'), pg_temp.tn('C'))), 0, 'create: none of the refused calls wrote a row');

-- ================================================================== 5. create: call and extras (dedupe, merge)
select pg_temp.act_service();
insert into made select 'call1', r.request_id, r.secret from public.guest_request_create('gr-a', pg_temp.tok('gr-a', 'T1'), 'call') r;
select is(length(pg_temp.msecret('call1')), 64, 'call: a new request returns a one-time secret of 64 hex characters');
select pg_temp.act_pg();
select is((select encode(secret_hash, 'hex') from public.guest_requests where id = pg_temp.mid('call1')), encode(extensions.digest(pg_temp.msecret('call1'), 'sha256'), 'hex'), 'call: only the SHA-256 of the secret is stored');
select is((select status || '/' || kind from public.guest_requests where id = pg_temp.mid('call1')), 'open/call', 'call: stored open');
select pg_temp.act_service();
select is((select (r.request_id = pg_temp.mid('call1')) || '/' || coalesce(r.secret, 'none') from public.guest_request_create('gr-a', pg_temp.tok('gr-a', 'T1'), 'call') r), 'true/none', 'call: a second call at the table returns the open one, without a secret');
select pg_temp.act_pg();
select is((select count(*)::int from public.guest_requests where tenant_id = pg_temp.tn('A') and table_id = pg_temp.tb('A', 1) and kind = 'call'), 1, 'call: and makes no second row');
select pg_temp.act_service();
select set_config('t.ex1', (select request_id::text from public.guest_request_create('gr-a', pg_temp.tok('gr-a', 'T1'), 'extras', array['water'])), false);
select is((select r.extras::text from public.guest_request_create('gr-a', pg_temp.tok('gr-a', 'T1'), 'extras', array['napkins', 'water', 'napkins']) r), '{napkins,water}', 'extras: a second request adds its items to the open one (sorted, no duplicates)');
select pg_temp.act_pg();
select is((select count(*)::int from public.guest_requests where table_id = pg_temp.tb('A', 1) and kind = 'extras'), 1, 'extras: still one row');
select pg_temp.act_service();
select is((select r.request_id::text from public.guest_request_create('gr-a', pg_temp.tok('gr-a', 'T1'), 'extras', array['water']) r), pg_temp.g('ex1'), 'extras: asking again for the same items returns the same request');
select pg_temp.act_auth('wa');
select is((select t.status from public.requests_take(pg_temp.tn('A'), pg_temp.g('ex1')::uuid) t), 'taken', 'extras: a waiter takes it');
select pg_temp.act_service();
select isnt((select r.request_id::text from public.guest_request_create('gr-a', pg_temp.tok('gr-a', 'T1'), 'extras', array['cutlery']) r), pg_temp.g('ex1'), 'extras: once taken, a new request makes a new row');
select pg_temp.act_pg();
select is((select r.extras::text from public.guest_requests r where r.id = pg_temp.g('ex1')::uuid), '{napkins,water}', 'extras: and the taken one is unchanged');
-- stale rows are persisted first, so an expired open call does not block a new one
select pg_temp.act_pg();
select set_config('t.stale', pg_temp.mk('T2', 'call', 'open', interval '31 minutes')::text, false);
select pg_temp.act_service();
select isnt((select r.request_id::text from public.guest_request_create('gr-a', pg_temp.tok('gr-a', 'T2'), 'call') r), pg_temp.g('stale'), 'stale: an expired open call is replaced by a new request');
select pg_temp.act_pg();
select is((select status from public.guest_requests where id = pg_temp.g('stale')::uuid), 'expired', 'stale: the old row was persisted as expired');
select is((select resolved_at from public.guest_requests where id = pg_temp.g('stale')::uuid), now() - interval '1 minute', 'stale: with the moment it logically expired (made + 30 minutes)');
select is((select secret_hash is null from public.guest_requests where id = pg_temp.g('stale')::uuid), true, 'stale: and its secret hash is cleared');
delete from public.guest_requests where tenant_id = pg_temp.tn('A');

-- ================================================================== 6. create: bill requests and the bill flag (AC 13)
select pg_temp.act_auth('wa');
select set_config('t.o2', (public.pos_open_order(pg_temp.tn('A'), pg_temp.tb('A', 2), 2)).id::text, false);
select set_config('t.o3', (public.pos_open_order(pg_temp.tn('A'), pg_temp.tb('A', 3), 2)).id::text, false);
select set_config('t.o3_v', (public.pos_set_bill_requested(pg_temp.tn('A'), pg_temp.g('o3')::uuid, true, 1)).version::text, false);
select pg_temp.act_service();
select is(pg_temp.err(format($$select * from public.guest_request_create('gr-a', %L, 'bill', null, 'card', false)$$, pg_temp.tok('gr-a', 'T1'))), 'GR003|no_open_order|', 'bill: no open order, no bill request (GR003)');
insert into made select 'bill2', r.request_id, r.secret from public.guest_request_create('gr-a', pg_temp.tok('gr-a', 'T2'), 'bill', null, 'card', false) r;
select pg_temp.act_pg();
select is((select (o.bill_requested_at is not null) || '/' || o.version from public.orders o where o.id = pg_temp.g('o2')::uuid), 'true/1', 'bill: sets bill_requested_at on the open order without bumping the version');
select is((select r.set_bill_flag || '/' || r.order_id::text from public.guest_requests r where r.id = pg_temp.mid('bill2')), 'true/' || pg_temp.g('o2'), 'bill: the request remembers that it set the flag, and its order');
select pg_temp.act_service();
select is((select r.request_id::text || '/' || r.payment || '/' || r.separate from public.guest_request_create('gr-a', pg_temp.tok('gr-a', 'T2'), 'bill', null, 'cash', true) r), pg_temp.mid('bill2')::text || '/cash/true', 'bill: a second request changes the payment of the open one');
select pg_temp.act_pg();
select is((select count(*)::int from public.guest_requests where table_id = pg_temp.tb('A', 2) and kind = 'bill'), 1, 'bill: still one row');
select pg_temp.act_service();
select pg_temp.act_auth('wa');
select is((select t.status from public.requests_take(pg_temp.tn('A'), pg_temp.mid('bill2')) t), 'taken', 'bill: a waiter takes it');
select pg_temp.act_service();
select is((select r.payment || '/' || r.separate from public.guest_request_create('gr-a', pg_temp.tok('gr-a', 'T2'), 'bill', null, 'card', false) r), 'cash/true', 'bill: once taken, the payment choice stays');
-- a flag the waiter had set already: the request did not set it
insert into made select 'bill3', r.request_id, r.secret from public.guest_request_create('gr-a', pg_temp.tok('gr-a', 'T3'), 'bill', null, 'card', false) r;
select pg_temp.act_pg();
select is((select r.set_bill_flag from public.guest_requests r where r.id = pg_temp.mid('bill3')), false, 'bill: set_bill_flag is false when the order already showed Bill');
select is((select o.version from public.orders o where o.id = pg_temp.g('o3')::uuid)::text, pg_temp.g('o3_v'), 'bill: and the version is the one the waiter''s change left');

-- ================================================================== 7. cancel (AC 11)
select pg_temp.act_service();
insert into made select 'call6', r.request_id, r.secret from public.guest_request_create('gr-a', pg_temp.tok('gr-a', 'T6'), 'call') r;
select is(pg_temp.err(format($$select * from public.guest_request_cancel('gr-a', %L, %L, %L)$$, pg_temp.tok('gr-a', 'T6'), pg_temp.mid('call6'), repeat('0', 64))), 'GR005|not_cancellable|', 'cancel: a wrong secret is GR005');
select is(pg_temp.st(format($$select * from public.guest_request_cancel('gr-a', %L, gen_random_uuid(), %L)$$, pg_temp.tok('gr-a', 'T6'), pg_temp.msecret('call6'))), 'GR005', 'cancel: an unknown request is GR005 too');
select is(pg_temp.st(format($$select * from public.guest_request_cancel('gr-a', %L, %L, %L)$$, pg_temp.tok('gr-a', 'T5'), pg_temp.mid('call6'), pg_temp.msecret('call6'))), 'GR005', 'cancel: the right secret with the code of another table is GR005');
select is(pg_temp.st(format($$select * from public.guest_request_cancel('gr-b', %L, %L, %L)$$, pg_temp.tok('gr-b', 'T1'), pg_temp.mid('call6'), pg_temp.msecret('call6'))), 'GR005', 'cancel: another restaurant''s code cannot cancel it');
select is(pg_temp.st(format($$select * from public.guest_request_cancel('gr-a', %L, %L, %L)$$, 'AAAAAAAAAAAAAAAAAAAAAA', pg_temp.mid('call6'), pg_temp.msecret('call6'))), 'GR001', 'cancel: an unknown token is GR001');
select is((select c.status from public.guest_request_cancel('gr-a', pg_temp.tok('gr-a', 'T6'), pg_temp.mid('call6'), pg_temp.msecret('call6')) c), 'cancelled', 'cancel: the right secret cancels it');
select pg_temp.act_pg();
select is((select status || '/' || (resolved_at is not null) || '/' || (secret_hash is null) || '/' || (resolved_by is null) from public.guest_requests where id = pg_temp.mid('call6')), 'cancelled/true/true/true', 'cancel: resolved now, secret cleared, by nobody');
select pg_temp.act_service();
select is(pg_temp.st(format($$select * from public.guest_request_cancel('gr-a', %L, %L, %L)$$, pg_temp.tok('gr-a', 'T6'), pg_temp.mid('call6'), pg_temp.msecret('call6'))), 'GR005', 'cancel: a second cancel is GR005');
-- after a take
insert into made select 'call7', r.request_id, r.secret from public.guest_request_create('gr-a', pg_temp.tok('gr-a', 'T7'), 'call') r;
select pg_temp.act_auth('wa');
select is((select t.status from public.requests_take(pg_temp.tn('A'), pg_temp.mid('call7')) t), 'taken', 'cancel: a waiter takes the call');
select pg_temp.act_service();
select is(pg_temp.err(format($$select * from public.guest_request_cancel('gr-a', %L, %L, %L)$$, pg_temp.tok('gr-a', 'T7'), pg_temp.mid('call7'), pg_temp.msecret('call7'))), 'GR005|not_cancellable|', 'cancel: after the take it is GR005');
-- a cancelled bill request clears the flag only if it set it
select pg_temp.act_auth('wa');
select set_config('t.o8', (public.pos_open_order(pg_temp.tn('A'), pg_temp.tb('A', 8), 2)).id::text, false);
select pg_temp.act_service();
insert into made select 'bill8', r.request_id, r.secret from public.guest_request_create('gr-a', pg_temp.tok('gr-a', 'T8'), 'bill', null, 'cash', false) r;
select pg_temp.act_pg();
select is((select (bill_requested_at is not null)::text || '/' || version from public.orders where id = pg_temp.g('o8')::uuid), 'true/1', 'cancel bill: the guest set the flag');
select pg_temp.act_service();
select is((select c.status from public.guest_request_cancel('gr-a', pg_temp.tok('gr-a', 'T8'), pg_temp.mid('bill8'), pg_temp.msecret('bill8')) c), 'cancelled', 'cancel bill: cancelled');
select pg_temp.act_pg();
select is((select (bill_requested_at is null)::text || '/' || version from public.orders where id = pg_temp.g('o8')::uuid), 'true/1', 'cancel bill: the flag it set is cleared, the version unchanged');
select pg_temp.act_service();
select is((select c.status from public.guest_request_cancel('gr-a', pg_temp.tok('gr-a', 'T3'), pg_temp.mid('bill3'), pg_temp.msecret('bill3')) c), 'cancelled', 'cancel bill: the request on the waiter-flagged order cancels');
select pg_temp.act_pg();
select is((select (bill_requested_at is not null)::text || '/' || version::text from public.orders where id = pg_temp.g('o3')::uuid), 'true/' || pg_temp.g('o3_v'), 'cancel bill: the flag the waiter had set stays, and so does the version');
delete from public.guest_requests where tenant_id = pg_temp.tn('A');

-- ================================================================== 8. the tenant cap and the hours (AC 9, 14)
insert into public.guest_requests (tenant_id, table_id, kind, status, resolved_at, created_at)
select pg_temp.tn('K'), pg_temp.tb('K', 1), 'call', 'cancelled', now(), now() - make_interval(secs => g) from generate_series(1, 300) g;
select pg_temp.act_service();
select is(pg_temp.err(format($$select * from public.guest_request_create('gr-k', %L, 'call')$$, pg_temp.tok('gr-k', 'T1'))), 'GR006|limit_reached|tenant', 'cap: 300 new requests in an hour, the next is GR006');
select pg_temp.act_pg();
update public.guest_requests set created_at = now() - interval '2 hours', resolved_at = now() - interval '2 hours' + interval '1 minute' where tenant_id = pg_temp.tn('K');
select pg_temp.act_service();
select is(pg_temp.st(format($$select * from public.guest_request_create('gr-k', %L, 'call')$$, pg_temp.tok('gr-k', 'T1'))), 'ok', 'cap: older requests do not count');
-- hours
select is(pg_temp.err(format($$select * from public.guest_request_create('gr-h', %L, 'call')$$, pg_temp.tok('gr-h', 'T1'))), 'GR002|closed|', 'hours: closed now with no open order is GR002');
select pg_temp.act_pg();
select pg_temp.act_auth('wh');
select set_config('t.oh2', (public.pos_open_order(pg_temp.tn('H'), pg_temp.tb('H', 2), 2)).id::text, false);
select pg_temp.act_service();
select is(pg_temp.st(format($$select * from public.guest_request_create('gr-h', %L, 'call')$$, pg_temp.tok('gr-h', 'T2'))), 'ok', 'hours: closed now but the table has an open order: accepted');
select is(pg_temp.st(format($$select * from public.guest_request_create('gr-d', %L, 'call')$$, pg_temp.tok('gr-d', 'T1'))), 'ok', 'hours: the demo is accepted outside its hours');
select is(pg_temp.st(format($$select * from public.guest_request_create('gr-a', %L, 'call')$$, pg_temp.tok('gr-a', 'T9'))), 'ok', 'hours: a restaurant with no hours rows is accepted');

-- ================================================================== 9. guest_request_status (AC 9, 10, 15)
select pg_temp.act_pg();
delete from public.guest_requests where tenant_id = pg_temp.tn('A');
select pg_temp.mk('T1', 'call', 'taken', interval '10 minutes', interval '5 minutes');
select pg_temp.mk('T1', 'extras', 'open', interval '3 minutes', null, array['water', 'napkins']);
select pg_temp.mk('T2', 'call', 'open', interval '3 minutes');
-- an open request that is 31 minutes old (expired), a taken one 65 minutes after taking (done 5 minutes ago), one 90 (done long ago)
select pg_temp.mk('T4', 'call', 'open', interval '31 minutes');
select pg_temp.mk('T5', 'call', 'taken', interval '3 hours', interval '65 minutes');
select pg_temp.mk('T6', 'call', 'taken', interval '3 hours', interval '90 minutes');
select pg_temp.act_anon();
select is((select s.table_label || '/' || s.restaurant_name || '/' || s.feature_enabled || '/' || s.accepting from public.guest_request_status('gr-a', pg_temp.tok('gr-a', 'T1')) s), 'T1/Guest A/true/true', 'status: the label, the restaurant, the feature and the hours');
select is((select jsonb_array_length(s.requests) from public.guest_request_status('gr-a', pg_temp.tok('gr-a', 'T1')) s), 2, 'status: the table''s two live requests');
select is((select (select array_agg(k order by k) from jsonb_object_keys(s.requests -> 0) k)::text from public.guest_request_status('gr-a', pg_temp.tok('gr-a', 'T1')) s), '{created_at,done_at,extras,id,kind,payment,separate,status}', 'status: no staff name, no user id, no secret: the eight fields only');
select is((select string_agg(x ->> 'kind' || ':' || (x ->> 'status'), ',' order by x ->> 'kind') from public.guest_request_status('gr-a', pg_temp.tok('gr-a', 'T1')) s, jsonb_array_elements(s.requests) x), 'call:taken,extras:open', 'status: the effective state of each');
select is((select (s.requests::text ~ pg_temp.u('wa')::text)::text from public.guest_request_status('gr-a', pg_temp.tok('gr-a', 'T1')) s), 'false', 'status: the taker''s id is not in the answer');
select is((select jsonb_array_length(s.requests) from public.guest_request_status('gr-a', pg_temp.tok('gr-a', 'T2')) s), 1, 'status: another table sees only its own request');
select is((select jsonb_array_length(s.requests) from public.guest_request_status('gr-a', pg_temp.tok('gr-a', 'T3')) s), 0, 'status: a table with none sees none');
select is((select jsonb_array_length(s.requests) from public.guest_request_status('gr-a', pg_temp.tok('gr-a', 'T4')) s), 0, 'status: an open request past 30 minutes is not shown (computed expiry)');
select is((select (x ->> 'status') || '/' || (x ->> 'done_at' is not null) from public.guest_request_status('gr-a', pg_temp.tok('gr-a', 'T5')) s, jsonb_array_elements(s.requests) x), 'done/true', 'status: a taken request 65 minutes old is done, with its time, for 10 minutes');
select is((select jsonb_array_length(s.requests) from public.guest_request_status('gr-a', pg_temp.tok('gr-a', 'T6')) s), 0, 'status: and gone after those 10 minutes');
select pg_temp.act_pg();
select is((select status from public.guest_requests where table_id = pg_temp.tb('A', 4) and kind = 'call'), 'open', 'status: it wrote nothing (the expired row is still stored open)');
select pg_temp.act_anon();
select is((select (s.feature_enabled || '/' || s.accepting || '/' || s.requests::text) from public.guest_request_status('gr-c', pg_temp.tok('gr-c', 'T1')) s), 'false/false/[]', 'status: without guest_requests the page opens with the feature off');
select is((select s.accepting::text from public.guest_request_status('gr-h', pg_temp.tok('gr-h', 'T1')) s), 'false', 'status: closed now and no open order: not accepting');
select is((select s.accepting::text from public.guest_request_status('gr-h', pg_temp.tok('gr-h', 'T2')) s), 'true', 'status: closed but seated: accepting');
select is((select s.accepting::text from public.guest_request_status('gr-d', pg_temp.tok('gr-d', 'T1')) s), 'true', 'status: the demo is accepting');
select is(pg_temp.st(format($$select * from public.guest_request_status('gr-b', %L)$$, pg_temp.tok('gr-a', 'T1'))), 'GR001', 'status: another restaurant''s token is GR001');
select is(pg_temp.st($$select * from public.guest_request_status('gr-a', 'AAAAAAAAAAAAAAAAAAAAAA')$$), 'GR001', 'status: an unknown token is GR001');
select is((select count(*)::int from pg_proc where proname = 'guest_request_status' and prosecdef and provolatile = 's' and has_function_privilege('anon', oid, 'execute')), 1, 'status: stable, a definer, executable by anon');
select pg_temp.act_pg();
delete from public.guest_requests where tenant_id in (pg_temp.tn('A'), pg_temp.tn('H'), pg_temp.tn('D'), pg_temp.tn('K'));

-- ================================================================== 10. staff: RLS on guest_requests
select pg_temp.mk('T1', 'call', 'open', interval '2 minutes');
insert into public.guest_requests (tenant_id, table_id, kind) values (pg_temp.tn('B'), pg_temp.tb('B', 1), 'call');
select pg_temp.act_auth('wa');
select is((select count(*)::int from public.guest_requests), 1, 'requests RLS: a waiter of A reads A''s request only');
select is((select count(*)::int from public.guest_requests where tenant_id = pg_temp.tn('B')), 0, 'requests RLS: and none of B''s');
select is(pg_temp.st('select * from public.guest_requests'), '42501', 'requests RLS: select * is refused (secret_hash has no grant)');
select is(pg_temp.st('select secret_hash from public.guest_requests'), '42501', 'requests RLS: nobody reads the secret hash');
select pg_temp.act_auth('ma');
select is((select count(*)::int from public.guest_requests), 1, 'requests RLS: the manager reads them');
select pg_temp.act_auth('oa');
select is((select count(*)::int from public.guest_requests), 1, 'requests RLS: the owner too');
select pg_temp.act_auth('ha');
select is((select count(*)::int from public.guest_requests), 0, 'requests RLS: a host reads none');
select pg_temp.act_auth('ka');
select is((select count(*)::int from public.guest_requests), 0, 'requests RLS: kitchen reads none');
select pg_temp.act_auth('wb');
select is((select count(*)::int from public.guest_requests where tenant_id = pg_temp.tn('A')), 0, 'requests RLS: B''s waiter reads none of A''s');
select is((select count(*)::int from public.guest_requests), 1, 'requests RLS: only B''s own');
select pg_temp.act_auth('wc');
select is((select count(*)::int from public.guest_requests), 0, 'requests RLS: a Service-plan waiter reads none (no feature)');
select pg_temp.act_anon();
select is(pg_temp.st('select id from public.guest_requests'), '42501', 'requests RLS: anon is refused');
select pg_temp.act_auth('oa');
select is(pg_temp.st($$insert into public.guest_requests (tenant_id, table_id, kind) values (pg_temp.tn('A'), pg_temp.tb('A', 3), 'call')$$), '42501', 'requests write: the owner cannot insert');
select is(pg_temp.st($$update public.guest_requests set status = 'done'$$), '42501', 'requests write: the owner cannot update');
select is(pg_temp.st($$delete from public.guest_requests$$), '42501', 'requests write: the owner cannot delete');
select pg_temp.act_anon();
select is(pg_temp.st($$insert into public.guest_requests (tenant_id, table_id, kind) values (pg_temp.tn('A'), pg_temp.tb('A', 3), 'call')$$), '42501', 'requests write: anon cannot insert');
select pg_temp.act_service();
select is(pg_temp.st($$insert into public.guest_requests (tenant_id, table_id, kind) values (pg_temp.tn('A'), pg_temp.tb('A', 3), 'call')$$), '42501', 'requests write: the service role has no direct grant (only the functions)');
select is(pg_temp.st($$update public.guest_requests set status = 'done'$$), '42501', 'requests write: nor an update');
select pg_temp.act_pg();
delete from public.guest_requests where tenant_id in (pg_temp.tn('A'), pg_temp.tn('B'));

-- ================================================================== 11. staff: take, assign, done
select set_config('t.r1', pg_temp.mk('T1', 'call', 'open', interval '5 minutes')::text, false);
select set_config('t.r2', pg_temp.mk('T2', 'extras', 'open', interval '4 minutes', null, array['water'])::text, false);
select pg_temp.act_auth('ha');
select is(pg_temp.st(format($$select * from public.requests_take(pg_temp.tn('A'), %L)$$, pg_temp.g('r1'))), '42501', 'staff: a host cannot take');
select pg_temp.act_auth('ka');
select is(pg_temp.st(format($$select * from public.requests_take(pg_temp.tn('A'), %L)$$, pg_temp.g('r1'))), '42501', 'staff: kitchen cannot take');
select pg_temp.act_auth('wb');
select is(pg_temp.st(format($$select * from public.requests_take(pg_temp.tn('A'), %L)$$, pg_temp.g('r1'))), '42501', 'staff: B''s waiter cannot take A''s request');
select is(pg_temp.err(format($$select * from public.requests_take(pg_temp.tn('B'), %L)$$, pg_temp.g('r1'))), 'POS10|not_found|', 'staff: and with B''s own tenant id the request does not exist (not_found)');
select pg_temp.act_auth('wc');
select is(pg_temp.st(format($$select * from public.requests_take(pg_temp.tn('C'), %L)$$, pg_temp.g('r1'))), 'PL001', 'staff: a waiter of a plan without guest_requests gets feature_not_in_plan');
select pg_temp.act_anon();
select is(pg_temp.st(format($$select * from public.requests_take(pg_temp.tn('A'), %L)$$, pg_temp.g('r1'))), '42501', 'staff: anon cannot take');
select pg_temp.act_auth('wa');
select is(pg_temp.err(format($$select * from public.requests_take(pg_temp.tn('A'), gen_random_uuid())$$)), 'POS10|not_found|', 'take: an unknown request is not_found');
select is((select t.status || '/' || (t.taken_by = pg_temp.u('wa')) || '/' || t.version from public.requests_take(pg_temp.tn('A'), pg_temp.g('r1')::uuid) t), 'taken/true/2', 'take: claims it for the caller, version + 1');
select pg_temp.act_auth('wa2');
select is(pg_temp.err(format($$select * from public.requests_take(pg_temp.tn('A'), %L)$$, pg_temp.g('r1'))), 'GR004|already_taken|Wanda', 'take: the second waiter gets GR004 with the taker''s name');
select pg_temp.act_auth('oa');
select is(pg_temp.st(format($$select * from public.requests_take(pg_temp.tn('A'), %L)$$, pg_temp.g('r1'))), 'GR004', 'take: so does an owner');
-- assign
select pg_temp.act_auth('wa');
select is(pg_temp.st(format($$select * from public.requests_assign(pg_temp.tn('A'), %L, %L, 2)$$, pg_temp.g('r2'), pg_temp.u('wb'))), 'POS01', 'assign: the version is checked before the assignee');
select is(pg_temp.err(format($$select * from public.requests_assign(pg_temp.tn('A'), %L, %L, 1)$$, pg_temp.g('r2'), pg_temp.u('wb'))), 'GR007|invalid_assignee|', 'assign: a member of another tenant is GR007');
select is(pg_temp.st(format($$select * from public.requests_assign(pg_temp.tn('A'), %L, %L, 1)$$, pg_temp.g('r2'), pg_temp.u('wa3'))), 'GR007', 'assign: an inactive member is GR007');
select is(pg_temp.st(format($$select * from public.requests_assign(pg_temp.tn('A'), %L, %L, 1)$$, pg_temp.g('r2'), pg_temp.u('ha'))), 'GR007', 'assign: a host is GR007');
select is(pg_temp.st(format($$select * from public.requests_assign(pg_temp.tn('A'), %L, %L, 1)$$, pg_temp.g('r2'), pg_temp.u('ka'))), 'GR007', 'assign: kitchen is GR007');
select is(pg_temp.st(format($$select * from public.requests_assign(pg_temp.tn('A'), %L, gen_random_uuid(), 1)$$, pg_temp.g('r2'))), 'GR007', 'assign: a stranger is GR007');
select is(pg_temp.st(format($$select * from public.requests_assign(pg_temp.tn('A'), %L, null, 1)$$, pg_temp.g('r2'))), '22023', 'assign: no assignee is invalid_input');
select is(pg_temp.err(format($$select * from public.requests_assign(pg_temp.tn('A'), gen_random_uuid(), %L, 1)$$, pg_temp.u('wa2'))), 'POS10|not_found|', 'assign: an unknown request is not_found');
select is((select (a.status || '/' || (a.assigned_to = pg_temp.u('wa2')) || '/' || a.version) from public.requests_assign(pg_temp.tn('A'), pg_temp.g('r2')::uuid, pg_temp.u('wa2'), 1) a), 'open/true/2', 'assign: names the colleague, stays open, version + 1');
select set_config('t.r1_taken_at', (select taken_at::text from public.guest_requests where id = pg_temp.g('r1')::uuid), false);
select is((select (a.status || '/' || (a.taken_by = pg_temp.u('wa2')) || '/' || (a.assigned_to = pg_temp.u('wa2'))) from public.requests_assign(pg_temp.tn('A'), pg_temp.g('r1')::uuid, pg_temp.u('wa2'), 2) a), 'taken/true/true', 'assign: a taken request stays taken; the colleague is now the taker and the assignee');
select pg_temp.act_pg();
select is((select (taken_at::text = current_setting('t.r1_taken_at')) || '/' || (reopened_at is null) from public.guest_requests where id = pg_temp.g('r1')::uuid), 'true/true', 'assign: taken_at and reopened_at are unchanged, so the 60-minute clock is not restarted');
select is((select private.guest_request_state(status, coalesce(reopened_at, created_at), taken_at, taken_at + interval '59 minutes') || '/' || private.guest_request_state(status, coalesce(reopened_at, created_at), taken_at, taken_at + interval '61 minutes') from public.guest_requests where id = pg_temp.g('r1')::uuid), 'taken/done', 'assign: and it still ends at taken_at + 60 minutes');
select is((select s.requests -> 0 ->> 'status' from public.guest_request_status('gr-a', pg_temp.tok('gr-a', 'T1')) s where s.requests -> 0 ->> 'kind' = 'call'), 'taken', 'assign: the guest status still reads taken ("A waiter is coming")');
select pg_temp.act_auth('wa');
select is(pg_temp.st(format($$select * from public.requests_assign(pg_temp.tn('A'), %L, %L, 2)$$, pg_temp.g('r1'), pg_temp.u('wa2'))), 'POS01', 'assign: a second hand-off with the old version is stale_version');
select pg_temp.act_auth('wa2');
select is(pg_temp.st(format($$select * from public.requests_take(pg_temp.tn('A'), %L)$$, pg_temp.g('r1'))), 'GR004', 'take: a handed-off request is already taken (by the colleague)');
-- done
select is(pg_temp.st(format($$select * from public.requests_done(pg_temp.tn('A'), %L, 1)$$, pg_temp.g('r1'))), 'POS01', 'done: a stale version is POS01');
select pg_temp.act_auth('wa');
select is((select d.status || '/' || (d.resolved_by = pg_temp.u('wa')) || '/' || (d.resolved_at is not null) from public.requests_done(pg_temp.tn('A'), pg_temp.g('r1')::uuid, 3) d), 'done/true/true', 'done: any waiter finishes a request taken by someone else; the log records who');
select is((select d.status from public.requests_done(pg_temp.tn('A'), pg_temp.g('r1')::uuid, 1) d), 'done', 'done: done twice is the same answer');
select is(pg_temp.st(format($$select * from public.requests_take(pg_temp.tn('A'), %L)$$, pg_temp.g('r1'))), 'POS02', 'take: a done request is invalid_transition');
select pg_temp.act_pg();
select set_config('t.r3', pg_temp.mk('T3', 'call', 'cancelled', interval '3 minutes')::text, false);
select pg_temp.act_auth('wa');
select is(pg_temp.st(format($$select * from public.requests_done(pg_temp.tn('A'), %L, 1)$$, pg_temp.g('r3'))), 'POS02', 'done: a cancelled request is invalid_transition');
select is(pg_temp.st(format($$select * from public.requests_assign(pg_temp.tn('A'), %L, %L, 1)$$, pg_temp.g('r3'), pg_temp.u('wa2'))), 'POS02', 'assign: so is a cancelled one');
-- computed expiry (AC 20)
select pg_temp.act_pg();
select is((select count(*)::int from public.guest_requests where tenant_id = pg_temp.tn('A') and secret_hash is not null), 0, 'staff: no staff write leaves a secret hash behind');
select set_config('t.e1', pg_temp.mk('T4', 'call', 'open', interval '31 minutes')::text, false);
select set_config('t.e2', pg_temp.mk('T5', 'call', 'taken', interval '3 hours', interval '61 minutes')::text, false);
select set_config('t.e3', pg_temp.mk('T6', 'call', 'open', interval '29 minutes')::text, false);
select pg_temp.act_auth('wa');
select is(pg_temp.st(format($$select * from public.requests_take(pg_temp.tn('A'), %L)$$, pg_temp.g('e1'))), 'POS02', 'expiry: an open request past 30 minutes cannot be taken');
select is(pg_temp.st(format($$select * from public.requests_done(pg_temp.tn('A'), %L, 1)$$, pg_temp.g('e1'))), 'POS02', 'expiry: nor finished');
select is(pg_temp.st(format($$select * from public.requests_take(pg_temp.tn('A'), %L)$$, pg_temp.g('e3'))), 'ok', 'expiry: at 29 minutes it still can');
select is((select string_agg(x ->> 'table_label', ',' order by x ->> 'table_label') from jsonb_array_elements(public.requests_inbox(pg_temp.tn('A')) -> 'requests') x), 'T2,T6', 'expiry: the inbox leaves out the expired, and the taken one past 60 minutes');
select is((select (public.requests_inbox(pg_temp.tn('A')) -> 'resolved_today' ->> 'requests')::int), 2, 'expiry: resolved today: the one a waiter finished and the taken one the clock closed at 60 minutes');
select is((select x ->> 'resolved_by_name' is null from jsonb_array_elements(public.requests_inbox(pg_temp.tn('A')) -> 'recent') x where x ->> 'table_label' = 'T5'), true, 'expiry: a request the system closed has no name (Closed automatically)');
select pg_temp.act_pg();
delete from public.guest_requests where tenant_id = pg_temp.tn('A');

-- ================================================================== 12. the inbox (AC 18, 22, 23, 27)
select pg_temp.act_auth('wa');
select set_config('t.o4', (public.pos_open_order(pg_temp.tn('A'), pg_temp.tb('A', 4), 3)).id::text, false);
select set_config('t.o5', (public.pos_open_order(pg_temp.tn('A'), pg_temp.tb('A', 5), 3)).id::text, false);
select pg_temp.act_auth('wa2');
select set_config('t.o6', (public.pos_open_order(pg_temp.tn('A'), pg_temp.tb('A', 6), 3)).id::text, false);
select pg_temp.act_pg();
-- T4: two ready lines and a voided one; T5: a served line today; T6: a draft only
insert into public.order_lines (tenant_id, order_id, name, unit_price_minor, currency, station, quantity, status, send_batch, client_key, sent_at, ready_at, served_at, created_at)
values
  (pg_temp.tn('A'), pg_temp.g('o4')::uuid, 'Soup', 1500, 'RON', 'kitchen', 2, 'ready', 1, gen_random_uuid(), now() - interval '20 minutes', now() - interval '9 minutes', null, now() - interval '25 minutes'),
  (pg_temp.tn('A'), pg_temp.g('o4')::uuid, 'Steak', 4500, 'RON', 'kitchen', 1, 'ready', 1, gen_random_uuid(), now() - interval '20 minutes', now() - interval '6 minutes', null, now() - interval '24 minutes'),
  (pg_temp.tn('A'), pg_temp.g('o4')::uuid, 'Cola', 900, 'RON', 'bar', 1, 'served', 1, gen_random_uuid(), now() - interval '20 minutes', now() - interval '18 minutes', now() - interval '3 minutes', now() - interval '23 minutes'),
  (pg_temp.tn('A'), pg_temp.g('o5')::uuid, 'Tea', 700, 'RON', 'bar', 1, 'served', 1, gen_random_uuid(), now() - interval '30 minutes', now() - interval '28 minutes', now() - interval '2 minutes', now() - interval '31 minutes');
insert into public.order_lines (tenant_id, order_id, name, unit_price_minor, currency, station, quantity, status, send_batch, client_key, sent_at, voided_at, voided_by, void_reason, created_at)
values (pg_temp.tn('A'), pg_temp.g('o4')::uuid, 'Mistake', 900, 'RON', 'bar', 1, 'voided', 1, gen_random_uuid(), now() - interval '20 minutes', now() - interval '19 minutes', pg_temp.u('ma'), 'Wrong item', now() - interval '22 minutes');
select set_config('t.i1', pg_temp.mk('T6', 'call', 'open', interval '12 minutes')::text, false);
insert into public.guest_requests (id, tenant_id, table_id, order_id, kind, payment, separate, set_bill_flag, created_at)
values ('32e00000-0000-0000-0000-000000000001', pg_temp.tn('A'), pg_temp.tb('A', 4), pg_temp.g('o4')::uuid, 'bill', 'cash', true, false, now() - interval '8 minutes');
select pg_temp.mk('T1', 'extras', 'open', interval '2 minutes', null, array['water', 'cutlery']);
select pg_temp.mk('T2', 'call', 'done', interval '5 minutes', interval '1 minute');
select pg_temp.act_auth('wa2');
select is((select jsonb_array_length(public.requests_inbox(pg_temp.tn('A')) -> 'requests')), 3, 'inbox: three open requests');
select is((select string_agg(x ->> 'table_label', ',' order by ordinality) from jsonb_array_elements(public.requests_inbox(pg_temp.tn('A')) -> 'requests') with ordinality x(x, ordinality)), 'T6,T4,T1', 'inbox: oldest first');
select is((select x ->> 'order_total_minor' from jsonb_array_elements(public.requests_inbox(pg_temp.tn('A')) -> 'requests') x where x ->> 'kind' = 'bill'), '8400', 'inbox: a bill request carries the order total (sent lines that are not voided)');
select is((select (x ->> 'payment') || '/' || (x ->> 'separate') || '/' || (x ->> 'currency') from jsonb_array_elements(public.requests_inbox(pg_temp.tn('A')) -> 'requests') x where x ->> 'kind' = 'bill'), 'cash/true/RON', 'inbox: its payment, separate flag and currency');
select is((select x ->> 'opened_by' from jsonb_array_elements(public.requests_inbox(pg_temp.tn('A')) -> 'requests') x where x ->> 'table_label' = 'T6'), pg_temp.u('wa2')::text, 'inbox: the opener of the table''s open order, for Only my tables');
select is((select x ->> 'order_number' is not null from jsonb_array_elements(public.requests_inbox(pg_temp.tn('A')) -> 'requests') x where x ->> 'kind' = 'bill'), true, 'inbox: the order number of a bill request');
select is((select jsonb_array_length(public.requests_inbox(pg_temp.tn('A')) -> 'ready_orders')), 1, 'inbox: one order is ready at the pass');
select is((select (x ->> 'table_label') || '/' || (x -> 'summary' -> 'lines' -> 0 ->> 'name') || '/' || (x -> 'summary' -> 'lines' -> 1 ->> 'name') || '/' || (x -> 'summary' ->> 'more') from jsonb_array_elements(public.requests_inbox(pg_temp.tn('A')) -> 'ready_orders') x), 'T4/Soup/Steak/1', 'inbox: the first two lines that are not voided, then "and N more"');
select is((select ((x ->> 'ready_since')::timestamptz) from jsonb_array_elements(public.requests_inbox(pg_temp.tn('A')) -> 'ready_orders') x), now() - interval '9 minutes', 'inbox: ready since the oldest ready line');
select is((select (public.requests_inbox(pg_temp.tn('A')) -> 'resolved_today' ->> 'requests') || '/' || (public.requests_inbox(pg_temp.tn('A')) -> 'resolved_today' ->> 'orders')), '1/2', 'inbox: resolved today: one request, and two orders with a served line');
select is((select string_agg(x ->> 'kind', ',' order by x ->> 'at' desc) from jsonb_array_elements(public.requests_inbox(pg_temp.tn('A')) -> 'recent') x), 'request,order,order', 'inbox: recently resolved, newest first');
select is((select string_agg(c ->> 'display_name', ',' order by c ->> 'display_name') from jsonb_array_elements(public.requests_inbox(pg_temp.tn('A')) -> 'colleagues') c), 'Mara,Olga,Walt,Wanda', 'inbox: the hand-off list is the active owner, manager and waiters');
select is((select public.requests_inbox(pg_temp.tn('A')) ->> 'now' is not null), true, 'inbox: carries the database clock');
select is((public.requests_inbox(pg_temp.tn('A'))::text ~ 'secret'), false, 'inbox: no secret in it');
select pg_temp.act_auth('ma');
select is((select jsonb_array_length(public.requests_inbox(pg_temp.tn('A')) -> 'requests')), 3, 'inbox: the manager sees it');
select pg_temp.act_auth('oa');
select is((select jsonb_array_length(public.requests_inbox(pg_temp.tn('A')) -> 'requests')), 3, 'inbox: the owner too');
select pg_temp.act_auth('ha');
select is(pg_temp.st($$select public.requests_inbox(pg_temp.tn('A'))$$), '42501', 'inbox: a host is refused');
select pg_temp.act_auth('ka');
select is(pg_temp.st($$select public.requests_inbox(pg_temp.tn('A'))$$), '42501', 'inbox: kitchen is refused');
select pg_temp.act_auth('wb');
select is(pg_temp.st($$select public.requests_inbox(pg_temp.tn('A'))$$), '42501', 'inbox: another restaurant''s waiter is refused');
select is((select jsonb_array_length(public.requests_inbox(pg_temp.tn('B')) -> 'requests')), 0, 'inbox: B''s own inbox has none of A''s');
select pg_temp.act_auth('wc');
select is(pg_temp.st($$select public.requests_inbox(pg_temp.tn('C'))$$), 'PL001', 'inbox: a Service-plan restaurant is PL001');
select pg_temp.act_anon();
select is(pg_temp.st($$select public.requests_inbox(pg_temp.tn('A'))$$), '42501', 'inbox: anon is refused');
select is((select count(*)::int from pg_proc where proname = 'requests_inbox' and provolatile = 's'), 1, 'inbox: stable');

-- ================================================================== 13. requests_serve_ready
select pg_temp.act_auth('ha');
select is(pg_temp.st(format($$select public.requests_serve_ready(pg_temp.tn('A'), %L)$$, pg_temp.g('o4'))), '42501', 'serve: a host cannot');
select pg_temp.act_auth('wb');
select is(pg_temp.st(format($$select public.requests_serve_ready(pg_temp.tn('A'), %L)$$, pg_temp.g('o4'))), '42501', 'serve: another restaurant''s waiter cannot');
select is(pg_temp.st(format($$select public.requests_serve_ready(pg_temp.tn('B'), %L)$$, pg_temp.g('o4'))), 'POS10', 'serve: with their own tenant id the order is not found');
select pg_temp.act_auth('wa');
select is(public.requests_serve_ready(pg_temp.tn('A'), pg_temp.g('o4')::uuid), 2, 'serve: both ready lines are served in one statement');
select pg_temp.act_pg();
select is((select count(*)::int from public.order_lines where order_id = pg_temp.g('o4')::uuid and status = 'served' and served_at is not null), 3, 'serve: now three served lines (the cola was already)');
select is((select count(*)::int from public.order_lines where order_id = pg_temp.g('o4')::uuid and status = 'voided'), 1, 'serve: the voided line is untouched');
select is((select version from public.orders where id = pg_temp.g('o4')::uuid), 1, 'serve: no order version bump (like pos_set_line_status)');
select pg_temp.act_auth('wa2');
select is(public.requests_serve_ready(pg_temp.tn('A'), pg_temp.g('o4')::uuid), 0, 'serve: a second call serves nothing');
select is((select jsonb_array_length(public.requests_inbox(pg_temp.tn('A')) -> 'ready_orders')), 0, 'serve: the order left the inbox');

-- ================================================================== 14. the order ends (AC 13a) and Bill cleared
select pg_temp.act_pg();
delete from public.guest_requests where tenant_id = pg_temp.tn('A');
delete from public.order_lines where order_id in (pg_temp.g('o4')::uuid, pg_temp.g('o5')::uuid);
select set_config('t.x1', pg_temp.mk('T4', 'call', 'open', interval '5 minutes')::text, false);
select set_config('t.x2', pg_temp.mk('T4', 'extras', 'taken', interval '6 minutes', interval '4 minutes', array['water'])::text, false);
insert into public.guest_requests (id, tenant_id, table_id, order_id, kind, payment, separate, set_bill_flag, created_at)
values ('32e00000-0000-0000-0000-000000000002', pg_temp.tn('A'), pg_temp.tb('A', 4), pg_temp.g('o4')::uuid, 'bill', 'card', false, false, now() - interval '3 minutes');
select set_config('t.x3', pg_temp.mk('T5', 'call', 'open', interval '5 minutes')::text, false);
select set_config('t.x4', pg_temp.mk('T5', 'extras', 'open', interval '35 minutes', null, array['napkins'])::text, false);   -- already stale
select set_config('t.x5', pg_temp.mk('T6', 'call', 'open', interval '5 minutes')::text, false);
insert into public.guest_requests (id, tenant_id, table_id, order_id, kind, payment, separate, set_bill_flag, created_at)
values ('32e00000-0000-0000-0000-000000000003', pg_temp.tn('A'), pg_temp.tb('A', 6), pg_temp.g('o6')::uuid, 'bill', 'card', false, true, now() - interval '3 minutes');
select pg_temp.act_auth('wa');
select set_config('t.o4_v', (select version::text from public.orders where id = pg_temp.g('o4')::uuid), false);
select is((public.pos_close_order(pg_temp.tn('A'), pg_temp.g('o4')::uuid, pg_temp.g('o4_v')::int)).status, 'closed', 'order end: the order closes');
select pg_temp.act_pg();
select is((select string_agg(kind || ':' || status, ',' order by kind) from public.guest_requests where table_id = pg_temp.tb('A', 4)), 'bill:done,call:done,extras:done', 'order end: closing it ends the call, the bill and the extras request as done');
select is((select count(*)::int from public.guest_requests where table_id = pg_temp.tb('A', 4) and resolved_by is null and resolved_at is not null and secret_hash is null), 3, 'order end: closed by the system (resolved_by null)');
select pg_temp.act_auth('wa');
select set_config('t.o5_v', (select version::text from public.orders where id = pg_temp.g('o5')::uuid), false);
select is((public.pos_cancel_order(pg_temp.tn('A'), pg_temp.g('o5')::uuid, pg_temp.g('o5_v')::int)).status, 'cancelled', 'order end: the order of T5 is cancelled');
select pg_temp.act_pg();
select is((select status from public.guest_requests where id = pg_temp.g('x3')::uuid), 'done', 'order end: cancelling it ends the open call');
select is((select status from public.guest_requests where id = pg_temp.g('x4')::uuid), 'expired', 'order end: a request that was already past 30 minutes stays expired, not done');
select is((select status from public.guest_requests where id = pg_temp.g('x5')::uuid), 'open', 'order end: another table''s request is untouched');
-- Bill cleared by a waiter ends the bill request only
select pg_temp.act_auth('wa2');
select set_config('t.o6_v', (select version::text from public.orders where id = pg_temp.g('o6')::uuid), false);
select is((public.pos_set_bill_requested(pg_temp.tn('A'), pg_temp.g('o6')::uuid, true, pg_temp.g('o6_v')::int)).version::text, (pg_temp.g('o6_v')::int + 1)::text, 'bill cleared: (setting Bill first)');
select is((select status from public.guest_requests where id = '32e00000-0000-0000-0000-000000000003'), 'open', 'bill cleared: setting Bill leaves the bill request open');
select is((public.pos_set_bill_requested(pg_temp.tn('A'), pg_temp.g('o6')::uuid, false, pg_temp.g('o6_v')::int + 1)).bill_requested_at is null, true, 'bill cleared: a waiter clears Bill');
select pg_temp.act_pg();
select is((select status || '/' || (resolved_by = pg_temp.u('wa2')) from public.guest_requests where id = '32e00000-0000-0000-0000-000000000003'), 'done/true', 'bill cleared: the bill request is done, by that waiter');
select is((select status from public.guest_requests where id = pg_temp.g('x5')::uuid), 'open', 'bill cleared: the call at the table stays open');

-- ================================================================== 15. a member leaves the floor (AC 19)
delete from public.guest_requests where tenant_id = pg_temp.tn('A');
select set_config('t.m1', pg_temp.mk('T1', 'call', 'taken', interval '5 minutes', interval '4 minutes')::text, false);   -- taken by Wanda
select set_config('t.m2', pg_temp.mk('T2', 'call', 'open', interval '5 minutes')::text, false);
update public.guest_requests set assigned_to = pg_temp.u('wa') where id = pg_temp.g('m2')::uuid;
select set_config('t.m3', pg_temp.mk('T3', 'call', 'open', interval '5 minutes')::text, false);
update public.guest_requests set assigned_to = pg_temp.u('wa2') where id = pg_temp.g('m3')::uuid;
update public.tenant_members set active = false where user_id = pg_temp.u('wa');
select is((select status || '/' || coalesce(taken_by::text, '-') || '/' || coalesce(assigned_to::text, '-') || '/' || version from public.guest_requests where id = pg_temp.g('m1')::uuid), 'open/-/-/2', 'deactivate: a request the member took goes back to open');
select is((select status || '/' || coalesce(assigned_to::text, '-') from public.guest_requests where id = pg_temp.g('m2')::uuid), 'open/-', 'deactivate: and one handed to them is no longer assigned');
select is((select assigned_to from public.guest_requests where id = pg_temp.g('m3')::uuid), pg_temp.u('wa2'), 'deactivate: a colleague''s assignment is untouched');
update public.tenant_members set active = true where user_id = pg_temp.u('wa');
update public.guest_requests set status = 'taken', taken_by = pg_temp.u('wa2'), taken_at = now() where id = pg_temp.g('m3')::uuid;
update public.tenant_members set role = 'host' where user_id = pg_temp.u('wa2');
select is((select status || '/' || coalesce(taken_by::text, '-') from public.guest_requests where id = pg_temp.g('m3')::uuid), 'open/-', 'role change: a waiter made a host gives their requests back');
update public.tenant_members set role = 'waiter' where user_id = pg_temp.u('wa2');
update public.guest_requests set status = 'taken', taken_by = pg_temp.u('wa2'), taken_at = now() where id = pg_temp.g('m3')::uuid;
delete from public.tenant_members where user_id = pg_temp.u('wa2');
select is((select status from public.guest_requests where id = pg_temp.g('m3')::uuid), 'open', 'remove: a removed member''s request goes back to open');
insert into public.tenant_members (tenant_id, user_id, role, display_name) values (pg_temp.tn('A'), pg_temp.u('wa2'), 'waiter', 'Walt');
delete from public.guest_requests where tenant_id = pg_temp.tn('A');
-- a request that is older than 30 minutes but was taken a few minutes ago does not expire when it goes back to open:
-- the open clock restarts (reopened_at)
select set_config('t.age1', pg_temp.mk('T4', 'call', 'taken', interval '50 minutes', interval '4 minutes')::text, false);   -- taken by Wanda
update public.tenant_members set active = false where user_id = pg_temp.u('wa');
select is((select status || '/' || (reopened_at is not null) || '/' || private.guest_request_state(status, coalesce(reopened_at, created_at), taken_at, now()) from public.guest_requests where id = pg_temp.g('age1')::uuid),
  'open/true/open', 'reopen: a deactivated member''s aged request is open again and not expired');
update public.tenant_members set active = true where user_id = pg_temp.u('wa');
select set_config('t.age2', pg_temp.mk('T5', 'call', 'taken', interval '50 minutes', interval '4 minutes')::text, false);
select pg_temp.act_auth('wa2');
select is((select t.status from public.requests_take(pg_temp.tn('A'), pg_temp.g('age1')::uuid) t), 'taken', 'reopen: a colleague can still take it');
select is((select (a.status || '/' || (a.assigned_to = pg_temp.u('wa2'))) from public.requests_assign(pg_temp.tn('A'), pg_temp.g('age2')::uuid, pg_temp.u('wa2'), 1) a),
  'taken/true', 'reopen: handing an aged taken request to a colleague keeps it taken, assigned');
select is((select count(*)::int from jsonb_array_elements(public.requests_inbox(pg_temp.tn('A'))->'requests') e where e->>'id' = pg_temp.g('age2')), 1, 'reopen: and it is still in the inbox');
select is(pg_temp.st(format($$select * from public.requests_take(pg_temp.tn('A'), %L)$$, pg_temp.g('age2'))), 'GR004', 'reopen: and it is not takeable again (already taken)');
select pg_temp.act_pg();
delete from public.guest_requests where tenant_id = pg_temp.tn('A');

-- ---- the reopened clock in detail: expiry from reopened_at (31 min ago: expired; 5 min ago with created_at 50 min ago: open)
select set_config('t.ro1', pg_temp.mk('T6', 'call', 'open', interval '50 minutes')::text, false);
select set_config('t.ro2', pg_temp.mk('T7', 'call', 'open', interval '50 minutes')::text, false);
update public.guest_requests set reopened_at = now() - interval '31 minutes' where id = pg_temp.g('ro1')::uuid;
update public.guest_requests set reopened_at = now() - interval '5 minutes' where id = pg_temp.g('ro2')::uuid;
select is((select count(*)::int from jsonb_array_elements((select requests from public.guest_request_status('gr-a', pg_temp.tok('gr-a', 'T6')))) e where e->>'id' = pg_temp.g('ro1')), 0, 'reopen clock: status does not show a request reopened 31 minutes ago (expired)');
select is((select e->>'status' from jsonb_array_elements((select requests from public.guest_request_status('gr-a', pg_temp.tok('gr-a', 'T7')))) e where e->>'id' = pg_temp.g('ro2')), 'open', 'reopen clock: status shows one reopened 5 minutes ago (created 50) as open');
select set_config('t.ro2_exp', (select (reopened_at + interval '30 minutes')::text from public.guest_requests where id = pg_temp.g('ro2')::uuid), false);
select pg_temp.act_auth('wa2');
select is((select count(*)::int from jsonb_array_elements(public.requests_inbox(pg_temp.tn('A'))->'requests') e where e->>'id' = pg_temp.g('ro1')), 0, 'reopen clock: the inbox hides the 31-minute one');
select is((select (e->>'expires_at')::timestamptz = pg_temp.g('ro2_exp')::timestamptz
           from jsonb_array_elements(public.requests_inbox(pg_temp.tn('A'))->'requests') e where e->>'id' = pg_temp.g('ro2')), true, 'reopen clock: the inbox expires_at of the 5-minute one is reopened_at + 30 minutes');
select is(pg_temp.st(format($$select * from public.requests_take(pg_temp.tn('A'), %L)$$, pg_temp.g('ro1'))), 'POS02', 'reopen clock: the 31-minute one cannot be taken (expired)');
select pg_temp.act_pg();
select private.gr_persist_stale(pg_temp.tn('A'), null);
select is((select status || '/' || (resolved_at = reopened_at + interval '30 minutes') from public.guest_requests where id = pg_temp.g('ro1')::uuid), 'expired/true', 'reopen clock: persisting stale rows expires it at reopened_at + 30 minutes');
select is((select status from public.guest_requests where id = pg_temp.g('ro2')::uuid), 'open', 'reopen clock: and leaves the 5-minute one open');
select pg_temp.act_service();
select is((select r.request_id::text from public.guest_request_create('gr-a', pg_temp.tok('gr-a', 'T7'), 'call') r), pg_temp.g('ro2'), 'reopen clock: a guest write returns the 5-minute request, not a new one');
select pg_temp.act_pg();
select is((select status from public.guest_requests where id = pg_temp.g('ro2')::uuid), 'open', 'reopen clock: and it stays open after the guest write');
delete from public.guest_requests where tenant_id = pg_temp.tn('A');

-- ---- triggers on aged requests: role change and delete reopen with a fresh clock; a stale row is not revived
select set_config('t.tr1', pg_temp.mk('T1', 'call', 'taken', interval '50 minutes', interval '4 minutes')::text, false);
select set_config('t.tr2', pg_temp.mk('T2', 'call', 'taken', interval '50 minutes', interval '4 minutes')::text, false);
update public.guest_requests set taken_by = pg_temp.u('wa2') where id in (pg_temp.g('tr1')::uuid, pg_temp.g('tr2')::uuid);
update public.tenant_members set role = 'host' where user_id = pg_temp.u('wa2');
select is((select status || '/' || (reopened_at is not null) || '/' || private.guest_request_state(status, coalesce(reopened_at, created_at), taken_at, now()) from public.guest_requests where id = pg_temp.g('tr1')::uuid), 'open/true/open', 'role change: an aged taken request is open again with a fresh clock');
update public.tenant_members set role = 'waiter' where user_id = pg_temp.u('wa2');
update public.guest_requests set status = 'taken', taken_by = pg_temp.u('wa2'), taken_at = now() - interval '4 minutes' where id = pg_temp.g('tr1')::uuid;
delete from public.tenant_members where user_id = pg_temp.u('wa2');
select is((select status || '/' || private.guest_request_state(status, coalesce(reopened_at, created_at), taken_at, now()) from public.guest_requests where id = pg_temp.g('tr1')::uuid), 'open/open', 'delete: an aged taken request of a removed member is open, not expired');
insert into public.tenant_members (tenant_id, user_id, role, display_name) values (pg_temp.tn('A'), pg_temp.u('wa2'), 'waiter', 'Walt');
delete from public.guest_requests where tenant_id = pg_temp.tn('A');

-- negative cases. (1) already stale, not yet persisted: switching the member off does not revive it
select set_config('t.st1', pg_temp.mk('T3', 'call', 'open', interval '40 minutes')::text, false);
update public.guest_requests set assigned_to = pg_temp.u('wa2') where id = pg_temp.g('st1')::uuid;
select set_config('t.st2', pg_temp.mk('T4', 'call', 'taken', interval '90 minutes', interval '70 minutes')::text, false);
update public.guest_requests set taken_by = pg_temp.u('wa2') where id = pg_temp.g('st2')::uuid;
update public.tenant_members set active = false where user_id = pg_temp.u('wa2');
select is((select status || '/' || coalesce(assigned_to::text, '-') || '/' || (reopened_at is null) from public.guest_requests where id = pg_temp.g('st1')::uuid), 'open/' || pg_temp.u('wa2') || '/true', 'stale: an expired open request is not revived by the member leaving (untouched)');
select is((select status || '/' || (reopened_at is null) from public.guest_requests where id = pg_temp.g('st2')::uuid), 'taken/true', 'stale: nor a taken one past 60 minutes');
update public.tenant_members set active = true where user_id = pg_temp.u('wa2');
select is((select private.guest_request_state(status, coalesce(reopened_at, created_at), taken_at, now()) from public.guest_requests where id = pg_temp.g('st1')::uuid), 'expired', 'stale: and it is still expired');
delete from public.guest_requests where tenant_id = pg_temp.tn('A');

-- (2) re-assigning an open request keeps its clock; so does handing a taken one off
select set_config('t.cl1', pg_temp.mk('T5', 'call', 'open', interval '20 minutes')::text, false);
update public.guest_requests set reopened_at = now() - interval '10 minutes' where id = pg_temp.g('cl1')::uuid;
select set_config('t.cl2', pg_temp.mk('T6', 'call', 'taken', interval '50 minutes', interval '4 minutes')::text, false);
select pg_temp.act_auth('wa');
select is((select a.assigned_to from public.requests_assign(pg_temp.tn('A'), pg_temp.g('cl1')::uuid, pg_temp.u('wa2'), 1) a), pg_temp.u('wa2'), 'clock: an open request is handed to a colleague');
select is((select a.assigned_to from public.requests_assign(pg_temp.tn('A'), pg_temp.g('cl1')::uuid, pg_temp.u('wa'), 2) a), pg_temp.u('wa'), 'clock: and handed back');
select pg_temp.act_pg();
select is((select reopened_at = now() - interval '10 minutes' from public.guest_requests where id = pg_temp.g('cl1')::uuid), true, 'clock: passing an open request back and forth does not restart its clock');
select pg_temp.act_auth('wa');
select is((select a.status from public.requests_assign(pg_temp.tn('A'), pg_temp.g('cl2')::uuid, pg_temp.u('wa2'), 1) a), 'taken', 'clock: a taken request handed off stays taken');
select pg_temp.act_pg();
select is((select reopened_at is null and taken_at = now() - interval '4 minutes' from public.guest_requests where id = pg_temp.g('cl2')::uuid), true, 'clock: and its clock does not restart');
delete from public.guest_requests where tenant_id = pg_temp.tn('A');

-- ================================================================== 16. manage: table codes (AC 4, 5)
select pg_temp.act_mng('oa');
select is((select count(*)::int from public.manage_table_codes(pg_temp.tn('A'))), 9, 'manage: the owner lists the nine codes');
select is((select string_agg(label, ',' order by label) from public.manage_table_codes(pg_temp.tn('A')) where area_name = 'Hall A'), 'T1,T2,T3,T4,T5,T6,T7,T8,T9', 'manage: grouped by area, with the label');
select pg_temp.act_pg();
update public.dining_tables set archived_at = now() where id = pg_temp.tb('A', 9);
select pg_temp.act_mng('ma');
select is((select count(*)::int from public.manage_table_codes(pg_temp.tn('A'))), 8, 'manage: an archived table is not listed');
select set_config('t.old_token', pg_temp.tok('gr-a', 'T1'), false);
select pg_temp.act_pg();
select pg_temp.act_mng('wa');
select is(pg_temp.st($$select * from public.manage_table_codes(pg_temp.tn('A'))$$), '42501', 'manage: a waiter cannot list the codes');
select is(pg_temp.st($$select * from public.manage_replace_table_code(pg_temp.tn('A'), pg_temp.tb('A', 1))$$), '42501', 'manage: nor replace one');
select pg_temp.act_mng('ha');
select is(pg_temp.st($$select * from public.manage_table_codes(pg_temp.tn('A'))$$), '42501', 'manage: a host cannot');
select pg_temp.act_mng('ka');
select is(pg_temp.st($$select * from public.manage_replace_table_code(pg_temp.tn('A'), pg_temp.tb('A', 1))$$), '42501', 'manage: kitchen cannot');
select pg_temp.act_mng('ob');
select is(pg_temp.st($$select * from public.manage_table_codes(pg_temp.tn('A'))$$), '42501', 'manage: B''s owner cannot list A''s codes');
select is(pg_temp.err($$select * from public.manage_replace_table_code(pg_temp.tn('B'), pg_temp.tb('A', 1))$$), 'MG010|not_found|table', 'manage: nor replace one of A''s tables through B');
select pg_temp.act_mng('oc');
select is(pg_temp.st($$select * from public.manage_table_codes(pg_temp.tn('C'))$$), 'PL001', 'manage: a Service-plan owner gets PL001');
select pg_temp.act_anon();
select is(pg_temp.st($$select * from public.manage_table_codes(pg_temp.tn('A'))$$), '42501', 'manage: anon is refused');
-- the manage session gate
select pg_temp.act_pg();
delete from private.manage_sessions where user_id = pg_temp.u('oa');
select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u('oa'), 'role', 'authenticated', 'session_id', pg_temp.sid(pg_temp.u('oa')))::text, true), set_config('role', 'authenticated', true);
select is(pg_temp.st($$select * from public.manage_replace_table_code(pg_temp.tn('A'), pg_temp.tb('A', 1))$$), 'MG017', 'manage: without a live manage session it is MG017');
-- replace
select pg_temp.act_pg();
select pg_temp.mk('T1', 'call', 'open', interval '4 minutes');
select pg_temp.act_mng('oa');
select is((select r.token <> pg_temp.g('old_token') from public.manage_replace_table_code(pg_temp.tn('A'), pg_temp.tb('A', 1)) r), true, 'replace: a new token');
select pg_temp.act_pg();
select pg_temp.keep_tokens();
select is((select (replaced_at is not null) from public.table_codes where table_id = pg_temp.tb('A', 1)), true, 'replace: replaced_at holds the moment');
select is((select count(*)::int from public.table_codes where token = pg_temp.g('old_token')), 0, 'replace: the old token no longer exists');
select pg_temp.act_service();
select is(pg_temp.st(format($$select * from public.guest_request_create('gr-a', %L, 'call')$$, pg_temp.g('old_token'))), 'GR001', 'replace: the old code is GR001 on the next action');
select pg_temp.act_anon();
select is(pg_temp.st(format($$select * from public.guest_request_status('gr-a', %L)$$, pg_temp.g('old_token'))), 'GR001', 'replace: and on the next poll');
select pg_temp.act_pg();
select is((select count(*)::int from public.guest_requests where table_id = pg_temp.tb('A', 1) and status = 'open'), 1, 'replace: an open request made through the old code stays');
select is((select count(*)::int from public.tenant_activity where tenant_id = pg_temp.tn('A') and action = 'table_code_replaced' and entity = 'table' and table_id = pg_temp.tb('A', 1)), 1, 'replace: written to the activity log as table_code_replaced');
select is((select summary::text from public.tenant_activity where tenant_id = pg_temp.tn('A') and action = 'table_code_replaced'), '{"label": "T1"}', 'replace: the details hold the label only');
select is((select (summary::text ~ pg_temp.g('old_token') or summary::text ~ pg_temp.tok('gr-a', 'T1'))::text from public.tenant_activity where tenant_id = pg_temp.tn('A') and action = 'table_code_replaced'), 'false', 'replace: never a token, old or new');
select is((select actor_kind || '/' || actor_role || '/' || actor_name from public.tenant_activity where tenant_id = pg_temp.tn('A') and action = 'table_code_replaced'), 'member/owner/Olga', 'replace: by the owner who did it');
select is('table_code_replaced' = any (private.activity_group_actions('tables')), true, 'replace: the action is in a feed filter group');
select is((select count(*)::int from public.tenant_activity where tenant_id = pg_temp.tn('A') and action = 'table_code_replaced' and table_label is null), 0, 'replace: with the table label snapshot');
select pg_temp.act_mng('oa');
select is((select count(*)::int from jsonb_array_elements(public.manage_activity_feed(pg_temp.tn('A'), null, null, null, null, null, array['tables']) -> 'rows') x where x ->> 'action' = 'table_code_replaced'), 1, 'replace: the activity feed shows it under the Tables filter');
select pg_temp.act_pg();

-- ================================================================== 17. Realtime (AC 24)
delete from realtime.messages where topic like 'tenant:32a%';
update public.guest_requests set status = 'cancelled', resolved_at = now() where tenant_id = pg_temp.tn('A') and status = 'open';
select pg_temp.mk('T2', 'extras', 'open', interval '1 minute', null, array['cutlery', 'water']);
select is((select count(*)::int from realtime.messages where topic = 'tenant:' || pg_temp.tn('A')::text || ':requests' and private), (select count(*)::int from realtime.messages where topic = 'tenant:' || pg_temp.tn('A')::text || ':requests'), 'realtime: every :requests message is private');
select cmp_ok((select count(*)::int from realtime.messages where topic = 'tenant:' || pg_temp.tn('A')::text || ':requests'), '>=', 2, 'realtime: an insert and an update broadcast');
select is((select array(select jsonb_object_keys(payload) order by 1)::text from realtime.messages where topic = 'tenant:' || pg_temp.tn('A')::text || ':requests' limit 1), '{id,status,table_id}', 'realtime: ids and status only');
select is((select count(*)::int from realtime.messages where topic = 'tenant:' || pg_temp.tn('A')::text || ':requests' and payload::text ~* 'water|cutlery|extras|payment|name|secret'), 0, 'realtime: no extras, no payment, no name');
select realtime.send('{}'::jsonb, 'requests', 'tenant:' || pg_temp.tn('B')::text || ':requests', true);
select realtime.send('{}'::jsonb, 'requests', 'tenant:' || pg_temp.tn('C')::text || ':requests', true);
select pg_temp.act_auth('wa');
select set_config('realtime.topic', 'tenant:' || pg_temp.tn('A')::text || ':requests', true);
select cmp_ok((select count(*)::int from realtime.messages where extension = 'broadcast'), '>', 0, 'realtime: a waiter of A reads the :requests channel');
select pg_temp.act_auth('ma');
select cmp_ok((select count(*)::int from realtime.messages where extension = 'broadcast'), '>', 0, 'realtime: so does the manager');
select pg_temp.act_auth('oa');
select cmp_ok((select count(*)::int from realtime.messages where extension = 'broadcast'), '>', 0, 'realtime: and the owner');
select pg_temp.act_auth('ha');
select is((select count(*)::int from realtime.messages), 0, 'realtime: a host reads nothing');
select pg_temp.act_auth('ka');
select is((select count(*)::int from realtime.messages), 0, 'realtime: kitchen reads nothing');
select pg_temp.act_auth('ob');
select is((select count(*)::int from realtime.messages), 0, 'realtime: B''s owner cannot read A''s channel');
select set_config('realtime.topic', 'tenant:' || pg_temp.tn('B')::text || ':requests', true);
select cmp_ok((select count(*)::int from realtime.messages), '>', 0, 'realtime: but reads their own');
select pg_temp.act_auth('wc');
select set_config('realtime.topic', 'tenant:' || pg_temp.tn('C')::text || ':requests', true);
select is((select count(*)::int from realtime.messages), 0, 'realtime: a Service-plan waiter reads nothing (no feature)');
select pg_temp.act_anon();
select set_config('realtime.topic', 'tenant:' || pg_temp.tn('A')::text || ':requests', true);
select is((select count(*)::int from realtime.messages), 0, 'realtime: anon reads nothing');
select pg_temp.act_auth('wa');
select set_config('realtime.topic', 'tenant:' || pg_temp.tn('A')::text || ':requests:extra', true);
select is((select count(*)::int from realtime.messages), 0, 'realtime: a topic with a suffix reads nothing');
select is(pg_temp.st(format($$insert into realtime.messages (topic, extension, payload, event, private) values (%L, 'broadcast', '{}', 'x', true)$$, 'tenant:' || pg_temp.tn('A')::text || ':requests')), '42501', 'realtime: clients cannot publish');
select pg_temp.act_pg();
select is((select count(*)::int from pg_policies where schemaname = 'realtime' and tablename = 'messages' and policyname = 'tenant_channel_read' and qual like '%:orders$%' and qual like '%:plan$%' and qual like '%:tables$%' and qual like '%:reservations$%' and qual like '%:queue$%' and qual like '%:requests$%'), 1, 'realtime: the one channel policy lists every topic, :requests included');

-- ================================================================== 18. the prune (AC 30)
select private.prune_expired_data();   -- flush whatever is old already
delete from public.guest_requests where tenant_id = pg_temp.tn('A');
select pg_temp.mk('T1', 'call', 'done', interval '31 days', interval '31 days');
select pg_temp.mk('T2', 'call', 'cancelled', interval '29 days', interval '29 days');
select pg_temp.mk('T3', 'call', 'open', interval '40 days');     -- stale: persisted as expired (30 minutes after it was made), then deleted
select pg_temp.mk('T4', 'call', 'taken', interval '40 days', interval '40 days');   -- closed at 60 minutes, then deleted
select pg_temp.mk('T5', 'call', 'open', interval '5 minutes');
select pg_temp.mk('T6', 'call', 'done', interval '2 hours', interval '1 hour');
select is((private.prune_expired_data() ->> 'guest_requests')::int, 3, 'prune: resolved over 30 days ago, and the stale ones that ended over 30 days ago, are deleted');
select is((select string_agg(status, ',' order by status) from public.guest_requests where tenant_id = pg_temp.tn('A')), 'cancelled,done,open', 'prune: a 29-day-old and a recent one stay');
select is((select (private.prune_expired_data() ? 'guest_requests')), true, 'prune: the counts carry guest_requests');
select cmp_ok((select count(*)::int from private.maintenance_runs where job = 'prune_expired_data' and counts ? 'guest_requests'), '>=', 3, 'prune: every run wrote the count');
select pg_temp.mk('T7', 'call', 'open', interval '2 hours');
select private.prune_expired_data();
select is((select status from public.guest_requests where table_id = pg_temp.tb('A', 7)), 'expired', 'prune: a stale open request is persisted as expired');
delete from public.guest_requests where tenant_id = pg_temp.tn('A');

-- ================================================================== 19. grants
select is((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace
           and p.proname in ('requests_inbox', 'requests_take', 'requests_assign', 'requests_done', 'requests_serve_ready', 'manage_table_codes', 'manage_replace_table_code')
           and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('service_role', p.oid, 'execute') or not has_function_privilege('authenticated', p.oid, 'execute'))),
  0, 'grants: the seven staff functions are for authenticated only');
select is((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('guest_request_create', 'guest_request_cancel')
           and has_function_privilege('service_role', p.oid, 'execute') and not has_function_privilege('anon', p.oid, 'execute') and not has_function_privilege('authenticated', p.oid, 'execute')),
  2, 'grants: guest_request_create and _cancel are for the service role only');
select is((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('demo_guest_table') and has_function_privilege('service_role', p.oid, 'execute')
           and not has_function_privilege('anon', p.oid, 'execute') and not has_function_privilege('authenticated', p.oid, 'execute')), 1, 'grants: the demo code door is for the service role only');
select is((select count(*)::int from pg_proc p where p.pronamespace = 'private'::regnamespace
           and p.proname in ('tenant_open_at', 'guest_request_state', 'gr_persist_stale', 'gr_close_table', 'gr_raise', 'gr_resolve', 'gr_view', 'gr_check_tenant', 'gr_accepting',
                             'demo_guest_table_code', 'seed_demo_guest_requests', 'gr_colleagues', 'gr_new_token', 'gr_extras_ok')
           and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))), 0, 'grants: the private helpers are not reachable by a client');

-- ================================================================== 20. the demo (AC 31)
select pg_temp.act_pg();
select set_config('t.s1_token', (select c.token from public.table_codes c join public.dining_tables d on d.id = c.table_id and d.tenant_id = c.tenant_id join public.tenants t on t.id = d.tenant_id where t.slug = 'bistro' and d.label = 'S1'), false);
select set_config('t.d_token', (select token from public.table_codes where table_id = pg_temp.tb('D', 1)), false);
insert into public.guest_requests (tenant_id, table_id, kind) values (pg_temp.tn('D'), pg_temp.tb('D', 1), 'call');
select private.reset_demo_tenant('10000000-0000-0000-0000-000000000001');
select private.reset_demo_tenant(pg_temp.tn('D'));
select is((select count(*)::int from public.dining_tables d where d.tenant_id = '10000000-0000-0000-0000-000000000001' and not exists (select 1 from public.table_codes c where c.table_id = d.id)), 0, 'demo: every table of the sample floor has a code after the reset');
select is((select count(*)::int from public.table_codes where token = pg_temp.g('s1_token')), 0, 'demo: a printed code stops working at the reset (the tables are re-created)');
select is((select count(*)::int from public.table_codes where table_id = pg_temp.tb('D', 1) and token = pg_temp.g('d_token')), 0, 'demo: a demo restaurant that keeps its tables gets new codes');
select is((select count(*)::int from public.guest_requests where tenant_id = pg_temp.tn('D')), 0, 'demo: and its requests are cleared');
select is((select count(*)::int from public.tenant_activity where tenant_id in ('10000000-0000-0000-0000-000000000001', pg_temp.tn('D')) and action = 'table_code_replaced'), 0, 'demo: regenerating the codes writes no activity (muted)');
select is((select string_agg(kind || ':' || status, ',' order by kind, status) from public.guest_requests where tenant_id = '10000000-0000-0000-0000-000000000001'), 'bill:done,bill:open,call:done,call:open,extras:done', 'demo: two open requests (a call, a bill request) and three resolved ones');
select is((select count(*)::int from public.guest_requests where tenant_id = '10000000-0000-0000-0000-000000000001' and status = 'done'
           and resolved_at >= date_trunc('day', now() at time zone 'Europe/Bucharest') at time zone 'Europe/Bucharest'), 3, 'demo: the three resolved ones are from today');
select is((select d.label from public.guest_requests r join public.dining_tables d on d.id = r.table_id where r.tenant_id = '10000000-0000-0000-0000-000000000001' and r.kind = 'bill' and r.status = 'open'), 'T2', 'demo: the bill request is on a seated table (T2, whose order shows Bill)');
select is((select count(*)::int from public.guest_requests r join public.orders o on o.id = r.order_id where r.tenant_id = '10000000-0000-0000-0000-000000000001' and r.kind = 'bill' and r.status = 'open' and o.status = 'open' and o.bill_requested_at is not null and not r.set_bill_flag), 1, 'demo: its order already showed Bill, so the request did not set the flag');
select is((select count(*)::int from public.guest_requests r join public.orders o on o.tenant_id = r.tenant_id and o.table_id = r.table_id and o.id = private.demo_id(r.tenant_id, 'order:seated') where r.tenant_id = '10000000-0000-0000-0000-000000000001'), 0, 'demo: the seated table of the try-it flow has no request');
select is((select d.table_label || '/' || (d.token = (select c.token from public.table_codes c where c.table_id = (select o.table_id from public.orders o where o.id = private.demo_id('10000000-0000-0000-0000-000000000001', 'order:seated'))))::text from public.demo_guest_table('bistro') d), 'S2/true', 'demo: the reader answers with the seated sample table and its code');
select is((select count(*)::int from public.demo_guest_table('gr-a')), 0, 'demo: it answers nothing for a restaurant that is not the demo, whatever codes it has');
select is((select count(*)::int from public.demo_guest_table('no-such')), 0, 'demo: nor for an unknown slug');
select pg_temp.act_service();
select is((select count(*)::int from public.demo_guest_table('bistro')), 1, 'demo: the service role reads it');
select pg_temp.act_anon();
select is(pg_temp.st($$select * from public.demo_guest_table('bistro')$$), '42501', 'demo: anon cannot');
select pg_temp.act_auth('oa');
select is(pg_temp.st($$select * from public.demo_guest_table('bistro')$$), '42501', 'demo: nor a signed-in member');
select pg_temp.act_pg();
-- the guest at table S2 of the demo can ask for the bill and the extras (tables are seated, the demo is open at any hour)
select pg_temp.act_service();
select is(pg_temp.st(format($$select * from public.guest_request_create('bistro', %L, 'bill', null, 'card', false)$$, (select token from public.demo_guest_table('bistro')))), 'ok', 'demo: a visitor can ask for the bill at the seated table');

select * from finish();
rollback;
