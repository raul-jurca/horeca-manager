-- Spec 010 AC 9-12 (010b, task D1): admin functions callable by service_role only and bound to an admin id,
-- admin_send_invite and its rate limit, accept_invite, my_open_invites, the owner state, and the e2e fixture function.
begin;
select no_plan();

-- ================================================================== fixtures (as postgres)
-- ids: ...01xx users, f1 = platform admin, f2 = a user who is nothing.
insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'admin@inv.local', now()),
  ('00000000-0000-0000-0000-0000000000f2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'nobody@inv.local', now()),
  ('00000000-0000-0000-0000-000000000101', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'New.Owner@Inv.Local', now()),   -- mixed case on purpose
  ('00000000-0000-0000-0000-000000000102', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'unverified@inv.local', null),
  ('00000000-0000-0000-0000-000000000103', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'notsent@inv.local', now()),
  ('00000000-0000-0000-0000-000000000104', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'expired@inv.local', now()),
  ('00000000-0000-0000-0000-000000000105', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'revoked@inv.local', now()),
  ('00000000-0000-0000-0000-000000000106', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'owner@inv.local', now()),
  ('00000000-0000-0000-0000-000000000107', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'waiter@inv.local', now()),
  ('00000000-0000-0000-0000-000000000108', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'demo-only@inv.local', now()),
  ('00000000-0000-0000-0000-000000000109', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'other@inv.local', now()),
  ('00000000-0000-0000-0000-00000000010a', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ondemo@inv.local', now()),
  ('00000000-0000-0000-0000-00000000010b', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'mgr-b@inv.local', now()),
  ('00000000-0000-0000-0000-00000000010c', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'twice@inv.local', now());
insert into private.platform_admins (user_id) values ('00000000-0000-0000-0000-0000000000f1');
-- accept_invite needs a password on the account (IV009): give every fixture user one
update auth.users set encrypted_password = extensions.crypt('Right-pass-1', extensions.gen_salt('bf')) where email ilike '%@inv.local';
insert into public.tenants (id, slug, name, plan_code, is_demo) values
  ('aaaaaaaa-0000-0000-0000-000000000021', 'inv-a', 'Inv A', 'full', false),
  ('bbbbbbbb-0000-0000-0000-000000000021', 'inv-b', 'Inv B', 'full', false),
  ('cccccccc-0000-0000-0000-000000000021', 'inv-c', 'Inv C', 'full', false),
  ('dddddddd-0000-0000-0000-000000000021', 'inv-demo', 'Inv Demo', 'full', true);
insert into public.tenant_members (tenant_id, user_id, role, display_name) values
  ('aaaaaaaa-0000-0000-0000-000000000021', '00000000-0000-0000-0000-000000000106', 'owner', 'Olga Owner'),
  ('aaaaaaaa-0000-0000-0000-000000000021', '00000000-0000-0000-0000-000000000107', 'waiter', 'Wanda Waiter'),
  ('bbbbbbbb-0000-0000-0000-000000000021', '00000000-0000-0000-0000-00000000010b', 'manager', 'Bea Manager'),
  ('dddddddd-0000-0000-0000-000000000021', '00000000-0000-0000-0000-000000000108', 'manager', 'Demo Manager');
-- tenant C: an accepted invite but no member: the list must not say "has owner"
insert into public.tenant_invites (tenant_id, email, sent_at, expires_at, accepted_at) values
  ('cccccccc-0000-0000-0000-000000000021', 'gone@inv.local', now() - interval '2 days', now() + interval '5 days', now() - interval '1 day');

-- Invites for tenant A (sent now, +7 days unless noted)
insert into public.tenant_invites (id, tenant_id, email, sent_at, expires_at, accepted_at, revoked_at) values
  ('11111111-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000021', 'new.owner@inv.local', now(), now() + interval '7 days', null, null),
  ('11111111-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000021', 'unverified@inv.local', now(), now() + interval '7 days', null, null),
  ('11111111-0000-0000-0000-000000000003', 'aaaaaaaa-0000-0000-0000-000000000021', 'notsent@inv.local', null, null, null, null),
  ('11111111-0000-0000-0000-000000000004', 'aaaaaaaa-0000-0000-0000-000000000021', 'expired@inv.local', now() - interval '9 days', now() - interval '2 days', null, null),
  ('11111111-0000-0000-0000-000000000005', 'aaaaaaaa-0000-0000-0000-000000000021', 'revoked@inv.local', now(), now() + interval '7 days', null, now()),
  ('11111111-0000-0000-0000-000000000006', 'aaaaaaaa-0000-0000-0000-000000000021', 'owner@inv.local', now(), now() + interval '7 days', null, null),
  ('11111111-0000-0000-0000-000000000007', 'aaaaaaaa-0000-0000-0000-000000000021', 'waiter@inv.local', now(), now() + interval '7 days', null, null),
  ('11111111-0000-0000-0000-000000000008', 'aaaaaaaa-0000-0000-0000-000000000021', 'demo-only@inv.local', now(), now() + interval '7 days', null, null),
  ('11111111-0000-0000-0000-000000000009', 'dddddddd-0000-0000-0000-000000000021', 'ondemo@inv.local', now(), now() + interval '7 days', null, null),
  ('11111111-0000-0000-0000-00000000000a', 'bbbbbbbb-0000-0000-0000-000000000021', 'other@inv.local', now(), now() + interval '7 days', null, null),
  ('11111111-0000-0000-0000-00000000000b', 'aaaaaaaa-0000-0000-0000-000000000021', 'twice@inv.local', now(), now() + interval '7 days', null, null);

-- act: the server-only service client (service_role), carrying the id of the admin the Server Action checked.
-- act_auth: a signed-in user (RLS applies). who(): the id of the last persona.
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
create function pg_temp.who() returns uuid language sql as $$ select current_setting('test.who')::uuid $$;
create function pg_temp.audits(p_action text, p_tenant uuid default null) returns int language sql security definer as
  $$ select count(*)::int from private.admin_audit where action = p_action and (p_tenant is null or tenant_id = p_tenant) $$;
create function pg_temp.member_rows(p_tenant uuid, p_user uuid) returns int language sql security definer as
  $$ select count(*)::int from public.tenant_members where tenant_id = p_tenant and user_id = p_user $$;
create function pg_temp.role_of(p_tenant uuid, p_user uuid) returns text language sql security definer as
  $$ select role from public.tenant_members where tenant_id = p_tenant and user_id = p_user $$;
create function pg_temp.accepted(p_invite uuid) returns boolean language sql security definer as
  $$ select accepted_at is not null from public.tenant_invites where id = p_invite $$;
create temp table ctx (k text primary key, v text);
grant all on ctx to public;

-- ================================================================== grants (AC 11)
select is(
  (select count(*)::int from pg_proc p
   where p.pronamespace = 'public'::regnamespace and (p.proname like 'admin\_%' or p.proname = 'set_tenant_currency')
     and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute')
          or has_function_privilege('public', p.oid, 'execute'))),
  0, 'no public admin_* function or set_tenant_currency is executable by anon, authenticated or public');
select ok(
  (select bool_and(has_function_privilege('service_role', p.oid, 'execute'))
   from pg_proc p where p.pronamespace = 'public'::regnamespace and (p.proname like 'admin\_%' or p.proname = 'set_tenant_currency')),
  'and service_role may execute every one of them');
select is(
  (select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace and (p.proname like 'admin\_%' or p.proname = 'set_tenant_currency')),
  20, 'there are 20 of them (19 admin_* and set_tenant_currency): the old signatures are gone, no overload remains');
select is(
  (select bool_and(p.proargnames[1] = 'p_admin_user_id' and p.proargtypes[0] = 'uuid'::regtype)
   from pg_proc p where p.pronamespace = 'public'::regnamespace and (p.proname like 'admin\_%' or p.proname = 'set_tenant_currency')),
  true, 'every one takes p_admin_user_id uuid first');
select is(
  (select bool_and(p.prosecdef and p.proconfig @> array['search_path=""'])
   from pg_proc p where p.pronamespace = 'public'::regnamespace and (p.proname like 'admin\_%' or p.proname = 'set_tenant_currency'
     or p.proname in ('accept_invite', 'my_open_invites'))),
  true, 'all of them, and the invitee functions, are security definer with search_path ''''');
select ok(not has_function_privilege('anon', 'public.accept_invite(uuid, text)', 'execute') and has_function_privilege('authenticated', 'public.accept_invite(uuid, text)', 'execute'),
  'accept_invite: authenticated only');
select ok(not has_function_privilege('anon', 'public.my_open_invites()', 'execute') and has_function_privilege('authenticated', 'public.my_open_invites()', 'execute'),
  'my_open_invites: authenticated only');
select is((select count(*)::int from pg_proc p where p.pronamespace = 'private'::regnamespace
           and p.proname in ('is_platform_admin', 'invite_raise', 'my_verified_email', 'admin_raise')
           and (has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('anon', p.oid, 'execute'))),
  0, 'the private helpers (both is_platform_admin overloads) are not callable by clients');
select ok(has_function_privilege('authenticated', 'public.is_platform_admin()', 'execute'), 'public.is_platform_admin() (no argument, caller only) is still there for the guards');

-- an authenticated platform admin calling an admin function directly: 42501, whatever id they pass
create function pg_temp.calls() returns text[] language sql as $$
  select array[
    $q$select public.admin_create_tenant(pg_temp.who(), 'Nope', 'nope-slug', 'Europe/Bucharest', 'RON', 'menu')$q$,
    $q$select public.admin_update_tenant(pg_temp.who(), 'aaaaaaaa-0000-0000-0000-000000000021', 'Hacked', 'UTC')$q$,
    $q$select public.admin_delete_tenant(pg_temp.who(), 'aaaaaaaa-0000-0000-0000-000000000021')$q$,
    $q$select public.admin_invite_owner(pg_temp.who(), 'aaaaaaaa-0000-0000-0000-000000000021', 'me@inv.local')$q$,
    $q$select public.admin_revoke_invite(pg_temp.who(), '11111111-0000-0000-0000-000000000001')$q$,
    $q$select public.admin_reissue_invite(pg_temp.who(), '11111111-0000-0000-0000-000000000001')$q$,
    $q$select public.admin_send_invite(pg_temp.who(), '11111111-0000-0000-0000-000000000001')$q$,
    $q$select public.admin_list_invites(pg_temp.who(), 'aaaaaaaa-0000-0000-0000-000000000021')$q$,
    $q$select public.admin_set_tenant_plan(pg_temp.who(), 'aaaaaaaa-0000-0000-0000-000000000021', 'full')$q$,
    $q$select public.admin_plan_usage(pg_temp.who(), 'aaaaaaaa-0000-0000-0000-000000000021')$q$,
    $q$select public.admin_tenant_audit(pg_temp.who(), 'aaaaaaaa-0000-0000-0000-000000000021')$q$,
    $q$select public.admin_list_tenants(pg_temp.who())$q$,
    $q$select public.set_tenant_currency(pg_temp.who(), 'aaaaaaaa-0000-0000-0000-000000000021', 'EUR')$q$];
$$;
select pg_temp.act_auth('00000000-0000-0000-0000-0000000000f1');
select throws_ok(c, '42501', null, 'an authenticated admin calling directly is refused: ' || c) from unnest(pg_temp.calls()) c;
reset role; select pg_temp.act_auth('00000000-0000-0000-0000-0000000000f2');
select throws_ok(c, '42501', null, 'an authenticated non-admin is refused: ' || c) from unnest(pg_temp.calls()) c;
reset role; set local role anon;
select throws_ok(c, '42501', null, 'anon is refused: ' || c) from unnest(pg_temp.calls()) c;
reset role;
-- through the service client the id decides: a non-admin id is forbidden, an admin id works
select pg_temp.act('00000000-0000-0000-0000-0000000000f2');
select throws_ok(c, '42501', 'forbidden', 'service role with a non-admin id: ' || c) from unnest(pg_temp.calls()) c;
reset role; select pg_temp.act('00000000-0000-0000-0000-000000000106');
select throws_ok($$select public.admin_list_tenants(pg_temp.who())$$, '42501', 'forbidden', 'service role with a tenant owner''s id: forbidden');
select throws_ok($$select public.admin_list_tenants(null)$$, '42501', 'forbidden', 'service role with a null id: forbidden');
select throws_ok($$select public.admin_list_tenants('99999999-9999-9999-9999-999999999999')$$, '42501', 'forbidden', 'service role with an unknown id: forbidden');
reset role; select pg_temp.act('00000000-0000-0000-0000-0000000000f1');
select ok((select count(*) from public.admin_list_tenants(pg_temp.who())) >= 4, 'service role with the admin id lists the tenants');
select is((select count(*)::int from public.admin_plan_usage(pg_temp.who(), 'aaaaaaaa-0000-0000-0000-000000000021')), 3, 'and reads plan usage');
reset role;
select is((select count(*)::int from private.admin_audit where admin_user_id <> '00000000-0000-0000-0000-0000000000f1'), 0, 'refused calls wrote no audit row');

-- ================================================================== owner state comes from tenant_members
select pg_temp.act('00000000-0000-0000-0000-0000000000f1');
select is((select owner_state from public.admin_list_tenants(pg_temp.who(), 'inv-a')), 'has_owner', 'owner state: an owner member');
select is((select owner_state from public.admin_list_tenants(pg_temp.who(), 'inv-c')), 'no_owner', 'owner state: an accepted invite but no owner member is NOT has_owner');
select is((select owner_state from public.admin_list_tenants(pg_temp.who(), 'inv-b')), 'invite_open', 'owner state: a manager only, with an open invite');
reset role;

-- ================================================================== admin_send_invite
select pg_temp.act('00000000-0000-0000-0000-0000000000f1');
insert into ctx select 'send', (public.admin_invite_owner(pg_temp.who(), 'cccccccc-0000-0000-0000-000000000021', 'Send.Me@Inv.Local')).id::text;
select is((select state from public.admin_list_invites(pg_temp.who(), 'cccccccc-0000-0000-0000-000000000021') where email = 'send.me@inv.local'), 'open_unsent', 'send: starts open and unsent');
select results_eq($$select email, tenant_slug, tenant_name from public.admin_send_invite(pg_temp.who(), (select v::uuid from ctx where k = 'send'))$$,
  $$values ('send.me@inv.local', 'inv-c', 'Inv C')$$, 'send: returns the email, the restaurant slug and name');
reset role;
select ok((select sent_at is not null and sent_at > now() - interval '1 minute' from public.tenant_invites where id = (select v::uuid from ctx where k = 'send')), 'send: sent_at is now');
select is((select expires_at - sent_at from public.tenant_invites where id = (select v::uuid from ctx where k = 'send')), interval '7 days', 'send: expires_at is sent_at + 7 days');
select is(pg_temp.audits('send_invite', 'cccccccc-0000-0000-0000-000000000021'), 1, 'send: one audit row');
select is((select admin_user_id from private.admin_audit where action = 'send_invite' and tenant_id = 'cccccccc-0000-0000-0000-000000000021'), '00000000-0000-0000-0000-0000000000f1'::uuid, 'send: the actor is the admin id');
select pg_temp.act('00000000-0000-0000-0000-0000000000f1');
select is((select state from public.admin_list_invites(pg_temp.who(), 'cccccccc-0000-0000-0000-000000000021') where email = 'send.me@inv.local'), 'open_sent', 'send: the list shows it as sent');
-- sends 2 to 5 pass, the 6th is refused
select lives_ok(format($$select * from public.admin_send_invite(pg_temp.who(), %L)$$, (select v from ctx where k = 'send')), 'send 2 of 5') from generate_series(1, 4);
select throws_ok(format($$select * from public.admin_send_invite(pg_temp.who(), %L)$$, (select v from ctx where k = 'send')), 'AD008', 'invite_rate_limited', 'send: the 6th send within an hour is refused');
reset role;
select is(pg_temp.audits('send_invite', 'cccccccc-0000-0000-0000-000000000021'), 5, 'send: the refused send wrote no audit row');
-- another invite has its own count
select pg_temp.act('00000000-0000-0000-0000-0000000000f1');
select lives_ok($$select * from public.admin_send_invite(pg_temp.who(), '11111111-0000-0000-0000-000000000003')$$, 'send: another invite is not limited by the first');
-- the window is one hour
reset role;
update private.admin_audit set at = now() - interval '61 minutes' where action = 'send_invite' and details->>'invite_id' = (select v from ctx where k = 'send');
select pg_temp.act('00000000-0000-0000-0000-0000000000f1');
select lives_ok(format($$select * from public.admin_send_invite(pg_temp.who(), %L)$$, (select v from ctx where k = 'send')), 'send: allowed again once the sends are older than an hour');
-- states
select throws_ok($$select * from public.admin_send_invite(pg_temp.who(), '11111111-0000-0000-0000-000000000005')$$, 'AD007', 'invite_not_open', 'send: a revoked invite cannot be sent');
reset role; update public.tenant_invites set accepted_at = now() where id = '11111111-0000-0000-0000-00000000000a'; select pg_temp.act('00000000-0000-0000-0000-0000000000f1');
select throws_ok($$select * from public.admin_send_invite(pg_temp.who(), '11111111-0000-0000-0000-00000000000a')$$, 'AD007', 'invite_not_open', 'send: an accepted invite cannot be sent');
reset role; update public.tenant_invites set accepted_at = null where id = '11111111-0000-0000-0000-00000000000a'; select pg_temp.act('00000000-0000-0000-0000-0000000000f1');
select throws_ok($$select * from public.admin_send_invite(pg_temp.who(), '99999999-9999-9999-9999-999999999999')$$, 'AD001', 'not_found', 'send: unknown invite');
select throws_ok($$select * from public.admin_send_invite(pg_temp.who(), null)$$, '22023', 'invalid_input', 'send: null invite');
select lives_ok($$select * from public.admin_send_invite(pg_temp.who(), '11111111-0000-0000-0000-000000000004')$$, 'send: an expired invite can be sent again');
reset role;
select ok((select expires_at > now() + interval '6 days' from public.tenant_invites where id = '11111111-0000-0000-0000-000000000004'), 'send: and it is no longer expired');
update public.tenant_invites set sent_at = now() - interval '9 days', expires_at = now() - interval '2 days' where id = '11111111-0000-0000-0000-000000000004';
update public.tenant_invites set sent_at = null, expires_at = null where id = '11111111-0000-0000-0000-000000000003';

-- ================================================================== admin_invite_owner and demo accounts
select pg_temp.act('00000000-0000-0000-0000-0000000000f1');
select throws_ok($$select public.admin_invite_owner(pg_temp.who(), 'aaaaaaaa-0000-0000-0000-000000000021', 'Demo-Only@Inv.Local')$$, 'AD009', 'invite_demo_account', 'invite owner: the email of a demo-only account is refused (any case)');
select lives_ok($$select public.admin_invite_owner(pg_temp.who(), 'aaaaaaaa-0000-0000-0000-000000000021', 'brand.new@inv.local')$$, 'invite owner: an email with no account is fine');
select lives_ok($$select public.admin_invite_owner(pg_temp.who(), 'bbbbbbbb-0000-0000-0000-000000000021', 'waiter@inv.local')$$, 'invite owner: a member of a real restaurant is fine');
reset role;
select is((select invited_by from public.tenant_invites where email = 'brand.new@inv.local'), '00000000-0000-0000-0000-0000000000f1'::uuid, 'invite owner: invited_by is the admin id');

-- sending refuses what accept_invite would refuse anyway
select pg_temp.act('00000000-0000-0000-0000-0000000000f1');
select throws_ok($$select * from public.admin_send_invite(pg_temp.who(), '11111111-0000-0000-0000-000000000009')$$, 'AD009', 'invite_demo_account', 'send: an invite to a demo restaurant is not sent');
select throws_ok($$select * from public.admin_send_invite(pg_temp.who(), '11111111-0000-0000-0000-000000000008')$$, 'AD009', 'invite_demo_account', 'send: nor one for a demo-only account''s email');
reset role;
-- a sent invite always has an expiry
select throws_ok($$insert into public.tenant_invites (tenant_id, email, sent_at) values ('bbbbbbbb-0000-0000-0000-000000000021', 'noexpiry@inv.local', now())$$, '23514', null, 'a sent invite without an expiry is refused by the table (it would never expire)');
select throws_ok($$insert into public.tenant_invites (tenant_id, email, expires_at) values ('bbbbbbbb-0000-0000-0000-000000000021', 'nosend@inv.local', now())$$, '23514', null, 'and an expiry without a send too');

-- ================================================================== accept_invite: refusals
select pg_temp.act_auth('00000000-0000-0000-0000-000000000109');
select throws_ok($$select * from public.accept_invite('11111111-0000-0000-0000-000000000001', 'Nora')$$, 'IV003', 'invite_email_mismatch', 'accept: another user''s email is refused');
select throws_ok($$select * from public.accept_invite('11111111-0000-0000-0000-000000000005', 'Nora')$$, 'IV003', 'invite_email_mismatch', 'accept: a stranger learns nothing about the state of an invite that is not theirs (revoked reads as mismatch)');
select throws_ok($$select * from public.accept_invite('99999999-9999-9999-9999-999999999999', 'Nora')$$, 'IV002', 'invite_not_found', 'accept: unknown invite');
select throws_ok($$select * from public.accept_invite(null, 'Nora')$$, '22023', 'invalid_input', 'accept: null invite');
select throws_ok($$select * from public.accept_invite('11111111-0000-0000-0000-00000000000a', '')$$, '22023', 'invalid_input', 'accept: empty display name');
select throws_ok($$select * from public.accept_invite('11111111-0000-0000-0000-00000000000a', '   ')$$, '22023', 'invalid_input', 'accept: blank display name');
select throws_ok(format($$select * from public.accept_invite('11111111-0000-0000-0000-00000000000a', %L)$$, repeat('n', 41)), '22023', 'invalid_input', 'accept: display name of 41 characters');
select throws_ok(format($$select * from public.accept_invite('11111111-0000-0000-0000-00000000000a', %L)$$, E'Nora\n'||'x'), '22023', 'invalid_input', 'accept: display name with a control character');
select throws_ok(format($$select * from public.accept_invite('11111111-0000-0000-0000-00000000000a', %L)$$, E'No\u202era'), '22023', 'invalid_input', 'accept: display name with a bidirectional override');
select throws_ok($$select * from public.accept_invite('11111111-0000-0000-0000-00000000000a', null)$$, '22023', 'invalid_input', 'accept: null display name');
reset role; select pg_temp.act_auth('00000000-0000-0000-0000-000000000102');
select throws_ok($$select * from public.accept_invite('11111111-0000-0000-0000-000000000002', 'Una')$$, 'IV001', 'email_not_verified', 'accept: an unverified email is refused even when it matches');
reset role; select pg_temp.act_auth('00000000-0000-0000-0000-000000000103');
select throws_ok($$select * from public.accept_invite('11111111-0000-0000-0000-000000000003', 'Ned')$$, 'IV006', 'invite_not_sent', 'accept: an invite that was not sent');
reset role; select pg_temp.act_auth('00000000-0000-0000-0000-000000000104');
select throws_ok($$select * from public.accept_invite('11111111-0000-0000-0000-000000000004', 'Ed')$$, 'IV007', 'invite_expired', 'accept: an expired invite');
reset role; select pg_temp.act_auth('00000000-0000-0000-0000-000000000105');
select throws_ok($$select * from public.accept_invite('11111111-0000-0000-0000-000000000005', 'Rae')$$, 'IV005', 'invite_revoked', 'accept: a revoked invite');
reset role; select pg_temp.act_auth('00000000-0000-0000-0000-00000000010a');
select throws_ok($$select * from public.accept_invite('11111111-0000-0000-0000-000000000009', 'Dee')$$, 'IV008', 'invite_demo', 'accept: an invite to a demo restaurant');
reset role; select pg_temp.act_auth('00000000-0000-0000-0000-000000000108');
select throws_ok($$select * from public.accept_invite('11111111-0000-0000-0000-000000000008', 'Dem')$$, 'IV008', 'invite_demo', 'accept: a demo-only account cannot become an owner of a real restaurant');
reset role; select pg_temp.act_auth('00000000-0000-0000-0000-0000000000f2');
select throws_ok($$select * from public.accept_invite('11111111-0000-0000-0000-000000000001', 'Nora')$$, 'IV003', 'invite_email_mismatch', 'accept: a user with no relation to it');
reset role; set local role anon;
select throws_ok($$select * from public.accept_invite('11111111-0000-0000-0000-000000000001', 'Nora')$$, '42501', null, 'accept: anon is refused');
reset role;
select is((select count(*)::int from public.tenant_invites where accepted_at is not null and tenant_id = 'aaaaaaaa-0000-0000-0000-000000000021'), 0, 'no refusal accepted anything');
select is((select count(*)::int from public.tenant_members where tenant_id = 'aaaaaaaa-0000-0000-0000-000000000021'), 2, 'and no refusal added a member');
select is(pg_temp.audits('accept_invite'), 0, 'and none wrote an audit row');

-- ================================================================== accept_invite: success
-- a new member, with the email in a different case from the invite
select pg_temp.act_auth('00000000-0000-0000-0000-000000000101');
select results_eq($$select tenant_slug, tenant_name, member_role from public.accept_invite('11111111-0000-0000-0000-000000000001', '  Nora Owner  ')$$,
  $$values ('inv-a', 'Inv A', 'owner')$$, 'accept: returns the restaurant and the owner role (email compared ignoring case)');
reset role;
select is(pg_temp.role_of('aaaaaaaa-0000-0000-0000-000000000021', '00000000-0000-0000-0000-000000000101'), 'owner', 'accept: the new member is an owner');
select is((select display_name from public.tenant_members where tenant_id = 'aaaaaaaa-0000-0000-0000-000000000021' and user_id = '00000000-0000-0000-0000-000000000101'), 'Nora Owner', 'accept: with the trimmed display name');
select is(pg_temp.accepted('11111111-0000-0000-0000-000000000001'), true, 'accept: accepted_at is set');
select is(pg_temp.audits('accept_invite', 'aaaaaaaa-0000-0000-0000-000000000021'), 1, 'accept: one audit row');
select is((select admin_user_id from private.admin_audit where action = 'accept_invite'), '00000000-0000-0000-0000-000000000101'::uuid, 'accept: the actor is the invitee');
select is(pg_temp.audits('promote_to_owner'), 0, 'accept: a new member is not a promotion');
-- the same invite again
select pg_temp.act_auth('00000000-0000-0000-0000-000000000101');
select throws_ok($$select * from public.accept_invite('11111111-0000-0000-0000-000000000001', 'Nora Again')$$, 'IV004', 'invite_accepted', 'accept: an accepted invite is never re-usable');
reset role;
select is(pg_temp.member_rows('aaaaaaaa-0000-0000-0000-000000000021', '00000000-0000-0000-0000-000000000101'), 1, 'accept: still one membership row');
select pg_temp.act('00000000-0000-0000-0000-0000000000f1');
select is((select state from public.admin_list_invites(pg_temp.who(), 'aaaaaaaa-0000-0000-0000-000000000021') where email = 'new.owner@inv.local'), 'accepted', 'the admin list shows it as accepted');
reset role;
-- an existing owner stays as they are, the invite is marked accepted
select pg_temp.act_auth('00000000-0000-0000-0000-000000000106');
select lives_ok($$select * from public.accept_invite('11111111-0000-0000-0000-000000000006', 'Different Name')$$, 'accept: an existing owner can accept');
reset role;
select is(pg_temp.member_rows('aaaaaaaa-0000-0000-0000-000000000021', '00000000-0000-0000-0000-000000000106'), 1, 'existing owner: still one row');
select is(pg_temp.role_of('aaaaaaaa-0000-0000-0000-000000000021', '00000000-0000-0000-0000-000000000106'), 'owner', 'existing owner: still owner');
select is((select display_name from public.tenant_members where tenant_id = 'aaaaaaaa-0000-0000-0000-000000000021' and user_id = '00000000-0000-0000-0000-000000000106'), 'Olga Owner', 'existing owner: display name unchanged');
select is(pg_temp.accepted('11111111-0000-0000-0000-000000000006'), true, 'existing owner: the invite is marked accepted');
select is(pg_temp.audits('promote_to_owner'), 0, 'existing owner: no promotion row');
-- a waiter becomes owner, with still one row
select pg_temp.act_auth('00000000-0000-0000-0000-000000000107');
select lives_ok($$select * from public.accept_invite('11111111-0000-0000-0000-000000000007', 'Wanda Owner')$$, 'accept: a waiter can accept an owner invite');
reset role;
select is(pg_temp.role_of('aaaaaaaa-0000-0000-0000-000000000021', '00000000-0000-0000-0000-000000000107'), 'owner', 'waiter: promoted to owner');
select is(pg_temp.member_rows('aaaaaaaa-0000-0000-0000-000000000021', '00000000-0000-0000-0000-000000000107'), 1, 'waiter: still one row, never a second membership');
select is((select display_name from public.tenant_members where tenant_id = 'aaaaaaaa-0000-0000-0000-000000000021' and user_id = '00000000-0000-0000-0000-000000000107'), 'Wanda Waiter', 'waiter: keeps their display name');
select is(pg_temp.audits('promote_to_owner', 'aaaaaaaa-0000-0000-0000-000000000021'), 1, 'waiter: the promotion is audited');
select is((select details->>'role_from' from private.admin_audit where action = 'promote_to_owner'), 'waiter', 'waiter: the audit row keeps the previous role');
select is(pg_temp.audits('accept_invite', 'aaaaaaaa-0000-0000-0000-000000000021'), 3, 'accept: one accept row per accepted invite');
select is((select count(*)::int from public.tenant_members where tenant_id = 'aaaaaaaa-0000-0000-0000-000000000021'), 3, 'tenant A has three members: the old owner, the waiter turned owner, the new owner');
-- the new owner can now use their restaurant, another tenant's data stays closed
select pg_temp.act_auth('00000000-0000-0000-0000-000000000101');
select is((select count(*)::int from public.tenant_members where tenant_id = 'bbbbbbbb-0000-0000-0000-000000000021'), 0, 'the new owner sees nothing of tenant B');
reset role;
-- a manager becomes owner too, with still one row
insert into public.tenant_invites (tenant_id, email, sent_at, expires_at) values
  ('bbbbbbbb-0000-0000-0000-000000000021', 'mgr-b@inv.local', now(), now() + interval '7 days');
select pg_temp.act_auth('00000000-0000-0000-0000-00000000010b');
select lives_ok(format($$select * from public.accept_invite(%L, 'Bea Owner')$$, (select id from public.my_open_invites() limit 1)), 'accept: a manager can accept an owner invite');
reset role;
select is(pg_temp.role_of('bbbbbbbb-0000-0000-0000-000000000021', '00000000-0000-0000-0000-00000000010b'), 'owner', 'manager: promoted to owner');
select is(pg_temp.member_rows('bbbbbbbb-0000-0000-0000-000000000021', '00000000-0000-0000-0000-00000000010b'), 1, 'manager: still one row');
select is((select details->>'role_from' from private.admin_audit where action = 'promote_to_owner' and tenant_id = 'bbbbbbbb-0000-0000-0000-000000000021'), 'manager', 'manager: the audit row keeps the previous role');
-- the service client has no session of its own: accept_invite is forbidden for it
select pg_temp.act('00000000-0000-0000-0000-0000000000f1');
select throws_ok($$select * from public.accept_invite('11111111-0000-0000-0000-000000000001', 'Nora')$$, '42501', 'forbidden', 'accept: the service role without a user session is forbidden');
select throws_ok($$select * from public.my_open_invites()$$, '42501', 'forbidden', 'my_open_invites: the same');
reset role;
-- the lock: the invite row is locked before it is read again, the tenant first (the order admin_delete_tenant uses),
-- then the per-tenant staff lock (spec 006: max_staff), then the invite row
select ok(pg_get_functiondef('public.accept_invite(uuid, text)'::regprocedure) ~ 'for share;\s+if not found then perform private.invite_raise\(''invite_not_found''\); end if;\s+perform private.staff_lock\(v_inv.tenant_id\);\s+select \* into v_inv from public.tenant_invites i where i.id = p_invite_id for update',
  'accept_invite locks the tenant (share), then the staff lock, then the invite row (for update)');
-- sequential stand-in for a race (the lock-order assertion above guards against regressions; a two-session test is for QA): once the first accept committed, a second one for the same invite is refused
select pg_temp.act_auth('00000000-0000-0000-0000-00000000010c');
select lives_ok($$select * from public.accept_invite('11111111-0000-0000-0000-00000000000b', 'Twice')$$, 'accept: the first of two accepts wins');
select throws_ok($$select * from public.accept_invite('11111111-0000-0000-0000-00000000000b', 'Twice')$$, 'IV004', 'invite_accepted', 'accept: the second is refused');
reset role;
select is(pg_temp.member_rows('aaaaaaaa-0000-0000-0000-000000000021', '00000000-0000-0000-0000-00000000010c'), 1, 'accept: exactly one row after both');
-- a deleted restaurant: accept ends in invite_not_found (the invite went with it), never a half state
select pg_temp.act('00000000-0000-0000-0000-0000000000f1');
insert into ctx select 'gone_t', (public.admin_create_tenant(pg_temp.who(), 'Gone', 'inv-gone', 'Europe/Bucharest', 'RON', 'menu')).id::text;
insert into ctx select 'gone_i', (public.admin_invite_owner(pg_temp.who(), (select v::uuid from ctx where k = 'gone_t'), 'twice@inv.local')).id::text;
select lives_ok(format($$select * from public.admin_send_invite(pg_temp.who(), %L)$$, (select v from ctx where k = 'gone_i')), 'a fresh invite for another restaurant is sent');
select lives_ok(format($$select public.admin_delete_tenant(pg_temp.who(), %L)$$, (select v from ctx where k = 'gone_t')), 'the restaurant is deleted');
reset role; select pg_temp.act_auth('00000000-0000-0000-0000-00000000010c');
select throws_ok(format($$select * from public.accept_invite(%L, 'Late')$$, (select v from ctx where k = 'gone_i')), 'IV002', 'invite_not_found', 'accept after the restaurant is deleted: invite_not_found');
reset role;

-- ================================================================== passwords (IV009)
-- invited users arrive with no password: encrypted_password is null or empty
insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, encrypted_password) values
  ('00000000-0000-0000-0000-000000000111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'nopw@inv.local', now(), ''),
  ('00000000-0000-0000-0000-000000000112', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'nullpw@inv.local', now(), null),
  ('00000000-0000-0000-0000-000000000113', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'haspw@inv.local', now(), extensions.crypt('Right-pass-1', extensions.gen_salt('bf')));
insert into public.tenant_invites (id, tenant_id, email, sent_at, expires_at) values
  ('11111111-0000-0000-0000-000000000111', 'cccccccc-0000-0000-0000-000000000021', 'nopw@inv.local', now(), now() + interval '7 days'),
  ('11111111-0000-0000-0000-000000000112', 'cccccccc-0000-0000-0000-000000000021', 'nullpw@inv.local', now(), now() + interval '7 days'),
  ('11111111-0000-0000-0000-000000000113', 'cccccccc-0000-0000-0000-000000000021', 'haspw@inv.local', now(), now() + interval '7 days');
select pg_temp.act_auth('00000000-0000-0000-0000-000000000111');
select is(public.my_has_password(), false, 'my_has_password: false for an empty password');
select throws_ok($$select * from public.accept_invite('11111111-0000-0000-0000-000000000111', 'No Pw')$$, 'IV009', 'invite_password_required', 'accept: refused without a password (empty)');
reset role; select pg_temp.act_auth('00000000-0000-0000-0000-000000000112');
select is(public.my_has_password(), false, 'my_has_password: false for a null password');
select throws_ok($$select * from public.accept_invite('11111111-0000-0000-0000-000000000112', 'Null Pw')$$, 'IV009', 'invite_password_required', 'accept: refused without a password (null)');
reset role;
select is(pg_temp.member_rows('cccccccc-0000-0000-0000-000000000021', '00000000-0000-0000-0000-000000000111'), 0, 'the refusal wrote no member row');
select is(pg_temp.accepted('11111111-0000-0000-0000-000000000111'), false, 'and did not accept the invite');
select pg_temp.act_auth('00000000-0000-0000-0000-000000000113');
select is(public.my_has_password(), true, 'my_has_password: true with a password (and only about the caller)');
select lives_ok($$select * from public.accept_invite('11111111-0000-0000-0000-000000000113', 'Has Pw')$$, 'accept: fine once the user has a password');
reset role; set local role anon;
select throws_ok($$select public.my_has_password()$$, '42501', null, 'my_has_password: anon is refused');
reset role;
select ok(not has_function_privilege('authenticated', 'private.has_password(uuid)', 'execute'), 'the private helper is not callable by clients');

-- ================================================================== invited users: GoTrue's temporary hash (GH #119)
-- An invited user (invited_at set) has a random temp hash from GoTrue; only the password_set flag counts.
insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, encrypted_password, invited_at, raw_user_meta_data) values
  ('00000000-0000-0000-0000-000000000121', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tmp-noflag@inv.local', now(), extensions.crypt('temp-random', extensions.gen_salt('bf')), now(), '{}'),
  ('00000000-0000-0000-0000-000000000122', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tmp-flag@inv.local', now(), extensions.crypt('temp-random', extensions.gen_salt('bf')), now(), '{"password_set": "true"}'),
  ('00000000-0000-0000-0000-000000000123', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'plain@inv.local', now(), extensions.crypt('Right-pass-1', extensions.gen_salt('bf')), null, '{}'),
  ('00000000-0000-0000-0000-000000000124', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tmp-false@inv.local', now(), extensions.crypt('temp-random', extensions.gen_salt('bf')), now(), '{"password_set": "false"}'),
  ('00000000-0000-0000-0000-000000000125', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tmp-other@inv.local', now(), extensions.crypt('temp-random', extensions.gen_salt('bf')), now(), '{"password_set": "yes"}'),
  ('00000000-0000-0000-0000-000000000126', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tmp-bool@inv.local', now(), extensions.crypt('temp-random', extensions.gen_salt('bf')), now(), '{"password_set": true}'),
  ('00000000-0000-0000-0000-000000000127', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'flag-nohash@inv.local', now(), '', now(), '{"password_set": "true"}');
insert into public.tenant_invites (id, tenant_id, email, sent_at, expires_at) values
  ('11111111-0000-0000-0000-000000000121', 'cccccccc-0000-0000-0000-000000000021', 'tmp-noflag@inv.local', now(), now() + interval '7 days'),
  ('11111111-0000-0000-0000-000000000122', 'cccccccc-0000-0000-0000-000000000021', 'tmp-flag@inv.local', now(), now() + interval '7 days');
select pg_temp.act_auth('00000000-0000-0000-0000-000000000121');
select is(public.my_has_password(), false, 'invited user with the temp hash and no flag: no password yet');
select throws_ok($$select * from public.accept_invite('11111111-0000-0000-0000-000000000121', 'Tmp Noflag')$$, 'IV009', 'invite_password_required', 'accept: refused for an invited user who has not set a password');
reset role; select pg_temp.act_auth('00000000-0000-0000-0000-000000000122');
select is(public.my_has_password(), true, 'invited user with password_set = true: has a password');
select lives_ok($$select * from public.accept_invite('11111111-0000-0000-0000-000000000122', 'Tmp Flag')$$, 'accept: fine once the flag is set');
reset role; select pg_temp.act_auth('00000000-0000-0000-0000-000000000123');
select is(public.my_has_password(), true, 'non-invited user with a password: true (invited_at null)');
reset role; select pg_temp.act_auth('00000000-0000-0000-0000-000000000124');
select is(public.my_has_password(), false, 'invited user with password_set = false: false');
reset role; select pg_temp.act_auth('00000000-0000-0000-0000-000000000125');
select is(public.my_has_password(), false, 'invited user with password_set = other string: false');
reset role; select pg_temp.act_auth('00000000-0000-0000-0000-000000000126');
select is(public.my_has_password(), true, 'invited user with a JSON boolean true (what updateUser data { password_set: true } stores): true');
reset role; select pg_temp.act_auth('00000000-0000-0000-0000-000000000127');
select is(public.my_has_password(), false, 'the flag alone, with no hash: false');
reset role;

-- ================================================================== my_open_invites
-- fresh invites for the isolation checks (the earlier ones were consumed)
insert into public.tenant_invites (tenant_id, email, sent_at, expires_at, accepted_at, revoked_at) values
  ('bbbbbbbb-0000-0000-0000-000000000021', 'twice@inv.local', now(), now() + interval '3 days', null, null),
  ('cccccccc-0000-0000-0000-000000000021', 'twice@inv.local', null, null, null, null),
  ('dddddddd-0000-0000-0000-000000000021', 'twice@inv.local', now(), now() + interval '3 days', null, null),
  ('aaaaaaaa-0000-0000-0000-000000000021', 'twice@inv.local', now() - interval '9 days', now() - interval '2 days', null, null);
-- (tenant A: the expired one above must not clash with the accepted one: that row is closed, this one is open)
-- the mixed-case account (New.Owner@Inv.Local) is matched ignoring case here too
insert into public.tenant_invites (tenant_id, email, sent_at, expires_at) values
  ('cccccccc-0000-0000-0000-000000000021', 'new.owner@inv.local', now(), now() + interval '2 days');
select pg_temp.act_auth('00000000-0000-0000-0000-000000000101');
select is((select tenant_slug from public.my_open_invites()), 'inv-c', 'my_open_invites: the email is matched ignoring case');
reset role;
select pg_temp.act_auth('00000000-0000-0000-0000-00000000010c');
select results_eq($$select tenant_slug, tenant_name from public.my_open_invites()$$, $$values ('inv-b', 'Inv B')$$,
  'my_open_invites: only the open, sent, unexpired invite for my email at a real restaurant (not unsent, expired, accepted, or demo)');
select ok((select expires_at > now() + interval '2 days' from public.my_open_invites()), 'my_open_invites: carries the expiry');
select is((select count(*)::int from public.my_open_invites() where id in ('11111111-0000-0000-0000-000000000001', '11111111-0000-0000-0000-000000000006')), 0, 'my_open_invites: never someone else''s invites');
reset role; select pg_temp.act_auth('00000000-0000-0000-0000-000000000109');
select is((select tenant_slug from public.my_open_invites()), 'inv-b', 'my_open_invites: the other user sees their own invite, and only that one');
reset role; select pg_temp.act_auth('00000000-0000-0000-0000-0000000000f2');
select is((select count(*)::int from public.my_open_invites()), 0, 'my_open_invites: a user with no invites sees none');
reset role; select pg_temp.act_auth('00000000-0000-0000-0000-000000000102');
select is((select count(*)::int from public.my_open_invites()), 0, 'my_open_invites: an unverified email sees none, though an invite matches it');
reset role; select pg_temp.act_auth('00000000-0000-0000-0000-000000000108');
select is((select count(*)::int from public.my_open_invites()), 0, 'my_open_invites: a demo-only account sees none');
select throws_ok($$select * from public.tenant_invites$$, '42501', null, 'the invitee still has no table access to tenant_invites');
reset role; set local role anon;
select throws_ok($$select * from public.my_open_invites()$$, '42501', null, 'my_open_invites: anon is refused');
reset role;

-- ================================================================== e2e_drop_tenant (fixtures only)
-- supabase test db runs with supabase/seed-fixtures.sql loaded. The function must never be in a migration (CI greps).
select has_function('public', 'e2e_drop_tenant', array['text'], 'e2e_drop_tenant exists in the fixtures');
select ok(not has_function_privilege('anon', 'public.e2e_drop_tenant(text)', 'execute')
      and not has_function_privilege('authenticated', 'public.e2e_drop_tenant(text)', 'execute')
      and has_function_privilege('service_role', 'public.e2e_drop_tenant(text)', 'execute'), 'e2e_drop_tenant: service_role only');
-- a run- restaurant with data in every kind of table, next to a bystander
insert into public.tenants (id, slug, name, plan_code) values
  ('eeeeeeee-0000-0000-0000-000000000021', 'run-drop-1', 'Run Drop 1', 'full'),
  ('eeeeeeee-0000-0000-0000-000000000022', 'run-demo-like', 'Run Demo Like', 'full');
update public.tenants set is_demo = true where id = 'eeeeeeee-0000-0000-0000-000000000022';
insert into public.areas (id, tenant_id, name) values
  ('eeeeeeee-0000-0000-0000-0000000000a1', 'eeeeeeee-0000-0000-0000-000000000021', 'Hall');
insert into public.dining_tables (id, tenant_id, area_id, label, seats) values
  ('eeeeeeee-0000-0000-0000-0000000000d1', 'eeeeeeee-0000-0000-0000-000000000021', 'eeeeeeee-0000-0000-0000-0000000000a1', 'T1', 4);
insert into public.menu_categories (id, tenant_id, name) values ('eeeeeeee-0000-0000-0000-0000000000c1', 'eeeeeeee-0000-0000-0000-000000000021', 'Mains');
insert into public.menu_items (id, tenant_id, category_id, name, price_minor) values
  ('eeeeeeee-0000-0000-0000-0000000000e1', 'eeeeeeee-0000-0000-0000-000000000021', 'eeeeeeee-0000-0000-0000-0000000000c1', 'Soup', 1500);
insert into public.opening_hours (tenant_id, weekday, opens_at, closes_at) values ('eeeeeeee-0000-0000-0000-000000000021', 1, '09:00', '17:00');
insert into public.tenant_members (tenant_id, user_id, role) values ('eeeeeeee-0000-0000-0000-000000000021', '00000000-0000-0000-0000-000000000109', 'owner');
insert into public.orders (id, tenant_id, table_id, status, guest_count, opened_by, closed_at) values
  ('eeeeeeee-0000-0000-0000-0000000000f1', 'eeeeeeee-0000-0000-0000-000000000021', 'eeeeeeee-0000-0000-0000-0000000000d1', 'closed', 2, '00000000-0000-0000-0000-000000000109', now());
insert into public.order_lines (id, tenant_id, order_id, menu_item_id, name, unit_price_minor, currency, station, quantity, status, send_batch, client_key, sent_at) values
  ('eeeeeeee-0000-0000-0000-0000000000b1', 'eeeeeeee-0000-0000-0000-000000000021', 'eeeeeeee-0000-0000-0000-0000000000f1', 'eeeeeeee-0000-0000-0000-0000000000e1', 'Soup', 1500, 'RON', 'kitchen', 1, 'served', 1, gen_random_uuid(), now());
insert into public.payments (id, tenant_id, order_id, amount_minor, method, client_key, created_by) values
  ('eeeeeeee-0000-0000-0000-0000000000b2', 'eeeeeeee-0000-0000-0000-000000000021', 'eeeeeeee-0000-0000-0000-0000000000f1', 1500, 'cash', gen_random_uuid(), '00000000-0000-0000-0000-000000000109');
insert into public.payment_lines (tenant_id, payment_id, order_line_id, quantity) values
  ('eeeeeeee-0000-0000-0000-000000000021', 'eeeeeeee-0000-0000-0000-0000000000b2', 'eeeeeeee-0000-0000-0000-0000000000b1', 1);
insert into public.tenant_invites (tenant_id, email, sent_at, expires_at, accepted_at) values
  ('eeeeeeee-0000-0000-0000-000000000021', 'ran@inv.local', now(), now() + interval '7 days', now());
insert into private.order_counters (tenant_id, last_number) values ('eeeeeeee-0000-0000-0000-000000000021', 5) on conflict (tenant_id) do update set last_number = 5;
insert into private.admin_audit (admin_user_id, action, tenant_id) values ('00000000-0000-0000-0000-0000000000f1', 'create_tenant', 'eeeeeeee-0000-0000-0000-000000000021');

select pg_temp.act_auth('00000000-0000-0000-0000-0000000000f1');
select throws_ok($$select public.e2e_drop_tenant('run-drop-1')$$, '42501', null, 'e2e_drop_tenant: an authenticated user (even the admin) is refused');
reset role; set local role anon;
select throws_ok($$select public.e2e_drop_tenant('run-drop-1')$$, '42501', null, 'e2e_drop_tenant: anon is refused');
reset role; select pg_temp.act('00000000-0000-0000-0000-0000000000f1');
select throws_ok($$select public.e2e_drop_tenant('bistro')$$, '42501', 'forbidden', 'e2e_drop_tenant: refuses the demo slug (no run- prefix)');
select throws_ok($$select public.e2e_drop_tenant('barul-vechi')$$, '42501', 'forbidden', 'e2e_drop_tenant: refuses any slug without the run- prefix');
select throws_ok($$select public.e2e_drop_tenant('inv-a')$$, '42501', 'forbidden', 'e2e_drop_tenant: refuses a real restaurant');
select throws_ok($$select public.e2e_drop_tenant('Run-drop-1')$$, '42501', 'forbidden', 'e2e_drop_tenant: the prefix is case-sensitive');
select throws_ok($$select public.e2e_drop_tenant('run%')$$, '42501', null, 'e2e_drop_tenant: a wildcard is not a slug');
select throws_ok($$select public.e2e_drop_tenant(null)$$, '42501', 'forbidden', 'e2e_drop_tenant: null slug');
select throws_ok($$select public.e2e_drop_tenant('run-demo-like')$$, '42501', 'forbidden', 'e2e_drop_tenant: refuses a demo tenant even with the prefix');
select lives_ok($$select public.e2e_drop_tenant('run-no-such-tenant')$$, 'e2e_drop_tenant: an unknown run- slug is a no-op');
reset role;
select is((select count(*)::int from public.tenants where slug in ('run-drop-1', 'run-demo-like', 'bistro', 'inv-a')), 4, 'the refusals dropped nothing');
select pg_temp.act('00000000-0000-0000-0000-0000000000f1');
select lives_ok($$select public.e2e_drop_tenant('run-drop-1')$$, 'e2e_drop_tenant: drops a run- restaurant that has data everywhere');
select lives_ok($$select public.e2e_drop_tenant('run-drop-1')$$, 'e2e_drop_tenant: and a second call is a no-op');
reset role;
select is((select count(*)::int from public.tenants where slug = 'run-drop-1'), 0, 'the restaurant is gone');
select is(
  (select coalesce(sum((xpath('/row/c/text()', query_to_xml(format('select count(*) as c from %I.%I where tenant_id = %L', n.nspname, c.relname, 'eeeeeeee-0000-0000-0000-000000000021'), false, true, '')))[1]::text::int), 0)::int
   from pg_class c join pg_namespace n on n.oid = c.relnamespace
   join pg_attribute a on a.attrelid = c.oid and a.attname = 'tenant_id' and not a.attisdropped
   where n.nspname in ('public', 'private') and c.relkind in ('r', 'p')),
  0, 'no table in public or private holds a row of it any more');
select is((select count(*)::int from public.tenants where slug in ('run-demo-like', 'inv-a', 'inv-b', 'bistro')), 4, 'the other restaurants are untouched');
select is((select count(*)::int from public.tenant_members where tenant_id = 'aaaaaaaa-0000-0000-0000-000000000021'), 4, 'and so are their members');
select is((select count(*)::int from auth.users where id = '00000000-0000-0000-0000-000000000109'), 1, 'users are not tenant data and stay');

select * from finish();
rollback;
