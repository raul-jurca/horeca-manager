-- Issue #167: the /manage re-auth is enforced in the database.
--   private.manage_sessions, manage_open_session / touch / close / close_my_sessions, MG017 from private.manage_require,
--   the 10 minute idle and 8 hour limits, per tenant / per user / per JWT session, the revoking trigger.
-- The 019 refusal list (roles, tenants, anonymous, turned off, plan) is re-run in 019 itself over the same calls.
--
-- try(sql) runs a statement as the current persona and returns 'ok' or 'SQLSTATE/message/detail'.
begin;
select plan(132);

-- ================================================================== fixtures (as postgres)
create temp table ids (k text primary key, id uuid not null);
grant select on ids to public;
insert into ids
select k, ('20110000-0000-0000-0000-' || lpad((row_number() over (order by k))::text, 12, '0'))::uuid
from unnest(array['oa', 'mx', 'ha', 'ob', 'mb', 'dd', 'stranger']) as k;
insert into ids
select 't_' || k, ('20000000-0000-0000-0000-' || lpad((row_number() over (order by k))::text, 12, '0'))::uuid
from unnest(array['A', 'B']) as k;
create function pg_temp.u(p_k text) returns uuid language sql stable as $$ select id from ids where k = p_k $$;
create function pg_temp.t(p_k text) returns uuid language sql stable as $$ select id from ids where k = 't_' || p_k $$;

-- every password is 'Right-pass-1'
insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, encrypted_password)
select i.id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', i.k || '@sess.local', now(),
       extensions.crypt('Right-pass-1', extensions.gen_salt('bf'))
from ids i where i.k !~ '^t_';
insert into public.tenants (id, slug, name, plan_code, is_demo, timezone) values
  (pg_temp.t('A'), 'sess-a', 'Sess A', 'full', false, 'Europe/Bucharest'),
  (pg_temp.t('B'), 'sess-b', 'Sess B', 'full', false, 'Europe/Bucharest');
-- mx is the manager of BOTH tenants; dd is a second manager of A; ob/mb run B
insert into public.tenant_members (tenant_id, user_id, role, display_name) values
  (pg_temp.t('A'), pg_temp.u('oa'), 'owner', 'Olga'),
  (pg_temp.t('A'), pg_temp.u('mx'), 'manager', 'Max A'),
  (pg_temp.t('B'), pg_temp.u('mx'), 'manager', 'Max B'),
  (pg_temp.t('A'), pg_temp.u('dd'), 'manager', 'Dee'),
  (pg_temp.t('A'), pg_temp.u('ha'), 'host', 'Hana'),
  (pg_temp.t('B'), pg_temp.u('ob'), 'owner', 'Bea'),
  (pg_temp.t('B'), pg_temp.u('mb'), 'manager', 'Ben');

-- ---- helpers
create function pg_temp.sid(p_k text, p_n int default 1) returns uuid language sql stable as
  $$ select ('5e550000-0000-0000-0000-' || right(pg_temp.u(p_k)::text, 8) || lpad(p_n::text, 4, '0'))::uuid $$;
-- act as a user with JWT session number p_n (a second device is p_n = 2); p_n = 0: a JWT without session_id
create function pg_temp.as_user(p_k text, p_n int default 1) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', (case when p_n = 0
    then json_build_object('sub', pg_temp.u(p_k), 'role', 'authenticated')
    else json_build_object('sub', pg_temp.u(p_k), 'role', 'authenticated', 'session_id', pg_temp.sid(p_k, p_n)) end)::text, true);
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
-- the Supabase Auth sessions behind the JWTs: three per user (devices 1 to 3)
insert into auth.sessions (id, user_id)
select pg_temp.sid(i.k, n), i.id from ids i, generate_series(1, 3) n where i.k !~ '^t_';
-- the session row, as a word: none | live | revoked
create function pg_temp.state(p_k text, p_t text, p_n int default 1) returns text language sql security definer as $$
  select coalesce((select case when revoked_at is not null then 'revoked' else 'live' end from private.manage_sessions
                   where user_id = pg_temp.u(p_k) and tenant_id = pg_temp.t(p_t) and session_id = pg_temp.sid(p_k, p_n)), 'none') $$;
-- move a session's clocks into the past (as postgres)
create function pg_temp.age(p_k text, p_t text, p_idle interval, p_issued interval, p_n int default 1) returns void language sql security definer as $$
  update private.manage_sessions set last_seen_at = now() - p_idle, issued_at = now() - p_issued
  where user_id = pg_temp.u(p_k) and tenant_id = pg_temp.t(p_t) and session_id = pg_temp.sid(p_k, p_n) $$;
