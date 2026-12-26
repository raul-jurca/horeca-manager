-- Spec 006 (manage), part 006a, task A1: staff. Turned-off members (is_member / has_role follow), staff invites by role
-- and plan, max_staff with its lock, the Q-Z rules, MG007, the demo guards and the demo reset.
--
-- try(sql) runs a statement as the current persona and returns 'ok' or 'SQLSTATE/message/detail', so one assertion
-- checks the code, the message and the detail. A refused call rolls its own effects back (a sub-transaction).
begin;
select no_plan();

-- ================================================================== fixtures (as postgres)
create temp table ids (k text primary key, id uuid not null);
grant select on ids to public;
-- users: 17110000-...-00000000NNNN, tenants: 17000000-...-00000000NNNN
insert into ids
select k, ('17110000-0000-0000-0000-' || lpad((row_number() over (order by k))::text, 12, '0'))::uuid
from unnest(array[
  'oa1', 'oa2', 'ma1', 'ma2', 'ha', 'wa', 'wa2', 'ob', 'mb', 'wb', 'os', 'ms',
  'om1', 'mm1', 'om2', 'mm2', 'nu2a', 'nu2b', 'om3', 'mm3', 'off3', 'om4', 'mm4', 'nu4', 'om5', 'wm5', 'nuh',
  'dm', 'dw', 'nuw', 'num', 'nuhost', 'nuoff', 'stranger']) as k;
insert into ids
select 't_' || k, ('17000000-0000-0000-0000-' || lpad((row_number() over (order by k))::text, 12, '0'))::uuid
from unnest(array['A', 'B', 'S', 'M1', 'M2', 'M3', 'M4', 'M5', 'D']) as k;
create function pg_temp.u(p_k text) returns uuid language sql stable as $$ select id from ids where k = p_k $$;
create function pg_temp.t(p_k text) returns uuid language sql stable as $$ select id from ids where k = 't_' || p_k $$;

insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at)
select i.id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', i.k || '@st.local', now()
from ids i where i.k !~ '^t_';
-- accept_invite needs a password on the account (IV009)
update auth.users set encrypted_password = extensions.crypt('Right-pass-1', extensions.gen_salt('bf')) where email like '%@st.local';

insert into public.tenants (id, slug, name, plan_code, is_demo) values
  (pg_temp.t('A'), 'st-a', 'St A', 'full', false),
  (pg_temp.t('B'), 'st-b', 'St B', 'full', false),
  (pg_temp.t('S'), 'st-s', 'St S', 'service', false),
  (pg_temp.t('M1'), 'st-m1', 'St M1', 'menu', false),
  (pg_temp.t('M2'), 'st-m2', 'St M2', 'menu', false),
  (pg_temp.t('M3'), 'st-m3', 'St M3', 'menu', false),
  (pg_temp.t('M4'), 'st-m4', 'St M4', 'menu', false),
  (pg_temp.t('M5'), 'st-m5', 'St M5', 'menu', false),
  (pg_temp.t('D'), 'st-demo', 'St Demo', 'full', true);
insert into public.tenant_members (tenant_id, user_id, role, display_name, active) values
  (pg_temp.t('A'), pg_temp.u('oa1'), 'owner', 'Olga One', true),
  (pg_temp.t('A'), pg_temp.u('oa2'), 'owner', 'Otto Two', true),
  (pg_temp.t('A'), pg_temp.u('ma1'), 'manager', 'Mara One', true),
  (pg_temp.t('A'), pg_temp.u('ma2'), 'manager', 'Mark Two', true),
  (pg_temp.t('A'), pg_temp.u('ha'), 'host', 'Hana Host', true),
  (pg_temp.t('A'), pg_temp.u('wa'), 'waiter', 'Wanda Waiter', true),
  (pg_temp.t('A'), pg_temp.u('wa2'), 'waiter', 'Walt Waiter', true),
  (pg_temp.t('B'), pg_temp.u('ob'), 'owner', 'Bea Owner', true),
  (pg_temp.t('B'), pg_temp.u('mb'), 'manager', 'Ben Manager', true),
  (pg_temp.t('B'), pg_temp.u('wb'), 'waiter', 'Bo Waiter', true),
  (pg_temp.t('S'), pg_temp.u('os'), 'owner', 'Sam Owner', true),
  (pg_temp.t('S'), pg_temp.u('ms'), 'manager', 'Sue Manager', true),
  (pg_temp.t('M1'), pg_temp.u('om1'), 'owner', 'Mo One', true),
  (pg_temp.t('M1'), pg_temp.u('mm1'), 'manager', 'Mia One', true),
  (pg_temp.t('M2'), pg_temp.u('om2'), 'owner', 'Mo Two', true),
  (pg_temp.t('M2'), pg_temp.u('mm2'), 'manager', 'Mia Two', true),
  (pg_temp.t('M3'), pg_temp.u('om3'), 'owner', 'Mo Three', true),
  (pg_temp.t('M3'), pg_temp.u('mm3'), 'manager', 'Mia Three', true),
  (pg_temp.t('M3'), pg_temp.u('off3'), 'host', 'Off Three', false),
  (pg_temp.t('M4'), pg_temp.u('om4'), 'owner', 'Mo Four', true),
  (pg_temp.t('M4'), pg_temp.u('mm4'), 'manager', 'Mia Four', true),
  (pg_temp.t('M5'), pg_temp.u('om5'), 'owner', 'Mo Five', true),
  (pg_temp.t('M5'), pg_temp.u('wm5'), 'waiter', 'Wim Five', true),
  (pg_temp.t('D'), pg_temp.u('dm'), 'manager', 'Demo Manager', true),
  (pg_temp.t('D'), pg_temp.u('dw'), 'waiter', 'Demo Waiter', true);
-- open invites (sent now, +7 days)
insert into public.tenant_invites (id, tenant_id, email, role, sent_at, expires_at) values
  ('17aa0000-0000-0000-0000-000000000001', pg_temp.t('M2'), 'nu2a@st.local', 'manager', now(), now() + interval '7 days'),
  ('17aa0000-0000-0000-0000-000000000002', pg_temp.t('M2'), 'nu2b@st.local', 'manager', now(), now() + interval '7 days'),
  ('17aa0000-0000-0000-0000-000000000003', pg_temp.t('M4'), 'nu4@st.local', 'manager', now(), now() + interval '7 days');

-- an area, a table and a waiter's order on tenant A (turned-off tests)
insert into public.areas (id, tenant_id, name) values ('17ee0000-0000-0000-0000-000000000001', pg_temp.t('A'), 'Hall');
insert into public.dining_tables (id, tenant_id, area_id, label, seats) values
  ('17dd0000-0000-0000-0000-000000000001', pg_temp.t('A'), '17ee0000-0000-0000-0000-000000000001', 'T1', 4),
  ('17dd0000-0000-0000-0000-000000000002', pg_temp.t('A'), '17ee0000-0000-0000-0000-000000000001', 'T2', 4);
insert into public.orders (id, tenant_id, table_id, guest_count, opened_by) values
  ('17bb0000-0000-0000-0000-000000000001', pg_temp.t('A'), '17dd0000-0000-0000-0000-000000000002', 2, pg_temp.u('wa'));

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
create function pg_temp.mid(p_t text, p_u text) returns uuid language sql security definer as
  $$ select id from public.tenant_members where tenant_id = pg_temp.t(p_t) and user_id = pg_temp.u(p_u) $$;
create function pg_temp.role_of(p_t text, p_u text) returns text language sql security definer as
  $$ select role::text from public.tenant_members where tenant_id = pg_temp.t(p_t) and user_id = pg_temp.u(p_u) $$;
create function pg_temp.active_of(p_t text, p_u text) returns boolean language sql security definer as
  $$ select active from public.tenant_members where tenant_id = pg_temp.t(p_t) and user_id = pg_temp.u(p_u) $$;
create function pg_temp.name_of(p_t text, p_u text) returns text language sql security definer as
  $$ select display_name from public.tenant_members where tenant_id = pg_temp.t(p_t) and user_id = pg_temp.u(p_u) $$;
create function pg_temp.members(p_t text) returns int language sql security definer as
  $$ select count(*)::int from public.tenant_members where tenant_id = pg_temp.t(p_t) $$;
create function pg_temp.invite_id(p_t text, p_email text) returns uuid language sql security definer as
  $$ select id from public.tenant_invites where tenant_id = pg_temp.t(p_t) and email = p_email order by created_at desc limit 1 $$;
create function pg_temp.invite_state(p_id uuid) returns text language sql security definer as
  $$ select case when accepted_at is not null then 'accepted' when revoked_at is not null then 'revoked' else 'open' end
     from public.tenant_invites where id = p_id $$;
create function pg_temp.audits(p_action text, p_t text) returns int language sql security definer as
  $$ select count(*)::int from private.admin_audit where action = p_action and tenant_id = pg_temp.t(p_t) $$;