create function pg_temp.seen_age(p_k text, p_t text, p_n int default 1) returns interval language sql security definer as $$
  select now() - last_seen_at from private.manage_sessions
  where user_id = pg_temp.u(p_k) and tenant_id = pg_temp.t(p_t) and session_id = pg_temp.sid(p_k, p_n) $$;
create function pg_temp.sessions() returns int language sql security definer as $$ select count(*)::int from private.manage_sessions where user_id in (select id from ids) $$;
create function pg_temp.pw_checks(p_k text) returns int language sql security definer as $$
  select count(*)::int from private.password_checks where user_id = pg_temp.u(p_k) $$;

-- the manage definers that go through manage_require / menu_begin (tenant A); none touches a row before the gate
create temp table calls (label text, sql text);
grant select on calls to public;
insert into calls values
  ('get_profile', $$select public.manage_get_profile('20000000-0000-0000-0000-000000000001')$$),
  ('staff_summary', $$select * from public.manage_staff_summary('20000000-0000-0000-0000-000000000001')$$),
  ('list_staff', $$select * from public.manage_list_staff('20000000-0000-0000-0000-000000000001')$$),
  ('list_staff_invites', $$select * from public.manage_list_staff_invites('20000000-0000-0000-0000-000000000001')$$),
  ('invite_staff', $$select * from public.manage_invite_staff('20000000-0000-0000-0000-000000000001', 'x@sess.local', 'waiter')$$),
  ('resend_invite', $$select * from public.manage_resend_invite('20000000-0000-0000-0000-000000000001', gen_random_uuid())$$),
  ('revoke_invite', $$select public.manage_revoke_invite('20000000-0000-0000-0000-000000000001', gen_random_uuid())$$),
  ('set_member_role', $$select * from public.manage_set_member_role('20000000-0000-0000-0000-000000000001', gen_random_uuid(), 'waiter')$$),
  ('set_member_active', $$select * from public.manage_set_member_active('20000000-0000-0000-0000-000000000001', gen_random_uuid(), false)$$),
  ('remove_member', $$select public.manage_remove_member('20000000-0000-0000-0000-000000000001', gen_random_uuid())$$),
  ('set_member_name', $$select * from public.manage_set_member_name('20000000-0000-0000-0000-000000000001', gen_random_uuid(), 'X')$$),
  ('update_profile', $$select public.manage_update_profile('20000000-0000-0000-0000-000000000001', 'X', null, null, null)$$),
  ('money_display', $$select public.set_tenant_money_display('20000000-0000-0000-0000-000000000001', 'x', 'suffix', true, ',', '.')$$),
  ('replace_hours', $$select public.manage_replace_hours('20000000-0000-0000-0000-000000000001', '[]')$$),
  ('upsert_category', $$select public.manage_upsert_category('20000000-0000-0000-0000-000000000001', null, 'X', 'bar')$$),
  ('move_category', $$select public.manage_move_category('20000000-0000-0000-0000-000000000001', gen_random_uuid(), 1)$$),
  ('delete_category', $$select public.manage_delete_category('20000000-0000-0000-0000-000000000001', gen_random_uuid())$$),
  ('upsert_item', $$select public.manage_upsert_item('20000000-0000-0000-0000-000000000001', null, gen_random_uuid(), 'X', null, 1, null, null, null, null)$$),
  ('move_item', $$select public.manage_move_item('20000000-0000-0000-0000-000000000001', gen_random_uuid(), 1)$$),
  ('set_item_featured', $$select public.manage_set_item_featured('20000000-0000-0000-0000-000000000001', gen_random_uuid(), true)$$),
  ('delete_item', $$select public.manage_delete_item('20000000-0000-0000-0000-000000000001', gen_random_uuid())$$);

-- ================================================================== the table is closed to clients
select is((select relrowsecurity from pg_class where oid = 'private.manage_sessions'::regclass), true, 'RLS is on for manage_sessions');
select is((select count(*)::int from pg_policy where polrelid = 'private.manage_sessions'::regclass), 0, 'and it has no policy');
select is((select count(*)::int from information_schema.role_table_grants where table_schema = 'private' and table_name = 'manage_sessions' and grantee in ('anon', 'authenticated', 'public')), 0, 'no client grant');
select pg_temp.as_user('mx');
select is(pg_temp.try($$select * from private.manage_sessions$$), '42501/permission denied for table manage_sessions/', 'a member cannot read it');
select is(pg_temp.try($$insert into private.manage_sessions (user_id, tenant_id, session_id) values (auth.uid(), '20000000-0000-0000-0000-000000000001', gen_random_uuid())$$), '42501/permission denied for table manage_sessions/', 'nor forge a row');
reset role; select pg_temp.as_anon();
select is(pg_temp.try($$select * from private.manage_sessions$$), '42501/permission denied for schema private/', 'anonymous cannot read it');
reset role;
select is((select array_agg(a.grantee::regrole::text order by a.grantee::regrole::text) from (select (aclexplode(proacl)).grantee from pg_proc where oid = 'public.manage_open_session(uuid, text)'::regprocedure) a where a.grantee <> 0), array['authenticated', 'postgres', 'service_role']::text[], 'manage_open_session is executable by authenticated, not by anon');

-- ================================================================== no session: every definer says MG017
select pg_temp.as_user('mx');
select is((select count(*)::int from calls where pg_temp.try(sql) not like 'MG017/reauth_required/reauth'), 0, 'a manager with no manage session: every manage definer is MG017 (message reauth_required, detail reauth)');
reset role;
select is(pg_temp.sessions(), 0, 'and the refusals wrote no session');
select pg_temp.as_user('mx', 0);
select is((select count(*)::int from calls where pg_temp.try(sql) not like 'MG017/%'), 0, 'a JWT with no session_id claim: MG017 too');
reset role;
select is((select message from (select pg_temp.try($$select public.manage_get_profile('20000000-0000-0000-0000-000000000001')$$) as message) x), 'MG017/reauth_required/reauth', 'the code is MG017');

-- the role and the plan are checked BEFORE the session: a stranger gets 42501, never MG017
select pg_temp.as_user('stranger');
select is(pg_temp.try($$select public.manage_get_profile('20000000-0000-0000-0000-000000000001')$$), '42501/forbidden/', 'a non-member is 42501 (the role comes first)');
reset role; select pg_temp.as_user('ha');
select is(pg_temp.try($$select public.manage_get_profile('20000000-0000-0000-0000-000000000001')$$), '42501/forbidden/', 'a host is 42501');
reset role; select pg_temp.as_anon();
select is(pg_temp.try($$select public.manage_get_profile('20000000-0000-0000-0000-000000000001')$$), '42501/permission denied for function manage_get_profile/', 'anonymous cannot execute it');
reset role;

-- ================================================================== opening a session
select pg_temp.as_user('mx');
select is(pg_temp.try($$select public.manage_open_session('20000000-0000-0000-0000-000000000001', 'Wrong-pass-9')$$), 'ok', 'a wrong password is not an error ...');
select is((select public.manage_open_session('20000000-0000-0000-0000-000000000001', 'Wrong-pass-9')), false, '... it returns false');
select is((select public.manage_open_session('20000000-0000-0000-0000-000000000001', null)), false, 'so does a null password');
select is((select public.manage_open_session('20000000-0000-0000-0000-000000000001', '')), false, 'and an empty one');
reset role;
select is(pg_temp.state('mx', 'A'), 'none', 'a wrong password opens nothing');
select pg_temp.as_user('mx');
select is(pg_temp.try($$select public.manage_get_profile('20000000-0000-0000-0000-000000000001')$$), 'MG017/reauth_required/reauth', 'and the definers still refuse');
select is((select public.manage_open_session('20000000-0000-0000-0000-000000000001', 'Right-pass-1')), true, 'the right password opens the session');
reset role;
select is(pg_temp.state('mx', 'A'), 'live', 'one live row for (user, tenant A, session 1)');
select is(pg_temp.state('mx', 'B'), 'none', 'none for tenant B');
select pg_temp.as_user('mx');
select is((select count(*)::int from calls where pg_temp.try(sql) = 'MG017/reauth_required/reauth'), 0, 'with the session open, none of the definers says MG017');
select is((select public.manage_get_profile('20000000-0000-0000-0000-000000000001')).slug, 'sess-a', 'a reader returns its data (manage_get_profile is volatile now)');
select is((select count(*)::int from public.manage_list_staff('20000000-0000-0000-0000-000000000001')), 4, 'so does the staff list (four members of A)');
reset role;