-- is the per-tenant staff advisory lock held by this session?
create function pg_temp.lock_held(p_t text) returns boolean language sql security definer as $$
  select exists (select 1 from pg_locks l
    where l.locktype = 'advisory' and l.pid = pg_backend_pid() and l.objsubid = 1
      and ((l.classid::bigint << 32) | l.objid::bigint) = hashtextextended('staff:' || pg_temp.t(p_t)::text, 0))
$$;

-- ================================================================== grants and shape
select is(
  (select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace
   and (p.proname like 'manage\_%' or p.proname in ('touch_member_seen', 'my_membership_off'))),
  43, 'forty-three manage_* functions (ten of 006a, ten of 006b, get_profile, set_item_featured, the five session ones of #167, the two of 006e, the nine of 006c, and manage_activity_feed, manage_order_timeline and manage_activity_actors of 006f, and manage_table_codes and manage_replace_table_code of 008a), touch_member_seen and my_membership_off (no overloads)');
select is(
  (select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace
   and (p.proname like 'manage\_%' or p.proname in ('touch_member_seen', 'my_membership_off'))
   and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('public', p.oid, 'execute'))),
  0, 'none of them is executable by anon or public');
select ok(
  (select bool_and(has_function_privilege('authenticated', p.oid, 'execute')) from pg_proc p where p.pronamespace = 'public'::regnamespace
   and (p.proname like 'manage\_%' or p.proname in ('touch_member_seen', 'my_membership_off'))),
  'all of them are executable by authenticated');