-- ================================================================== per tenant, per user, per JWT session
select pg_temp.as_user('mx');
select is(pg_temp.try($$select public.manage_get_profile('20000000-0000-0000-0000-000000000002')$$), 'MG017/reauth_required/reauth', 'another tenant: the session of A does not count for B');
reset role; select pg_temp.as_user('mx', 2);
select is((select count(*)::int from calls where pg_temp.try(sql) not like 'MG017/%'), 0, 'another JWT session (another device): every definer is MG017');
reset role; select pg_temp.as_user('dd');
select is(pg_temp.try($$select public.manage_get_profile('20000000-0000-0000-0000-000000000001')$$), 'MG017/reauth_required/reauth', 'another user of the same tenant: MG017');
-- a user presenting somebody else's JWT session id has no row under their own key
select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u('dd'), 'role', 'authenticated', 'session_id', pg_temp.sid('mx'))::text, true);
select is(pg_temp.try($$select public.manage_get_profile('20000000-0000-0000-0000-000000000001')$$), 'MG017/reauth_required/reauth', 'with the session id of mx: still MG017 (the key includes the user)');
reset role;
select is(pg_temp.state('dd', 'A'), 'none', 'and dd has no row');
-- a second device opens its own session; the first one is unaffected
select pg_temp.as_user('mx', 2);
select is((select public.manage_open_session('20000000-0000-0000-0000-000000000001', 'Right-pass-1')), true, 'device 2 opens its own session');
select is((select count(*)::int from calls where pg_temp.try(sql) = 'MG017/reauth_required/reauth'), 0, 'and passes');
reset role;
select is(pg_temp.state('mx', 'A', 1) || '/' || pg_temp.state('mx', 'A', 2), 'live/live', 'two rows, one per device');
-- B has its own
select pg_temp.as_user('mx');
select is((select public.manage_open_session('20000000-0000-0000-0000-000000000002', 'Right-pass-1')), true, 'the same session opens tenant B with its own password check');
select is((select (public.manage_get_profile('20000000-0000-0000-0000-000000000002')).slug), 'sess-b', 'and works on B');
reset role;

-- ================================================================== the Supabase Auth session behind the JWT
-- (a JWT stays valid for up to an hour after sign-out; its manage session must not)
select pg_temp.as_user('mx', 1);
select is(pg_temp.try($$select public.manage_get_profile('20000000-0000-0000-0000-000000000001')$$), 'ok', 'mx device 1 is live in A');
reset role;
update auth.sessions set not_after = now() - interval '1 second' where id = pg_temp.sid('mx', 1);
select pg_temp.as_user('mx', 1);
select is((select count(*)::int from calls where pg_temp.try(sql) not like 'MG017/%'), 0, 'the Auth session has expired: every definer is MG017 though the manage row is live');
select is((select public.manage_touch_session('20000000-0000-0000-0000-000000000001')), false, 'touch is false');
select is(pg_temp.try($$select public.manage_open_session('20000000-0000-0000-0000-000000000001', 'Right-pass-1')$$), '42501/forbidden/session', 'and the password cannot open a session on it');
reset role;
update auth.sessions set not_after = null where id = pg_temp.sid('mx', 1);
select pg_temp.as_user('mx', 1);
select is(pg_temp.try($$select public.manage_get_profile('20000000-0000-0000-0000-000000000001')$$), 'ok', 'not_after null again: allowed');
reset role;
delete from auth.sessions where id = pg_temp.sid('mx', 1);
select pg_temp.as_user('mx', 1);
select is((select count(*)::int from calls where pg_temp.try(sql) not like 'MG017/%'), 0, 'the Auth session is gone (sign-out anywhere): every definer is MG017');
select is(pg_temp.try($$select public.manage_open_session('20000000-0000-0000-0000-000000000001', 'Right-pass-1')$$), '42501/forbidden/session', 'and no new session opens');
reset role;
insert into auth.sessions (id, user_id) values (pg_temp.sid('mx', 1), pg_temp.u('mx'));
-- an Auth session of another user does not count
update auth.sessions set user_id = pg_temp.u('dd') where id = pg_temp.sid('mx', 1);
select pg_temp.as_user('mx', 1);
select is(pg_temp.try($$select public.manage_get_profile('20000000-0000-0000-0000-000000000001')$$), 'MG017/reauth_required/reauth', 'an Auth session that belongs to someone else does not count');
reset role;
update auth.sessions set user_id = pg_temp.u('mx') where id = pg_temp.sid('mx', 1);

-- ================================================================== who may open
select pg_temp.as_user('ha');
select is(pg_temp.try($$select public.manage_open_session('20000000-0000-0000-0000-000000000001', 'Right-pass-1')$$), '42501/forbidden/', 'a host cannot open a manage session');
reset role; select pg_temp.as_user('stranger');
select is(pg_temp.try($$select public.manage_open_session('20000000-0000-0000-0000-000000000001', 'Right-pass-1')$$), '42501/forbidden/', 'nor a stranger');
reset role; select pg_temp.as_user('mb');
select is(pg_temp.try($$select public.manage_open_session('20000000-0000-0000-0000-000000000001', 'Right-pass-1')$$), '42501/forbidden/', 'nor the manager of another tenant');
select is(pg_temp.try($$select public.manage_open_session(null, 'Right-pass-1')$$), '42501/forbidden/', 'nor a null tenant');
reset role;
select is(pg_temp.pw_checks('ha') + pg_temp.pw_checks('stranger') + pg_temp.pw_checks('mb'), 0, 'and they burned no password attempt');
select pg_temp.as_user('mb', 0);
select is(pg_temp.try($$select public.manage_open_session('20000000-0000-0000-0000-000000000002', 'Right-pass-1')$$), '42501/forbidden/session', 'a JWT without session_id cannot open a session');
reset role; select pg_temp.as_anon();
select is(pg_temp.try($$select public.manage_open_session('20000000-0000-0000-0000-000000000001', 'Right-pass-1')$$), '42501/permission denied for function manage_open_session/', 'anonymous cannot execute it');
reset role;
-- the attempt limit of verify_my_password applies: 5 wrong in 15 minutes, then PW001 (even for the right one)
select pg_temp.as_user('ob');
select is((select count(*)::int from generate_series(1, 5) g where public.manage_open_session('20000000-0000-0000-0000-000000000002', 'Wrong-pass-' || g) = false), 5, 'five wrong passwords are five false');
select is(pg_temp.try($$select public.manage_open_session('20000000-0000-0000-0000-000000000002', 'Right-pass-1')$$), 'PW001/too_many_attempts/', 'the sixth call is PW001, even with the right password');
reset role;
select is(pg_temp.state('ob', 'B'), 'none', 'and nothing opened');

-- ================================================================== sliding, idle 10 minutes, cap 8 hours
select pg_temp.as_user('oa');
select is((select public.manage_open_session('20000000-0000-0000-0000-000000000001', 'Right-pass-1')), true, 'oa opens A');
reset role;
select pg_temp.age('oa', 'A', interval '9 minutes 59 seconds', interval '1 hour');
select pg_temp.as_user('oa');
select is(pg_temp.try($$select public.manage_get_profile('20000000-0000-0000-0000-000000000001')$$), 'ok', 'idle 9:59: allowed');
reset role;
select is(pg_temp.seen_age('oa', 'A'), interval '0', 'and slid to now');
select pg_temp.age('oa', 'A', interval '9 minutes 59 seconds', interval '1 hour');
select pg_temp.as_user('oa');
select is((select count(*)::int from calls where pg_temp.try(sql) = 'MG017/reauth_required/reauth'), 0, 'a call after a slide is allowed again, every definer');
reset role;
select pg_temp.age('oa', 'A', interval '10 minutes', interval '1 hour');
select pg_temp.as_user('oa');
select is(pg_temp.try($$select public.manage_get_profile('20000000-0000-0000-0000-000000000001')$$), 'MG017/reauth_required/reauth', 'idle exactly 10 minutes: refused');
select is((select count(*)::int from calls where pg_temp.try(sql) not like 'MG017/%'), 0, 'every definer');
reset role;
select is(pg_temp.seen_age('oa', 'A') >= interval '10 minutes', true, 'and a refused call does not slide');
select pg_temp.as_user('oa');
select is((select public.manage_open_session('20000000-0000-0000-0000-000000000001', 'Right-pass-1')), true, 'the password again reopens the same row');
select is(pg_temp.try($$select public.manage_get_profile('20000000-0000-0000-0000-000000000001')$$), 'ok', 'and it works');
reset role;
-- a busy session is still cut at 8 hours
select pg_temp.age('oa', 'A', interval '1 second', interval '7 hours 59 minutes 59 seconds');
select pg_temp.as_user('oa');
select is(pg_temp.try($$select public.manage_get_profile('20000000-0000-0000-0000-000000000001')$$), 'ok', 'issued 7:59:59 ago, active a second ago: allowed');
reset role;
select pg_temp.age('oa', 'A', interval '1 second', interval '8 hours');
select pg_temp.as_user('oa');
select is(pg_temp.try($$select public.manage_get_profile('20000000-0000-0000-0000-000000000001')$$), 'MG017/reauth_required/reauth', 'issued exactly 8 hours ago, active a second ago: refused');
select is((select count(*)::int from calls where pg_temp.try(sql) not like 'MG017/%'), 0, 'every definer');
reset role;
select pg_temp.as_user('oa');
select is((select public.manage_open_session('20000000-0000-0000-0000-000000000001', 'Right-pass-1')), true, 'a new password check starts a new 8 hours');
select is(pg_temp.try($$select public.manage_get_profile('20000000-0000-0000-0000-000000000001')$$), 'ok', 'allowed');
reset role;