select ok(
  (select bool_and(p.prosecdef and p.proconfig @> array['search_path=""']) from pg_proc p where p.pronamespace = 'public'::regnamespace
   and (p.proname like 'manage\_%' or p.proname in ('touch_member_seen', 'my_membership_off', 'accept_invite'))),
  'all of them, and accept_invite, are security definer with search_path ''''');
select is(
  (select count(*)::int from pg_proc p where p.pronamespace = 'private'::regnamespace
   and p.proname in ('manage_raise', 'manage_require', 'staff_lock', 'staff_count', 'staff_active_members', 'staff_open_invites',
                     'staff_target', 'staff_plan_fit', 'staff_audit', 'staff_invite_of', 'staff_can_manage', 'role_plan_feature',
                     'valid_member_name')
   and (has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('anon', p.oid, 'execute'))),
  0, 'the private staff helpers are not callable by clients');
select is(pg_temp.try($$select private.staff_lock(pg_temp.t('A'))$$), 'ok', 'postgres may call a helper (control)');
select ok(
  (select bool_and(not has_table_privilege('authenticated', 'public.tenant_members', p) and not has_table_privilege('anon', 'public.tenant_members', p))
   from unnest(array['insert', 'update', 'delete']) p),
  'tenant_members: no client insert, update or delete grant');
select ok(not has_table_privilege('authenticated', 'public.tenant_invites', 'select')
  and not has_table_privilege('anon', 'public.tenant_invites', 'select'), 'tenant_invites: no client grant at all');
select is((select column_default from information_schema.columns where table_schema = 'public' and table_name = 'tenant_members' and column_name = 'active'),
  'true', 'tenant_members.active defaults to true');
select ok((select is_nullable = 'YES' from information_schema.columns where table_schema = 'public' and table_name = 'tenant_members' and column_name = 'last_seen_at'),
  'tenant_members.last_seen_at is nullable');
select ok(not (select is_nullable = 'YES' from information_schema.columns where table_schema = 'public' and table_name = 'tenant_members' and column_name = 'active'),
  'tenant_members.active is not null');

-- ================================================================== the staff lock is taken, before the count
-- Three fresh tenants (the lock is per tenant and per transaction), each used for the first time here.
select is(
  (select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace
   and p.proname in ('manage_invite_staff', 'manage_resend_invite', 'manage_set_member_active', 'accept_invite')
   and pg_get_functiondef(p.oid) ~ 'staff_lock\(.*staff_count\('),
  4, 'invite, resend, turn-on and accept call staff_lock before staff_count (function text)');
select is(
  (select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace
   and p.proname in ('manage_revoke_invite', 'manage_set_member_role', 'manage_remove_member', 'manage_set_member_name')
   and pg_get_functiondef(p.oid) ~ 'staff_lock\('),
  4, 'the other staff writers take the lock too (the last-owner rule cannot be raced)');
select ok(not pg_temp.lock_held('M1'), 'M1: the lock is not held yet');
select pg_temp.as_user('om1');
select is(pg_temp.try($$select * from public.manage_invite_staff(pg_temp.t('M1'), 'Lock1@St.Local', 'manager')$$), 'ok', 'M1: an owner invites a manager (count 2 + 1 = 3 of 3)');
select ok(pg_temp.lock_held('M1'), 'M1: manage_invite_staff holds the staff advisory lock');

select ok(not pg_temp.lock_held('M3'), 'M3: the lock is not held yet');
select pg_temp.as_user('om3');
select is(pg_temp.try(format($$select * from public.manage_set_member_active(pg_temp.t('M3'), %L, true)$$, pg_temp.mid('M3', 'off3'))), 'ok',
  'M3: turn on a turned-off member (count 2 + 1 = 3 of 3)');
select ok(pg_temp.lock_held('M3'), 'M3: manage_set_member_active holds the staff advisory lock');
select ok(pg_temp.active_of('M3', 'off3'), 'M3: the member is on');

select ok(not pg_temp.lock_held('M4'), 'M4: the lock is not held yet');
select pg_temp.as_user('nu4');
select is(pg_temp.try($$select * from public.accept_invite('17aa0000-0000-0000-0000-000000000003', 'Nina Four')$$), 'ok',
  'M4: accept (count without this invite 2 + 1 = 3 of 3)');
select ok(pg_temp.lock_held('M4'), 'M4: accept_invite holds the staff advisory lock');
select is(pg_temp.role_of('M4', 'nu4'), 'manager', 'M4: the member got the role of the invite (manager), not owner');
select is(pg_temp.invite_state('17aa0000-0000-0000-0000-000000000003'), 'accepted', 'M4: the invite is accepted');
reset role;

-- ================================================================== max_staff (PL002) on Menu (3)
-- invite: M1 now holds owner, manager and an open invite
select pg_temp.as_user('om1');
select is(pg_temp.try($$select * from public.manage_invite_staff(pg_temp.t('M1'), 'over@st.local', 'manager')$$), 'PL002/limit_reached/max_staff',
  'M1: an invite past max_staff is refused (PL002, detail max_staff)');
select is(pg_temp.try(format($$select * from public.manage_resend_invite(pg_temp.t('M1'), %L)$$, pg_temp.invite_id('M1', 'lock1@st.local'))), 'ok',
  'M1: resending an open invite takes no new seat');
select is(pg_temp.try(format($$select public.manage_revoke_invite(pg_temp.t('M1'), %L)$$, pg_temp.invite_id('M1', 'lock1@st.local'))), 'ok', 'M1: revoke the open invite');
select is(pg_temp.try($$select * from public.manage_invite_staff(pg_temp.t('M1'), 'again@st.local', 'manager')$$), 'ok', 'M1: a revoked invite frees its seat');
reset role;
-- an expired invite does not count: expire it, a new invite fits again after the next one is closed
update public.tenant_invites set expires_at = now() - interval '1 day', sent_at = now() - interval '8 days'
where tenant_id = pg_temp.t('M1') and email = 'again@st.local';
select pg_temp.as_user('om1');
select is(pg_temp.try($$select * from public.manage_invite_staff(pg_temp.t('M1'), 'fits@st.local', 'manager')$$), 'ok', 'M1: an expired invite no longer holds a seat');
select is(pg_temp.try(format($$select * from public.manage_resend_invite(pg_temp.t('M1'), %L)$$, pg_temp.invite_id('M1', 'again@st.local'))), 'PL002/limit_reached/max_staff',
  'M1: resending an expired invite takes a seat again, so it is refused at the limit');
reset role;

-- accept: M2 holds owner, manager and two open invites (count 4): over the limit
select pg_temp.as_user('nu2a');
select is(pg_temp.try($$select * from public.accept_invite('17aa0000-0000-0000-0000-000000000001', 'Nina Two')$$), 'PL002/limit_reached/max_staff',
  'M2: accept refused when (count without this invite) + 1 > max_staff');
select is(pg_temp.members('M2'), 2, 'M2: no member was added');
select is(pg_temp.invite_state('17aa0000-0000-0000-0000-000000000001'), 'open', 'M2: the invite is still open');
reset role;
update public.tenant_invites set revoked_at = now() where id = '17aa0000-0000-0000-0000-000000000002';
select pg_temp.as_user('nu2a');
select is(pg_temp.try($$select * from public.accept_invite('17aa0000-0000-0000-0000-000000000001', 'Nina Two')$$), 'ok',
  'M2: with one invite less the same accept fits (2 + 1 = 3)');
reset role;

-- turn-on: M3 now has 3 active; one more inactive member
insert into public.tenant_members (tenant_id, user_id, role, display_name, active) values
  (pg_temp.t('M3'), pg_temp.u('stranger'), 'waiter', 'Stan Stranger', false);
select pg_temp.as_user('om3');
select is(pg_temp.try(format($$select * from public.manage_set_member_active(pg_temp.t('M3'), %L, true)$$, pg_temp.mid('M3', 'stranger'))), 'PL002/limit_reached/max_staff',
  'M3: turning a member on past max_staff is refused like an invite');
select ok(not pg_temp.active_of('M3', 'stranger'), 'M3: the member stays off');
select is(pg_temp.try(format($$select * from public.manage_set_member_active(pg_temp.t('M3'), %L, false)$$, pg_temp.mid('M3', 'off3'))), 'ok', 'M3: turn one off');
select is(pg_temp.try(format($$select * from public.manage_set_member_active(pg_temp.t('M3'), %L, true)$$, pg_temp.mid('M3', 'stranger'))), 'ok',
  'M3: turned-off members do not count toward max_staff, so the other one can be turned on');
reset role;

-- ================================================================== roles offered fit the plan (PL001)
select pg_temp.as_user('om5');
select is(pg_temp.try(format($$select * from public.manage_set_member_role(pg_temp.t('M5'), %L, 'host')$$, pg_temp.mid('M5', 'wm5'))), 'PL001/feature_not_in_plan/pos',
  'Menu: changing a role to host (needs pos) is PL001');
select is(pg_temp.try(format($$select * from public.manage_set_member_role(pg_temp.t('M5'), %L, 'manager')$$, pg_temp.mid('M5', 'wm5'))), 'ok',
  'Menu: manager is offered');
select is(pg_temp.try($$select * from public.manage_invite_staff(pg_temp.t('M5'), 'h5@st.local', 'host')$$), 'PL001/feature_not_in_plan/pos', 'Menu: inviting a host is PL001');
select is(pg_temp.try($$select * from public.manage_invite_staff(pg_temp.t('M5'), 'w5@st.local', 'waiter')$$), 'PL001/feature_not_in_plan/pos', 'Menu: inviting a waiter is PL001');
select is(pg_temp.try($$select * from public.manage_invite_staff(pg_temp.t('M5'), 'm5@st.local', 'manager')$$), 'ok', 'Menu: inviting a manager works');
select is((select invitable_roles from public.manage_staff_summary(pg_temp.t('M5'))), array['manager'], 'Menu: the roles offered are manager only (owner caller)');
reset role;
-- accept re-checks the plan: an invite for a role the plan cannot open (plan downgraded after the invite)
insert into public.tenant_invites (id, tenant_id, email, role, sent_at, expires_at) values
  ('17aa0000-0000-0000-0000-000000000009', pg_temp.t('M1'), 'nuh@st.local', 'host', now(), now() + interval '7 days');
update public.tenant_invites set revoked_at = now() where tenant_id = pg_temp.t('M1') and revoked_at is null and email <> 'nuh@st.local';
select pg_temp.as_user('nuh');
select is(pg_temp.try($$select * from public.accept_invite('17aa0000-0000-0000-0000-000000000009', 'Nuh')$$), 'PL001/feature_not_in_plan/pos', 'Menu: accepting a host invite is PL001 too');
reset role;

select pg_temp.as_user('os');
select is((select invitable_roles from public.manage_staff_summary(pg_temp.t('S'))), array['manager', 'host', 'waiter', 'kitchen'], 'Service: manager, host, waiter and kitchen are offered to an owner');
select is(pg_temp.try($$select * from public.manage_invite_staff(pg_temp.t('S'), 'sh@st.local', 'host')$$), 'ok', 'Service: inviting a host works');
select is(pg_temp.try($$select * from public.manage_invite_staff(pg_temp.t('S'), 'sw@st.local', 'waiter')$$), 'ok', 'Service: inviting a waiter works');
reset role;
select pg_temp.as_user('ms');
select is((select invitable_roles from public.manage_staff_summary(pg_temp.t('S'))), array['host', 'waiter', 'kitchen'], 'a manager is offered host, waiter and kitchen only');
reset role;

-- the gate also checks the feature menu_admin first
delete from public.plan_features where plan_code = 'menu' and feature = 'menu_admin';
select pg_temp.as_user('om5');
select is(pg_temp.try($$select * from public.manage_list_staff(pg_temp.t('M5'))$$), 'PL001/feature_not_in_plan/menu_admin', 'a plan without menu_admin: PL001 on the staff list');
select is(pg_temp.try($$select * from public.manage_invite_staff(pg_temp.t('M5'), 'nf@st.local', 'manager')$$), 'PL001/feature_not_in_plan/menu_admin', 'and on an invite');
reset role;

-- ================================================================== isolation and roles
-- B's owner and manager, and A's host and waiter, anon: refused on every function. 42501 for all.
create function pg_temp.all_calls(p_tenant text) returns text[] language sql as $$
  select array[
    format($q$select * from public.manage_staff_summary(%L)$q$, pg_temp.t(p_tenant)),
    format($q$select * from public.manage_list_staff(%L)$q$, pg_temp.t(p_tenant)),
    format($q$select * from public.manage_list_staff_invites(%L)$q$, pg_temp.t(p_tenant)),
    format($q$select * from public.manage_invite_staff(%L, 'iso@st.local', 'host')$q$, pg_temp.t(p_tenant)),
    format($q$select * from public.manage_resend_invite(%L, %L)$q$, pg_temp.t(p_tenant), '17aa0000-0000-0000-0000-000000000003'),
    format($q$select public.manage_revoke_invite(%L, %L)$q$, pg_temp.t(p_tenant), '17aa0000-0000-0000-0000-000000000003'),
    format($q$select * from public.manage_set_member_role(%L, %L, 'host')$q$, pg_temp.t(p_tenant), pg_temp.mid('A', 'wa')),
    format($q$select * from public.manage_set_member_active(%L, %L, false)$q$, pg_temp.t(p_tenant), pg_temp.mid('A', 'wa')),
    format($q$select public.manage_remove_member(%L, %L)$q$, pg_temp.t(p_tenant), pg_temp.mid('A', 'wa')),
    format($q$select * from public.manage_set_member_name(%L, %L, 'Hacked')$q$, pg_temp.t(p_tenant), pg_temp.mid('A', 'wa'))
  ]
$$;
create function pg_temp.refused_everywhere(p_tenant text) returns int language plpgsql as $$
declare q text; n int := 0;
begin
  foreach q in array pg_temp.all_calls(p_tenant) loop
    if left(pg_temp.try(q), 5) = '42501' then n := n + 1; end if;
  end loop;
  return n;
end $$;

select pg_temp.as_user('ob');
select is(pg_temp.refused_everywhere('A'), 10, 'owner of B: all 10 functions refuse tenant A (42501)');
reset role;
select pg_temp.as_user('mb');
select is(pg_temp.refused_everywhere('A'), 10, 'manager of B: all 10 refuse tenant A');
reset role;
select pg_temp.as_user('ha');
select is(pg_temp.refused_everywhere('A'), 10, 'host of A: all 10 refuse their own tenant');
reset role;
select pg_temp.as_user('wa');
select is(pg_temp.refused_everywhere('A'), 10, 'waiter of A: all 10 refuse their own tenant');
reset role;
select pg_temp.as_anon();
select is(pg_temp.refused_everywhere('A'), 10, 'anon: all 10 are refused (no execute grant)');
select is(left(pg_temp.try($$select public.touch_member_seen(pg_temp.t('A'))$$), 5), '42501', 'anon: touch_member_seen is refused');
select is(left(pg_temp.try($$select public.my_membership_off(pg_temp.t('A'))$$), 5), '42501', 'anon: my_membership_off is refused');
reset role;
-- a null tenant id is refused like a stranger
select pg_temp.as_user('oa1');
select is(pg_temp.try($$select * from public.manage_list_staff(null)$$), '42501/forbidden/', 'a null tenant id is 42501');
reset role;

-- tenant B's owner acting on A's member ids through B's own tenant id: not found, never a write
select pg_temp.as_user('ob');
select is(pg_temp.try(format($$select * from public.manage_set_member_role(pg_temp.t('B'), %L, 'host')$$, pg_temp.mid('A', 'wa'))), 'MG010/not_found/', 'B''s owner cannot reach A''s member through B''s tenant id');
select is(pg_temp.try(format($$select public.manage_remove_member(pg_temp.t('B'), %L)$$, pg_temp.mid('A', 'wa'))), 'MG010/not_found/', 'nor remove it');
select is(pg_temp.try($$select public.manage_revoke_invite(pg_temp.t('B'), '17aa0000-0000-0000-0000-000000000003')$$), 'MG010/not_found/', 'nor revoke an invite of another tenant');
select is(pg_temp.try($$select * from public.manage_resend_invite(pg_temp.t('B'), '17aa0000-0000-0000-0000-000000000003')$$), 'MG010/not_found/', 'nor resend it');
select is((select count(*)::int from public.manage_list_staff(pg_temp.t('B'))), 3, 'B''s owner lists B''s own three members');
select is((select count(*)::int from public.tenant_members where tenant_id = pg_temp.t('A')), 0, 'B''s owner reads none of A''s member rows (RLS)');
select is(pg_temp.try($$update public.tenant_members set active = false$$), '42501/permission denied for table tenant_members/',
  'a direct update of tenant_members is refused (no grant)');
select is(pg_temp.try($$select * from public.tenant_invites$$), '42501/permission denied for table tenant_invites/', 'a direct read of tenant_invites is refused');
reset role;
select is(pg_temp.members('A'), 7, 'tenant A still has its 7 members');
select is(pg_temp.role_of('A', 'wa'), 'waiter', 'and nothing about A changed');

-- an owner and a manager of A read the list and the summary
select pg_temp.as_user('oa1');
select is((select count(*)::int from public.manage_list_staff(pg_temp.t('A'))), 7, 'owner of A lists the 7 members');
select ok((select bool_and(email is not null and email like '%@st.local') from public.manage_list_staff(pg_temp.t('A'))), 'with their email');
select is((select count(*)::int from public.manage_list_staff(pg_temp.t('A')) where is_self), 1, 'and exactly one is_self row');
select is((select max_staff from public.manage_staff_summary(pg_temp.t('A'))), null, 'Full: max_staff is null (unlimited)');
reset role;
select pg_temp.as_user('ma1');
select is((select count(*)::int from public.manage_list_staff(pg_temp.t('A'))), 7, 'a manager of A lists the members too');
select is((select active_members from public.manage_staff_summary(pg_temp.t('A'))), 7, 'summary: 7 active members');
reset role;

-- ================================================================== Q-Z: invites
select pg_temp.as_user('ma1');
select is(pg_temp.try($$select * from public.manage_invite_staff(pg_temp.t('A'), 'q1@st.local', 'manager')$$), '42501/forbidden/role_rule', 'a manager cannot invite a manager');
select is(pg_temp.try($$select * from public.manage_invite_staff(pg_temp.t('A'), 'q1@st.local', 'owner')$$), '42501/forbidden/owner_invite', 'nobody invites an owner here');
select is(pg_temp.try($$select * from public.manage_invite_staff(pg_temp.t('A'), 'q1@st.local', 'admin')$$), '22023/invalid_input/role', 'an unknown role is invalid input');
select is(pg_temp.try($$select * from public.manage_invite_staff(pg_temp.t('A'), 'q1@st.local', null)$$), '22023/invalid_input/role', 'a null role too');
select is(pg_temp.try($$select * from public.manage_invite_staff(pg_temp.t('A'), 'not an email', 'host')$$), '22023/invalid_input/email', 'a bad email is invalid input');
select is(pg_temp.try($$select * from public.manage_invite_staff(pg_temp.t('A'), 'q2@st.local', 'host')$$), 'ok', 'a manager invites a host');
select is(pg_temp.try($$select * from public.manage_invite_staff(pg_temp.t('A'), 'q2b@st.local', 'waiter')$$), 'ok', 'and a waiter');
select is(pg_temp.try($$select * from public.manage_invite_staff(pg_temp.t('A'), 'q2@st.local', 'host')$$), 'MG011/invite_exists/', 'a second open invite for the same email is MG011');
select is(pg_temp.try($$select * from public.manage_invite_staff(pg_temp.t('A'), 'WA@st.local', 'host')$$), '22023/invalid_input/already_member', 'inviting a member''s email is refused');
select is(pg_temp.try(format($$select public.manage_revoke_invite(pg_temp.t('A'), %L)$$, pg_temp.invite_id('A', 'q2b@st.local'))), 'ok', 'a manager revokes a waiter invite');
reset role;
select pg_temp.as_user('oa1');
select is(pg_temp.try($$select * from public.manage_invite_staff(pg_temp.t('A'), 'q3@st.local', 'manager')$$), 'ok', 'an owner invites a manager');
reset role;
select pg_temp.as_user('ma1');
select is(pg_temp.try(format($$select public.manage_revoke_invite(pg_temp.t('A'), %L)$$, pg_temp.invite_id('A', 'q3@st.local'))), '42501/forbidden/role_rule', 'a manager cannot revoke a manager invite');
select is(pg_temp.try(format($$select * from public.manage_resend_invite(pg_temp.t('A'), %L)$$, pg_temp.invite_id('A', 'q3@st.local'))), '42501/forbidden/role_rule', 'nor resend it');
reset role;
select pg_temp.as_user('oa1');
select is(pg_temp.try(format($$select public.manage_revoke_invite(pg_temp.t('A'), %L)$$, pg_temp.invite_id('A', 'q3@st.local'))), 'ok', 'an owner can');
select is(pg_temp.try(format($$select public.manage_revoke_invite(pg_temp.t('A'), %L)$$, pg_temp.invite_id('A', 'q3@st.local'))), 'MG012/invite_not_open/', 'revoking twice is MG012');
select is(pg_temp.try(format($$select * from public.manage_resend_invite(pg_temp.t('A'), %L)$$, pg_temp.invite_id('A', 'q3@st.local'))), 'MG012/invite_not_open/', 'resending a revoked invite is MG012');
select is(pg_temp.try($$select public.manage_revoke_invite(pg_temp.t('A'), gen_random_uuid())$$), 'MG010/not_found/', 'an unknown invite is MG010');
select is(pg_temp.try($$select public.manage_revoke_invite(pg_temp.t('A'), null)$$), '22023/invalid_input/invite_id', 'a null invite id is invalid input');
-- the returned row: what the server needs to send the email
select is((select email from public.manage_invite_staff(pg_temp.t('A'), ' Ret.Urn@St.Local ', 'waiter')), 'ret.urn@st.local', 'the email is trimmed and lower-cased');
select is((select count(*)::int from public.manage_invite_staff(pg_temp.t('A'), 'ret2@st.local', 'host')
           where role = 'host' and tenant_slug = 'st-a' and tenant_name = 'St A' and sent_at is not null
             and expires_at between now() + interval '6 days 23 hours' and now() + interval '7 days 1 hour'), 1,
  'the result carries role, tenant slug and name, sent_at and a 7-day expiry');
select is((select count(*)::int from public.manage_list_staff_invites(pg_temp.t('A'))), 3, 'the invite list holds the 3 open invites (q2, ret.urn, ret2), not the revoked ones');
select ok((select bool_and(state = 'open_sent') from public.manage_list_staff_invites(pg_temp.t('A'))), 'all of them sent');
reset role;

-- re-inviting an email whose invite expired closes the old one
update public.tenant_invites set expires_at = now() - interval '1 day', sent_at = now() - interval '8 days'
where tenant_id = pg_temp.t('A') and email = 'q2@st.local';
select pg_temp.as_user('oa1');
select is((select state from public.manage_list_staff_invites(pg_temp.t('A')) where email = 'q2@st.local'), 'expired', 'an expired open invite is listed as expired');
select is(pg_temp.try($$select * from public.manage_invite_staff(pg_temp.t('A'), 'q2@st.local', 'host')$$), 'ok', 're-inviting an expired invite works');
reset role;
select is((select count(*)::int from public.tenant_invites where tenant_id = pg_temp.t('A') and email = 'q2@st.local'), 2, 'the old invite is kept (closed) and a new one exists');
select is((select count(*)::int from public.tenant_invites where tenant_id = pg_temp.t('A') and email = 'q2@st.local' and revoked_at is null), 1, 'exactly one of them is open');

-- resend: at most 5 sends an hour (the creation is the first)
select pg_temp.as_user('oa1');
select is(pg_temp.try($$select * from public.manage_invite_staff(pg_temp.t('A'), 'rate@st.local', 'waiter')$$), 'ok', 'rate: the invite (send 1)');
select is(
  (select string_agg(pg_temp.try(format($$select * from public.manage_resend_invite(pg_temp.t('A'), %L)$$, pg_temp.invite_id('A', 'rate@st.local'))), ',')
   from generate_series(1, 5)),
  'ok,ok,ok,ok,MG013/invite_rate_limited/', 'rate: four resends work, the fifth is MG013 (5 sends in an hour)');
reset role;

-- ================================================================== Q-Z: members
select pg_temp.as_user('ma1');
select is(pg_temp.try(format($$select * from public.manage_set_member_role(pg_temp.t('A'), %L, 'host')$$, pg_temp.mid('A', 'wa2'))), 'ok', 'a manager changes a waiter to host');
select is(pg_temp.role_of('A', 'wa2'), 'host', 'and it took');
select is(pg_temp.try(format($$select * from public.manage_set_member_role(pg_temp.t('A'), %L, 'waiter')$$, pg_temp.mid('A', 'wa2'))), 'ok', 'and back');
select is(pg_temp.try(format($$select * from public.manage_set_member_role(pg_temp.t('A'), %L, 'manager')$$, pg_temp.mid('A', 'wa'))), '42501/forbidden/role_rule', 'a manager cannot make anyone a manager');
select is(pg_temp.try(format($$select * from public.manage_set_member_role(pg_temp.t('A'), %L, 'waiter')$$, pg_temp.mid('A', 'ma2'))), '42501/forbidden/role_rule', 'a manager cannot change another manager');
select is(pg_temp.try(format($$select * from public.manage_set_member_role(pg_temp.t('A'), %L, 'waiter')$$, pg_temp.mid('A', 'oa2'))), '42501/forbidden/role_rule', 'a manager cannot change an owner');
select is(pg_temp.try(format($$select * from public.manage_set_member_role(pg_temp.t('A'), %L, 'waiter')$$, pg_temp.mid('A', 'ma1'))), '42501/forbidden/self', 'nobody changes their own role (manager)');
select is(pg_temp.try(format($$select * from public.manage_set_member_active(pg_temp.t('A'), %L, false)$$, pg_temp.mid('A', 'ma1'))), '42501/forbidden/self', 'nor turns themselves off');
select is(pg_temp.try(format($$select public.manage_remove_member(pg_temp.t('A'), %L)$$, pg_temp.mid('A', 'ma1'))), '42501/forbidden/self', 'nor removes themselves');
select is(pg_temp.try(format($$select * from public.manage_set_member_active(pg_temp.t('A'), %L, false)$$, pg_temp.mid('A', 'ma2'))), '42501/forbidden/role_rule', 'a manager cannot turn off a manager');
select is(pg_temp.try(format($$select public.manage_remove_member(pg_temp.t('A'), %L)$$, pg_temp.mid('A', 'ma2'))), '42501/forbidden/role_rule', 'nor remove one');
select is(pg_temp.try(format($$select * from public.manage_set_member_name(pg_temp.t('A'), %L, 'Marcus')$$, pg_temp.mid('A', 'ma2'))), '42501/forbidden/role_rule', 'nor rename one');
select is(pg_temp.try(format($$select * from public.manage_set_member_role(pg_temp.t('A'), %L, 'owner')$$, pg_temp.mid('A', 'wa'))), '42501/forbidden/owner_role', 'nobody makes an owner here');
select is(pg_temp.try(format($$select * from public.manage_set_member_role(pg_temp.t('A'), %L, 'boss')$$, pg_temp.mid('A', 'wa'))), '22023/invalid_input/role', 'an unknown role is invalid input');
select is(pg_temp.try(format($$select * from public.manage_set_member_name(pg_temp.t('A'), %L, 'Mara Prime')$$, pg_temp.mid('A', 'ma1'))), 'ok', 'a manager may rename themselves');
select is(pg_temp.name_of('A', 'ma1'), 'Mara Prime', 'and it took');
select is(pg_temp.try(format($$select * from public.manage_set_member_name(pg_temp.t('A'), %L, '  Wanda W.  ')$$, pg_temp.mid('A', 'wa'))), 'ok', 'a manager renames a waiter');
select is(pg_temp.name_of('A', 'wa'), 'Wanda W.', 'the name is trimmed');
select is(pg_temp.try(format($$select * from public.manage_set_member_name(pg_temp.t('A'), %L, '   ')$$, pg_temp.mid('A', 'wa'))), '22023/invalid_input/name', 'a blank name is invalid');
select is(pg_temp.try(format($$select * from public.manage_set_member_name(pg_temp.t('A'), %L, %L)$$, pg_temp.mid('A', 'wa'), repeat('x', 61))), '22023/invalid_input/name', 'a 61-character name is invalid');
select is(pg_temp.try(format($$select * from public.manage_set_member_name(pg_temp.t('A'), %L, %L)$$, pg_temp.mid('A', 'wa'), repeat('x', 60))), 'ok', 'a 60-character name is fine');
select is(pg_temp.try(format($$select * from public.manage_set_member_name(pg_temp.t('A'), %L, %L)$$, pg_temp.mid('A', 'wa'), 'bad' || chr(8238) || 'name')), '22023/invalid_input/name', 'a bidirectional override character is refused');
select is(pg_temp.try(format($$select * from public.manage_set_member_name(pg_temp.t('A'), %L, %L)$$, pg_temp.mid('A', 'wa'), 'tab' || chr(9) || 'name')), '22023/invalid_input/name', 'and a control character');
select is(pg_temp.try($$select * from public.manage_set_member_name(pg_temp.t('A'), null, 'X')$$), '22023/invalid_input/member_id', 'a null member id is invalid input');
select is(pg_temp.try($$select * from public.manage_set_member_active(pg_temp.t('A'), gen_random_uuid(), true)$$), 'MG010/not_found/', 'an unknown member is MG010');
select is(pg_temp.try(format($$select * from public.manage_set_member_active(pg_temp.t('A'), %L, null)$$, pg_temp.mid('A', 'wa'))), '22023/invalid_input/active', 'a null active flag is invalid');
reset role;

select pg_temp.as_user('oa1');
select is(pg_temp.try(format($$select * from public.manage_set_member_role(pg_temp.t('A'), %L, 'host')$$, pg_temp.mid('A', 'ma2'))), 'ok', 'an owner changes a manager to host');
select is(pg_temp.try(format($$select * from public.manage_set_member_role(pg_temp.t('A'), %L, 'manager')$$, pg_temp.mid('A', 'ma2'))), 'ok', 'and back to manager');
select is(pg_temp.try(format($$select * from public.manage_set_member_role(pg_temp.t('A'), %L, 'manager')$$, pg_temp.mid('A', 'ha'))), 'ok', 'an owner makes a host a manager');
select is(pg_temp.try(format($$select * from public.manage_set_member_role(pg_temp.t('A'), %L, 'host')$$, pg_temp.mid('A', 'ha'))), 'ok', 'and back');
select is(pg_temp.try(format($$select * from public.manage_set_member_role(pg_temp.t('A'), %L, 'host')$$, pg_temp.mid('A', 'ha'))), 'ok', 'a no-op change is fine');
select is(pg_temp.try(format($$select * from public.manage_set_member_role(pg_temp.t('A'), %L, 'host')$$, pg_temp.mid('A', 'oa1'))), '42501/forbidden/self', 'an owner cannot change their own role either');
select is(pg_temp.try(format($$select * from public.manage_set_member_active(pg_temp.t('A'), %L, false)$$, pg_temp.mid('A', 'oa1'))), '42501/forbidden/self', 'nor turn themselves off (another owner exists)');
select is(pg_temp.try(format($$select public.manage_remove_member(pg_temp.t('A'), %L)$$, pg_temp.mid('A', 'oa1'))), '42501/forbidden/self', 'nor remove themselves');
select is(pg_temp.try(format($$select * from public.manage_set_member_name(pg_temp.t('A'), %L, 'Otto Prime')$$, pg_temp.mid('A', 'oa2'))), 'ok', 'an owner renames another owner');
reset role;

-- ================================================================== MG007: the last active owner
-- tenant S has one owner (os) and a manager (ms)
select pg_temp.as_user('os');
select is(pg_temp.try(format($$select * from public.manage_set_member_active(pg_temp.t('S'), %L, false)$$, pg_temp.mid('S', 'os'))), 'MG007/last_owner/', 'the only owner cannot turn themselves off (MG007)');
select is(pg_temp.try(format($$select public.manage_remove_member(pg_temp.t('S'), %L)$$, pg_temp.mid('S', 'os'))), 'MG007/last_owner/', 'nor remove themselves');
select is(pg_temp.try(format($$select * from public.manage_set_member_role(pg_temp.t('S'), %L, 'manager')$$, pg_temp.mid('S', 'os'))), 'MG007/last_owner/', 'nor demote themselves');
reset role;
select pg_temp.as_user('ms');
select is(pg_temp.try(format($$select * from public.manage_set_member_active(pg_temp.t('S'), %L, false)$$, pg_temp.mid('S', 'os'))), 'MG007/last_owner/', 'a manager turning off the only owner: MG007');
select is(pg_temp.try(format($$select public.manage_remove_member(pg_temp.t('S'), %L)$$, pg_temp.mid('S', 'os'))), 'MG007/last_owner/', 'removing the only owner: MG007');
select is(pg_temp.try(format($$select * from public.manage_set_member_role(pg_temp.t('S'), %L, 'waiter')$$, pg_temp.mid('S', 'os'))), 'MG007/last_owner/', 'changing the only owner: MG007');
reset role;
select is(pg_temp.role_of('S', 'os'), 'owner', 'the owner is untouched');
select ok(pg_temp.active_of('S', 'os'), 'and still active');
-- tenant A: two owners. oa1 turns oa2 off, so oa1 is the last ACTIVE owner
select pg_temp.as_user('oa1');
select is(pg_temp.try(format($$select * from public.manage_set_member_active(pg_temp.t('A'), %L, false)$$, pg_temp.mid('A', 'oa2'))), 'ok', 'with two owners, one can turn the other off');
reset role;
select pg_temp.as_user('ma1');
select is(pg_temp.try(format($$select * from public.manage_set_member_active(pg_temp.t('A'), %L, false)$$, pg_temp.mid('A', 'oa1'))), 'MG007/last_owner/', 'now the other one is the last ACTIVE owner: MG007 for a manager');
select is(pg_temp.try(format($$select public.manage_remove_member(pg_temp.t('A'), %L)$$, pg_temp.mid('A', 'oa1'))), 'MG007/last_owner/', 'and for a removal');
reset role;
select pg_temp.as_user('oa1');
select is(pg_temp.try(format($$select * from public.manage_set_member_active(pg_temp.t('A'), %L, false)$$, pg_temp.mid('A', 'oa1'))), 'MG007/last_owner/', 'and for themselves');
select is(pg_temp.try(format($$select public.manage_remove_member(pg_temp.t('A'), %L)$$, pg_temp.mid('A', 'oa2'))), 'ok', 'a turned-off owner can be removed (the active one stays)');
select is(pg_temp.members('A'), 6, 'A has 6 members');
reset role;
-- back to two owners for the rest
insert into public.tenant_members (tenant_id, user_id, role, display_name) values (pg_temp.t('A'), pg_temp.u('oa2'), 'owner', 'Otto Two');

-- ================================================================== turn off, turn on, remove: effects
-- a waiter with an open order, a turned-off waiter reads nothing and can do nothing
select pg_temp.as_user('wa2');
select is((select count(*)::int from public.orders where tenant_id = pg_temp.t('A')), 1, 'an active waiter reads A''s order');
select is((select count(*)::int from public.tenant_members where tenant_id = pg_temp.t('A')), 7, 'and A''s members');
select is(pg_temp.try($$select public.pos_open_order(pg_temp.t('A'), '17dd0000-0000-0000-0000-000000000001')$$), 'ok', 'and opens an order');
select ok((select count(*)::int from public.member_context(pg_temp.t('A'))) = 1, 'member_context gives their row');
select ok(not public.my_membership_off(pg_temp.t('A')), 'my_membership_off is false while active');
select set_config('realtime.topic', 'tenant:' || pg_temp.t('A')::text || ':orders', true);
select cmp_ok((select count(*)::int from realtime.messages where extension = 'broadcast'), '>', 0, 'an active waiter reads the :orders topic');
reset role;
select set_config('realtime.topic', '', true);

select pg_temp.as_user('ma1');
select is(pg_temp.try(format($$select * from public.manage_set_member_active(pg_temp.t('A'), %L, false)$$, pg_temp.mid('A', 'wa2'))), 'ok', 'a manager turns the waiter off');
select is(pg_temp.try(format($$select * from public.manage_set_member_active(pg_temp.t('A'), %L, false)$$, pg_temp.mid('A', 'wa2'))), 'ok', 'turning off twice is a no-op');
reset role;
select ok(not pg_temp.active_of('A', 'wa2'), 'the membership stays, turned off');
select is(pg_temp.role_of('A', 'wa2'), 'waiter', 'with its role');

select pg_temp.as_user('wa2');
select is((select count(*)::int from public.orders where tenant_id = pg_temp.t('A')), 0, 'a turned-off waiter reads 0 orders');
select is((select count(*)::int from public.tenant_members where tenant_id = pg_temp.t('A')), 0, 'reads no members (is_member is false)');
select is((select count(*)::int from public.dining_tables where tenant_id = pg_temp.t('A')), 0, 'reads no tables');
select is(pg_temp.try($$select public.pos_open_order(pg_temp.t('A'), '17dd0000-0000-0000-0000-000000000001')$$), '42501/forbidden/', 'pos_open_order: 42501');
select is(pg_temp.try($$select * from public.manage_list_staff(pg_temp.t('A'))$$), '42501/forbidden/', 'and every manage function: 42501');
select is((select count(*)::int from public.member_context(pg_temp.t('A'))), 0, 'member_context returns no row (the gate fails closed)');
select ok(public.my_membership_off(pg_temp.t('A')), 'my_membership_off tells the gate it is "off"');
select ok(not public.my_membership_off(pg_temp.t('B')), 'and is false for a tenant they never belonged to');
select is(pg_temp.try($$select public.touch_member_seen(pg_temp.t('A'))$$), 'ok', 'touch_member_seen does nothing and does not fail');
select set_config('realtime.topic', 'tenant:' || pg_temp.t('A')::text || ':orders', true);
select is((select count(*)::int from realtime.messages), 0, 'refused on the tenant:<id>:orders topic');
select set_config('realtime.topic', 'tenant:' || pg_temp.t('A')::text || ':plan', true);
select is((select count(*)::int from realtime.messages), 0, 'and on the :plan topic');
reset role;
select set_config('realtime.topic', '', true);
-- the same waiter is still active in nothing else and the account exists
select is((select count(*)::int from auth.users where id = pg_temp.u('wa2')), 1, 'the Auth account is untouched');

-- a turned-off manager loses the manage functions too
select pg_temp.as_user('oa1');
select is(pg_temp.try(format($$select * from public.manage_set_member_active(pg_temp.t('A'), %L, false)$$, pg_temp.mid('A', 'ma2'))), 'ok', 'an owner turns a manager off');
reset role;
select pg_temp.as_user('ma2');
select is(pg_temp.refused_everywhere('A'), 10, 'a turned-off manager: all 10 manage functions refuse');
select is((select count(*)::int from public.orders where tenant_id = pg_temp.t('A')), 0, 'and reads no orders');
reset role;
-- turn on: access returns
select pg_temp.as_user('oa1');
select is(pg_temp.try(format($$select * from public.manage_set_member_active(pg_temp.t('A'), %L, true)$$, pg_temp.mid('A', 'wa2'))), 'ok', 'turn the waiter on');
select is(pg_temp.try(format($$select * from public.manage_set_member_active(pg_temp.t('A'), %L, true)$$, pg_temp.mid('A', 'wa2'))), 'ok', 'turning on twice is a no-op');
select is(pg_temp.try(format($$select * from public.manage_set_member_active(pg_temp.t('A'), %L, true)$$, pg_temp.mid('A', 'ma2'))), 'ok', 'and the manager');
reset role;
select pg_temp.as_user('wa2');
select is((select count(*)::int from public.orders where tenant_id = pg_temp.t('A')), 2, 'turned on again: the waiter reads the orders');
select is((select count(*)::int from public.member_context(pg_temp.t('A'))), 1, 'member_context returns the row again');
reset role;
select pg_temp.as_user('ma2');
select is((select count(*)::int from public.manage_list_staff(pg_temp.t('A'))), 7, 'the manager lists the staff again');
reset role;

-- remove: the membership goes, the account and the history stay
select pg_temp.as_user('oa1');
select is(pg_temp.try(format($$select public.manage_remove_member(pg_temp.t('A'), %L)$$, pg_temp.mid('A', 'wa'))), 'ok', 'an owner removes the waiter who opened the order');
reset role;
select is(pg_temp.members('A'), 6, 'the membership is gone');
select is((select count(*)::int from auth.users where id = pg_temp.u('wa')), 1, 'the account stays');
select is((select opened_by from public.orders where id = '17bb0000-0000-0000-0000-000000000001'), pg_temp.u('wa'), 'and the order still names them');
select pg_temp.as_user('wa');
select is((select count(*)::int from public.orders), 0, 'a removed member reads nothing');
select is(public.my_membership_off(pg_temp.t('A')), false, 'and is not "off" (no membership any more)');
reset role;

-- ================================================================== accept_invite: role from the invite, no re-activation
insert into public.tenant_members (tenant_id, user_id, role, display_name, active) values
  (pg_temp.t('A'), pg_temp.u('nuoff'), 'waiter', 'Nora Off', false),
  (pg_temp.t('A'), pg_temp.u('nuw'), 'waiter', 'Nuw', true);
insert into public.tenant_invites (id, tenant_id, email, role, sent_at, expires_at) values
  ('17aa0000-0000-0000-0000-000000000011', pg_temp.t('A'), 'nuoff@st.local', 'waiter', now(), now() + interval '7 days'),
  ('17aa0000-0000-0000-0000-000000000012', pg_temp.t('A'), 'nuw@st.local', 'manager', now(), now() + interval '7 days'),
  ('17aa0000-0000-0000-0000-000000000013', pg_temp.t('A'), 'num@st.local', 'manager', now(), now() + interval '7 days'),
  ('17aa0000-0000-0000-0000-000000000014', pg_temp.t('A'), 'nuhost@st.local', 'host', now(), now() + interval '7 days');
select pg_temp.as_user('nuoff');
select is(pg_temp.try($$select * from public.accept_invite('17aa0000-0000-0000-0000-000000000011', 'Nora')$$), 'IV010/member_turned_off/', 'accept_invite refuses a turned-off member (IV010)');
reset role;
select ok(not pg_temp.active_of('A', 'nuoff'), 'accept_invite never re-activates a turned-off member');
select is(pg_temp.invite_state('17aa0000-0000-0000-0000-000000000011'), 'open', 'and the invite is not used up');
select pg_temp.as_user('nuw');
select is(pg_temp.try($$select * from public.accept_invite('17aa0000-0000-0000-0000-000000000012', 'Nuw')$$), 'ok', 'an existing waiter accepts a manager invite');
reset role;
select is(pg_temp.role_of('A', 'nuw'), 'waiter', 'their role does not change (only an owner invite promotes)');
select pg_temp.as_user('num');
select is((select member_role from public.accept_invite('17aa0000-0000-0000-0000-000000000013', 'New Manager')), 'manager', 'a new person accepting a manager invite: member_role manager');
reset role;
select is(pg_temp.role_of('A', 'num'), 'manager', 'and the row says manager');
select is(pg_temp.name_of('A', 'num'), 'New Manager', 'with the name they typed');
select pg_temp.as_user('nuhost');
select is((select member_role from public.accept_invite('17aa0000-0000-0000-0000-000000000014', 'New Host')), 'host', 'a host invite gives host');
select is(pg_temp.try($$select * from public.accept_invite('17aa0000-0000-0000-0000-000000000014', 'New Host')$$), 'IV004/invite_accepted/', 'an accepted invite cannot be used twice');
reset role;
-- an owner invite keeps promoting (spec 010)
insert into public.tenant_invites (id, tenant_id, email, role, sent_at, expires_at) values
  ('17aa0000-0000-0000-0000-000000000015', pg_temp.t('A'), 'num@st.local', 'owner', now(), now() + interval '7 days');
select pg_temp.as_user('num');
select is((select member_role from public.accept_invite('17aa0000-0000-0000-0000-000000000015', 'New Manager')), 'owner', 'an owner invite still promotes an existing member');
reset role;
select is(pg_temp.role_of('A', 'num'), 'owner', 'to owner');
select is(pg_temp.audits('promote_to_owner', 'A'), 1, 'with its audit row');
-- invite role values
select throws_ok($$insert into public.tenant_invites (tenant_id, email, role) values ('17000000-0000-0000-0000-000000000001', 'chk@st.local', 'admin')$$, '23514', null, 'tenant_invites.role: an unknown role is refused by the check');
select lives_ok($$insert into public.tenant_invites (tenant_id, email, role) values ('17000000-0000-0000-0000-000000000001', 'chk@st.local', 'waiter')$$, 'and a staff role is accepted');
select ok(private.is_staff_role('owner') and private.is_staff_role('manager') and private.is_staff_role('host') and private.is_staff_role('waiter')
  and not private.is_staff_role('admin') and not private.is_staff_role(null), 'is_staff_role: the one place that lists the invite roles');

-- ================================================================== the demo tenant
select pg_temp.as_user('dm');
select is((select count(*)::int from public.manage_list_staff(pg_temp.t('D'))), 2, 'demo: the manager lists the members (read-only page)');
select is((select invitable_roles from public.manage_staff_summary(pg_temp.t('D'))), '{}'::text[], 'demo: no roles offered');
select ok((select is_demo from public.manage_staff_summary(pg_temp.t('D'))), 'demo: the summary says is_demo');
select is(pg_temp.try($$select * from public.manage_invite_staff(pg_temp.t('D'), 'demo1@st.local', 'host')$$), 'MG014/demo_locked/invites', 'demo: invites are off');
select is(pg_temp.try(format($$select * from public.manage_set_member_role(pg_temp.t('D'), %L, 'host')$$, pg_temp.mid('D', 'dw'))), 'MG014/demo_locked/members', 'demo: a member''s role cannot change');
select is(pg_temp.try(format($$select * from public.manage_set_member_active(pg_temp.t('D'), %L, false)$$, pg_temp.mid('D', 'dw'))), 'MG014/demo_locked/members', 'demo: nor turn off');
select is(pg_temp.try(format($$select public.manage_remove_member(pg_temp.t('D'), %L)$$, pg_temp.mid('D', 'dw'))), 'MG014/demo_locked/members', 'demo: nor remove');
select is(pg_temp.try(format($$select * from public.manage_set_member_name(pg_temp.t('D'), %L, 'Renamed')$$, pg_temp.mid('D', 'dw'))), 'MG014/demo_locked/members', 'demo: nor rename');
select is(pg_temp.try(format($$select * from public.manage_set_member_name(pg_temp.t('D'), %L, 'Renamed')$$, pg_temp.mid('D', 'dm'))), 'MG014/demo_locked/members', 'demo: not even themselves');
reset role;
insert into public.tenant_invites (id, tenant_id, email, role, sent_at, expires_at) values
  ('17aa0000-0000-0000-0000-000000000021', pg_temp.t('D'), 'leftover@st.local', 'waiter', now(), now() + interval '7 days');
select pg_temp.as_user('dm');
select is(pg_temp.try($$select public.manage_revoke_invite(pg_temp.t('D'), '17aa0000-0000-0000-0000-000000000021')$$), 'MG014/demo_locked/invites', 'demo: nor revoke');
select is(pg_temp.try($$select * from public.manage_resend_invite(pg_temp.t('D'), '17aa0000-0000-0000-0000-000000000021')$$), 'MG014/demo_locked/invites', 'demo: nor resend');
reset role;
select is(pg_temp.role_of('D', 'dw'), 'waiter', 'demo: the waiter is unchanged');
-- an invite for a demo-only account to a real restaurant is refused
select pg_temp.as_user('oa1');
select is(pg_temp.try($$select * from public.manage_invite_staff(pg_temp.t('A'), 'dw@st.local', 'waiter')$$), 'MG014/demo_locked/demo_account', 'a demo-only account is never invited to a real restaurant');
reset role;

-- the demo reset: members back, invites gone. The bistro demo restaurant, seeded by supabase/seed.sql.
update public.tenant_members set role = 'host', active = false, display_name = 'Changed', last_seen_at = now()
where tenant_id = '10000000-0000-0000-0000-000000000001' and user_id = '11111111-0000-0000-0000-000000000001';
update public.tenant_members set role = 'manager', active = false
where tenant_id = '10000000-0000-0000-0000-000000000001' and user_id = '11111111-0000-0000-0000-000000000002';
delete from public.tenant_members where tenant_id = '10000000-0000-0000-0000-000000000001' and user_id = '11111111-0000-0000-0000-000000000008';
insert into public.tenant_invites (tenant_id, email, role, sent_at, expires_at) values
  ('10000000-0000-0000-0000-000000000001', 'leftover@st.local', 'waiter', now(), now() + interval '7 days');
select lives_ok($$select private.reset_demo_tenant('10000000-0000-0000-0000-000000000001')$$, 'the demo reset runs');
select results_eq(
  $$select role::text, active, display_name from public.tenant_members
    where tenant_id = '10000000-0000-0000-0000-000000000001' and user_id = '11111111-0000-0000-0000-000000000001'$$,
  $$values ('manager', true, 'Andrei Popa')$$, 'reset: role, active and name restored');
select ok((select last_seen_at between now() - interval '4 minutes' and now() - interval '2 minutes' from public.tenant_members
    where tenant_id = '10000000-0000-0000-0000-000000000001' and user_id = '11111111-0000-0000-0000-000000000001'),
  'reset: "Last active" is back to the seeded stagger (3 minutes ago for this member)');
select is((select count(*)::int from public.tenant_members where tenant_id = '10000000-0000-0000-0000-000000000002' and last_seen_at is not null), 5,
  'the second seeded restaurant''s members have a "Last active" from seed-fixtures.sql');
select lives_ok($$select private.demo_last_seen(null)$$, 'demo_last_seen(null) is a no-op');
select results_eq(
  $$select role::text, active from public.tenant_members
    where tenant_id = '10000000-0000-0000-0000-000000000001' and user_id = '11111111-0000-0000-0000-000000000002'$$,
  $$values ('waiter', true)$$, 'reset: a changed role and a turned-off member are restored');
select is((select count(*)::int from public.tenant_members where tenant_id = '10000000-0000-0000-0000-000000000001' and user_id = '11111111-0000-0000-0000-000000000008'), 1,
  'reset: a removed demo member is back (seed_demo_tenant / seed-fixtures put them there; the reset restores seeded rows)');
select is((select count(*)::int from public.tenant_invites where tenant_id = '10000000-0000-0000-0000-000000000001'), 0, 'reset: invites are deleted');

select is((select count(*)::int from public.tenant_members where tenant_id = pg_temp.t('A') and last_seen_at is not null), 0, 'demo_last_seen never touches a real tenant');

-- ================================================================== touch_member_seen
select pg_temp.as_user('oa1');
select is((select last_seen_at is null from public.tenant_members where tenant_id = pg_temp.t('A') and user_id = pg_temp.u('oa1')), true, 'last_seen_at starts null');
select is(pg_temp.try($$select public.touch_member_seen(pg_temp.t('A'))$$), 'ok', 'touch sets it');
reset role;
select ok((select last_seen_at > now() - interval '1 minute' from public.tenant_members where tenant_id = pg_temp.t('A') and user_id = pg_temp.u('oa1')), 'to about now');
update public.tenant_members set last_seen_at = now() - interval '4 minutes' where tenant_id = pg_temp.t('A') and user_id = pg_temp.u('oa1');
select pg_temp.as_user('oa1');
select public.touch_member_seen(pg_temp.t('A'));
reset role;
select ok((select last_seen_at < now() - interval '3 minutes' from public.tenant_members where tenant_id = pg_temp.t('A') and user_id = pg_temp.u('oa1')), 'a value under 5 minutes old is left alone');
update public.tenant_members set last_seen_at = now() - interval '6 minutes' where tenant_id = pg_temp.t('A') and user_id = pg_temp.u('oa1');
select pg_temp.as_user('oa1');
select public.touch_member_seen(pg_temp.t('A'));
reset role;
select ok((select last_seen_at > now() - interval '1 minute' from public.tenant_members where tenant_id = pg_temp.t('A') and user_id = pg_temp.u('oa1')), 'a value over 5 minutes old is refreshed');
-- any active member (a host), only their own row, only their tenant
select pg_temp.as_user('ha');
select public.touch_member_seen(pg_temp.t('A'));
select public.touch_member_seen(pg_temp.t('B'));
reset role;
select ok((select last_seen_at is not null from public.tenant_members where tenant_id = pg_temp.t('A') and user_id = pg_temp.u('ha')), 'a host is touched');
select is((select count(*)::int from public.tenant_members where tenant_id = pg_temp.t('B') and last_seen_at is not null), 0, 'touching another tenant''s id changes nothing there');
select is((select count(*)::int from public.tenant_members where tenant_id = pg_temp.t('A') and last_seen_at is not null), 2, 'and only the two callers'' rows in A changed');
select is(pg_temp.try($$select public.touch_member_seen(gen_random_uuid())$$), 'ok', 'an unknown tenant id is not an error');
-- a turned-off member is not touched
select pg_temp.as_user('nuoff');
select public.touch_member_seen(pg_temp.t('A'));
reset role;
select is((select last_seen_at is null from public.tenant_members where tenant_id = pg_temp.t('A') and user_id = pg_temp.u('nuoff')), true, 'a turned-off member is not touched');
-- the list shows it
select pg_temp.as_user('oa1');
select ok((select last_seen_at is not null from public.manage_list_staff(pg_temp.t('A')) where is_self), 'manage_list_staff shows "Last active"');
select ok((select not active from public.manage_list_staff(pg_temp.t('A')) where email = 'nuoff@st.local'), 'and a turned-off member as not active');
reset role;

-- ================================================================== owner invites belong to the platform admin
insert into public.tenant_invites (id, tenant_id, email, role) values
  ('17aa0000-0000-0000-0000-000000000031', pg_temp.t('A'), 'adminowner@st.local', 'owner');
insert into public.tenant_invites (id, tenant_id, email, role, sent_at, expires_at) values
  ('17aa0000-0000-0000-0000-000000000032', pg_temp.t('A'), 'adminowner2@st.local', 'owner', now() - interval '9 days', now() - interval '2 days');
select pg_temp.as_user('oa1');
select is(pg_temp.try($$select * from public.manage_resend_invite(pg_temp.t('A'), '17aa0000-0000-0000-0000-000000000031')$$), '42501/forbidden/owner_invite', 'a tenant owner cannot send the admin''s unsent owner invite');
select is(pg_temp.try($$select * from public.manage_resend_invite(pg_temp.t('A'), '17aa0000-0000-0000-0000-000000000032')$$), '42501/forbidden/owner_invite', 'nor revive an expired one');
select is(pg_temp.try($$select public.manage_revoke_invite(pg_temp.t('A'), '17aa0000-0000-0000-0000-000000000031')$$), '42501/forbidden/owner_invite', 'nor revoke one');
select ok((select count(*) = 2 from public.manage_list_staff_invites(pg_temp.t('A')) where role = 'owner'), 'they are listed (they hold a seat) but read-only');
reset role;
select is(pg_temp.invite_state('17aa0000-0000-0000-0000-000000000031'), 'open', 'and the invite is untouched');
select is((select sent_at is null from public.tenant_invites where id = '17aa0000-0000-0000-0000-000000000031'), true, 'still unsent');

-- a revoked invite is MG012 whatever its role (the plan check comes after the state check)
insert into public.tenant_invites (id, tenant_id, email, role, sent_at, expires_at, revoked_at) values
  ('17aa0000-0000-0000-0000-000000000033', pg_temp.t('M5'), 'oldhost@st.local', 'host', now(), now() + interval '7 days', now());
insert into public.plan_features (plan_code, feature, max_staff, max_areas) values ('menu', 'menu_admin', 3, 1);  -- put back what the gate test removed
select pg_temp.as_user('om5');
select is(pg_temp.try($$select * from public.manage_resend_invite(pg_temp.t('M5'), '17aa0000-0000-0000-0000-000000000033')$$), 'MG012/invite_not_open/', 'resending a revoked host invite on Menu: MG012, not PL001');
reset role;

-- the role change is audited with the role it came from
select is((select details ->> 'role_from' from private.admin_audit where tenant_id = pg_temp.t('A') and action = 'set_member_role'
  and details ->> 'role_to' = 'host' and details ->> 'member_id' = pg_temp.mid('A', 'wa2')::text), 'waiter', 'set_member_role audits role_from');

-- a turned-off member cannot rename themselves either (update_my_display_name follows is_active too)
select pg_temp.as_user('nuoff');
select is(pg_temp.try($$select public.update_my_display_name(pg_temp.t('A'), 'Sneaky')$$), '42501/forbidden/', 'a turned-off member cannot rename themselves');
reset role;
select is(pg_temp.name_of('A', 'nuoff'), 'Nora Off', 'the name is unchanged');
select pg_temp.as_user('nuw');
select is(pg_temp.try($$select public.update_my_display_name(pg_temp.t('A'), 'Nuw Prime')$$), 'ok', 'an active member still can');
reset role;

-- ================================================================== per-tenant send cap (20 an hour)
-- tenant S (Service, max 15) so the cap, not max_staff, is what stops us: invite then revoke, 20 times
select pg_temp.as_user('os');
select is(
  (select string_agg(r, ',') from (
     select pg_temp.try(format($$select * from public.manage_invite_staff(pg_temp.t('S'), %L, 'waiter')$$, 'loop' || g || '@st.local')) ||
            pg_temp.try(format($$select public.manage_revoke_invite(pg_temp.t('S'), %L)$$, pg_temp.invite_id('S', 'loop' || g || '@st.local'))) as r
     from generate_series(1, 18) g) x where r <> 'okok'),
  null, 'S: 18 invite/revoke loops all pass (with the 2 earlier sends that is 20)');
select is(pg_temp.audits('send_invite', 'S'), 20, 'S: 20 sends are logged in the hour');
select is(pg_temp.try($$select * from public.manage_invite_staff(pg_temp.t('S'), 'loop99@st.local', 'waiter')$$), 'MG013/invite_rate_limited/tenant',
  'S: the 21st send, a new invite after revoked ones, is refused (MG013, detail tenant)');
select is(pg_temp.try(format($$select * from public.manage_resend_invite(pg_temp.t('S'), %L)$$, pg_temp.invite_id('S', 'sh@st.local'))), 'MG013/invite_rate_limited/tenant',
  'and so is a resend');
reset role;
select is(pg_temp.members('S'), 2, 'nothing was created');
select pg_temp.as_user('oa1');
select is(pg_temp.try($$select * from public.manage_invite_staff(pg_temp.t('A'), 'otherok@st.local', 'waiter')$$), 'ok', 'another tenant is unaffected');
reset role;
-- sends older than an hour stop counting
update private.admin_audit set at = now() - interval '61 minutes' where tenant_id = pg_temp.t('S') and action = 'send_invite';
select pg_temp.as_user('os');
select is(pg_temp.try($$select * from public.manage_invite_staff(pg_temp.t('S'), 'loop99@st.local', 'waiter')$$), 'ok', 'S: after an hour the cap is open again');
reset role;

-- ================================================================== counts
select is(private.staff_count(pg_temp.t('M3')), 3, 'staff_count(M3): 3 active members, no open invites');
select is(private.staff_count(pg_temp.t('M2')), 3, 'staff_count(M2): 3 members, the revoked invite is not counted');
select is(pg_temp.members('A'), 10, 'A has 10 membership rows');
select is(private.staff_active_members(pg_temp.t('A')), 9, 'and 9 active: the turned-off one is not counted');

select * from finish();
rollback;