-- the other definers also slide (touch)
select pg_temp.age('oa', 'A', interval '9 minutes', interval '1 hour');
select pg_temp.as_user('oa');
select is((select public.manage_touch_session('20000000-0000-0000-0000-000000000001')), true, 'touch: true on a live session');
reset role;
select is(pg_temp.seen_age('oa', 'A'), interval '0', 'and it slid');
select pg_temp.age('oa', 'A', interval '10 minutes', interval '1 hour');
select pg_temp.as_user('oa');
select is((select public.manage_touch_session('20000000-0000-0000-0000-000000000001')), false, 'touch: false (no error) once idle');
select is((select public.manage_touch_session('20000000-0000-0000-0000-000000000002')), false, 'touch: false for a tenant with no session');
reset role; select pg_temp.as_user('oa', 0);
select is((select public.manage_touch_session('20000000-0000-0000-0000-000000000001')), false, 'touch: false without a session_id claim');
reset role; select pg_temp.as_user('oa', 2);
select is((select public.manage_touch_session('20000000-0000-0000-0000-000000000001')), false, 'touch: false from another JWT session');
reset role; select pg_temp.as_anon();
select is(pg_temp.try($$select public.manage_touch_session('20000000-0000-0000-0000-000000000001')$$), '42501/permission denied for function manage_touch_session/', 'touch: anonymous cannot execute it');
reset role;
select is(pg_temp.seen_age('oa', 'A') >= interval '10 minutes', true, 'a failed touch slides nothing');

-- ================================================================== closing
select pg_temp.as_user('mx');
select is(pg_temp.try($$select public.manage_get_profile('20000000-0000-0000-0000-000000000001')$$), 'ok', 'mx (device 1) is live in A');
select public.manage_close_session('20000000-0000-0000-0000-000000000001');
select is((select count(*)::int from calls where pg_temp.try(sql) not like 'MG017/%'), 0, 'after Close now: every definer is MG017');
select is(pg_temp.try($$select public.manage_get_profile('20000000-0000-0000-0000-000000000002')$$), 'ok', 'tenant B of the same JWT session is untouched');
reset role;
select is(pg_temp.state('mx', 'A', 1) || '/' || pg_temp.state('mx', 'A', 2) || '/' || pg_temp.state('mx', 'B', 1), 'revoked/live/live', 'only that tenant and that JWT session: A1 revoked, A2 and B1 live');
select pg_temp.as_user('mx');
select is((select public.manage_touch_session('20000000-0000-0000-0000-000000000001')), false, 'a revoked session cannot be touched back to life');
select is((select public.manage_open_session('20000000-0000-0000-0000-000000000001', 'Right-pass-1')), true, 'only the password reopens it');
select is(pg_temp.try($$select public.manage_get_profile('20000000-0000-0000-0000-000000000001')$$), 'ok', 'and it works again');
-- closing twice, closing a tenant with no session, and a stranger closing: no error
select public.manage_close_session('20000000-0000-0000-0000-000000000001');
select is(pg_temp.try($$select public.manage_close_session('20000000-0000-0000-0000-000000000001')$$), 'ok', 'closing twice is fine');
select is(pg_temp.try($$select public.manage_close_session(gen_random_uuid())$$), 'ok', 'so is an unknown tenant');
reset role; select pg_temp.as_user('stranger');
select is(pg_temp.try($$select public.manage_close_session('20000000-0000-0000-0000-000000000001')$$), 'ok', 'a stranger closing: a no-op');
reset role;
select is(pg_temp.state('mx', 'A', 2), 'live', 'which touched nobody else''s session');
reset role; select pg_temp.as_anon();
select is(pg_temp.try($$select public.manage_close_session('20000000-0000-0000-0000-000000000001')$$), '42501/permission denied for function manage_close_session/', 'anonymous cannot execute close');
reset role;

-- sign-out: close_my_sessions ends this JWT session in every tenant, not the other device
select pg_temp.as_user('mx');
select is((select public.manage_open_session('20000000-0000-0000-0000-000000000001', 'Right-pass-1')), true, 'mx device 1 is live in A again');
select public.manage_close_my_sessions();
reset role;
select is(pg_temp.state('mx', 'A', 1) || '/' || pg_temp.state('mx', 'B', 1) || '/' || pg_temp.state('mx', 'A', 2), 'revoked/revoked/live', 'sign-out: device 1 ends in A and B, device 2 stays');
select pg_temp.as_user('mx', 2);
select public.manage_close_my_sessions(true);
reset role;
select is(pg_temp.state('mx', 'A', 2), 'revoked', 'all := true ends the other device as well');
select is(pg_temp.state('oa', 'A', 1), 'live', 'and nobody else''s');
select pg_temp.as_user('mx', 0);
select is(pg_temp.try($$select public.manage_close_my_sessions()$$), 'ok', 'without a session_id claim: a no-op');
reset role; select pg_temp.as_anon();
select is(pg_temp.try($$select public.manage_close_my_sessions()$$), '42501/permission denied for function manage_close_my_sessions/', 'anonymous cannot execute it');
reset role;

-- ================================================================== membership changes end the sessions
select pg_temp.as_user('dd');
select is((select public.manage_open_session('20000000-0000-0000-0000-000000000001', 'Right-pass-1')), true, 'dd opens A');
reset role;
select is(pg_temp.state('dd', 'A'), 'live', 'live');
update public.tenant_members set role = 'owner' where tenant_id = pg_temp.t('A') and user_id = pg_temp.u('dd');
select is(pg_temp.state('dd', 'A'), 'live', 'a promotion keeps it');
update public.tenant_members set display_name = 'Dee D' where tenant_id = pg_temp.t('A') and user_id = pg_temp.u('dd');
select is(pg_temp.state('dd', 'A'), 'live', 'a rename keeps it');
update public.tenant_members set role = 'waiter' where tenant_id = pg_temp.t('A') and user_id = pg_temp.u('dd');
select is(pg_temp.state('dd', 'A'), 'revoked', 'a role below manager revokes it');
update public.tenant_members set role = 'manager' where tenant_id = pg_temp.t('A') and user_id = pg_temp.u('dd');
select pg_temp.as_user('dd');
select is(pg_temp.try($$select public.manage_get_profile('20000000-0000-0000-0000-000000000001')$$), 'MG017/reauth_required/reauth', 'back to manager: the old session does not come back');
select is((select public.manage_open_session('20000000-0000-0000-0000-000000000001', 'Right-pass-1')), true, 'a new password check does');
reset role;
update public.tenant_members set active = false where tenant_id = pg_temp.t('A') and user_id = pg_temp.u('dd');
select is(pg_temp.state('dd', 'A'), 'revoked', 'turning the member off revokes it');
select pg_temp.as_user('dd');
select is((select count(*)::int from calls where pg_temp.try(sql) not like '42501/forbidden/%'), 0, 'turned off: every definer is 42501 (the role comes first)');
select is(pg_temp.try($$select public.manage_open_session('20000000-0000-0000-0000-000000000001', 'Right-pass-1')$$), '42501/forbidden/', 'and the password cannot reopen it');
reset role;
update public.tenant_members set active = true where tenant_id = pg_temp.t('A') and user_id = pg_temp.u('dd');
select pg_temp.as_user('dd');
select is(pg_temp.try($$select public.manage_get_profile('20000000-0000-0000-0000-000000000001')$$), 'MG017/reauth_required/reauth', 'turned on again: the old session stays revoked');
select is((select public.manage_open_session('20000000-0000-0000-0000-000000000001', 'Right-pass-1')), true, 'a new password check opens one');
reset role;
-- the member is removed: through the definer an owner uses
select pg_temp.as_user('oa');
select is((select public.manage_open_session('20000000-0000-0000-0000-000000000001', 'Right-pass-1')), true, 'oa re-opens A');
select is(pg_temp.try(format($$select public.manage_set_member_active('20000000-0000-0000-0000-000000000001', %L, false)$$, (select id from public.tenant_members where tenant_id = pg_temp.t('A') and user_id = pg_temp.u('dd')))), 'ok', 'the owner turns dd off through manage_set_member_active');
reset role;
select is(pg_temp.state('dd', 'A'), 'revoked', 'which revoked dd''s session');
select is(pg_temp.state('oa', 'A'), 'live', 'and not the owner''s own');
select pg_temp.as_user('oa');
select is(pg_temp.try(format($$select public.manage_remove_member('20000000-0000-0000-0000-000000000001', %L)$$, (select id from public.tenant_members where tenant_id = pg_temp.t('A') and user_id = pg_temp.u('dd')))), 'ok', 'the owner removes dd');
reset role;
select is(pg_temp.state('dd', 'A'), 'revoked', 'a removed member''s row is revoked (not left live)');
select is(pg_temp.state('mx', 'B', 1), 'revoked', 'mx B1 was closed by sign-out above');
-- one tenant only: demoting mx in B does not touch mx in A
select pg_temp.as_user('mx', 3);
select is((select public.manage_open_session('20000000-0000-0000-0000-000000000001', 'Right-pass-1')), true, 'mx device 3 opens A');
select is((select public.manage_open_session('20000000-0000-0000-0000-000000000002', 'Right-pass-1')), true, 'and B');
reset role;
update public.tenant_members set role = 'host' where tenant_id = pg_temp.t('B') and user_id = pg_temp.u('mx');
select is(pg_temp.state('mx', 'A', 3) || '/' || pg_temp.state('mx', 'B', 3), 'live/revoked', 'a change in B revokes only B');
-- deleting the tenant's member by SQL (any path, not only the definers)
delete from public.tenant_members where tenant_id = pg_temp.t('A') and user_id = pg_temp.u('mx');
select is(pg_temp.state('mx', 'A', 3), 'revoked', 'a direct delete of the membership revokes too');

-- ================================================================== housekeeping
-- opening prunes rows issued more than 8 hours ago
insert into private.manage_sessions (user_id, tenant_id, session_id, issued_at, last_seen_at)
values (pg_temp.u('oa'), pg_temp.t('A'), gen_random_uuid(), now() - interval '9 hours', now() - interval '9 hours'),
       (pg_temp.u('oa'), pg_temp.t('A'), gen_random_uuid(), now() - interval '7 hours', now() - interval '7 hours');
select is((select count(*)::int from private.manage_sessions where issued_at < now() - interval '8 hours'), 1, 'one stale row is there');
select pg_temp.as_user('oa');
select is((select public.manage_open_session('20000000-0000-0000-0000-000000000001', 'Right-pass-1')), true, 'oa opens again');
reset role;
select is((select count(*)::int from private.manage_sessions where issued_at < now() - interval '8 hours'), 0, 'opening pruned the row older than 8 hours');
select is((select count(*)::int from private.manage_sessions where issued_at between now() - interval '8 hours' and now() - interval '6 hours'), 1, 'and kept the younger one');
-- ================================================================== leaving (pagehide grace)
select pg_temp.as_user('oa');
select is((select public.manage_open_session('20000000-0000-0000-0000-000000000001', 'Right-pass-1')), true, 'leave: oa opens a session');
select public.manage_leave_session('20000000-0000-0000-0000-000000000001');
reset role;
select is(pg_temp.seen_age('oa', 'A') between interval '9 minutes 39 seconds' and interval '9 minutes 41 seconds', true, 'leave: the session now idles out in about 20 seconds');
select pg_temp.as_user('oa');
select is(pg_temp.try($$select public.manage_get_profile('20000000-0000-0000-0000-000000000001')$$), 'ok', 'leave: still live inside the grace (a reload)');
select public.manage_leave_session('20000000-0000-0000-0000-000000000001');
select is((select public.manage_touch_session('20000000-0000-0000-0000-000000000001')), true, 'leave: stay slides it back');
reset role;
select is(pg_temp.seen_age('oa', 'A') < interval '1 minute', true, 'leave: back to the full window');
select pg_temp.age('oa', 'A', interval '9 minutes 50 seconds', interval '1 minute');
select pg_temp.as_user('oa');
select public.manage_leave_session('20000000-0000-0000-0000-000000000001');
reset role;
select is(pg_temp.seen_age('oa', 'A') >= interval '9 minutes 50 seconds', true, 'leave: never moves last_seen forward');
select pg_temp.as_user('oa');
select public.manage_close_session('20000000-0000-0000-0000-000000000001');
select public.manage_leave_session('20000000-0000-0000-0000-000000000001');
select is((select public.manage_touch_session('20000000-0000-0000-0000-000000000001')), false, 'leave: does not revive a closed session');
select is(pg_temp.try($$select public.manage_leave_session(gen_random_uuid())$$), 'ok', 'leave: an unknown tenant is a no-op');
reset role; select pg_temp.as_anon();
select is(pg_temp.try($$select public.manage_leave_session('20000000-0000-0000-0000-000000000001')$$), '42501/permission denied for function manage_leave_session/', 'leave: anonymous cannot execute it');
reset role;

-- deleting the user or the tenant deletes the rows
delete from public.tenant_members where tenant_id = pg_temp.t('B');
delete from public.tenants where id = pg_temp.t('B');
select is((select count(*)::int from private.manage_sessions where tenant_id = pg_temp.t('B')), 0, 'deleting a tenant deletes its sessions');
delete from auth.users where id = pg_temp.u('oa');
select is((select count(*)::int from private.manage_sessions where user_id = pg_temp.u('oa')), 0, 'deleting a user deletes theirs');

select * from finish();
rollback;
