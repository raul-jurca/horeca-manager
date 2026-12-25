-- Spec 009 amendment 2 (AC 13-20): create, update and delete restaurants, owner invites, plan assignment, the
-- audit log, and the isolation of tenant_invites.
begin;
select no_plan();

-- ================================================================== fixtures (as postgres)
insert into auth.users (id, instance_id, aud, role, email) values
  ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'owner-a@test.local'),
  ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'mgr-a@test.local'),
  ('00000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'waiter-a@test.local'),
  ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'mgr-b@test.local'),
  ('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'mgr-demo@test.local'),
  ('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'admin@test.local'),
  ('00000000-0000-0000-0000-0000000000f2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'nobody@test.local'),
  ('00000000-0000-0000-0000-0000000000f3', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'invitee@test.local');
insert into private.platform_admins (user_id) values ('00000000-0000-0000-0000-0000000000f1');
insert into public.tenants (id, slug, name, plan_code, is_demo) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'tenant-a', 'Tenant A', 'full', false),
  ('bbbbbbbb-0000-0000-0000-000000000001', 'tenant-b', 'Tenant B', 'full', false),
  ('dddddddd-0000-0000-0000-000000000001', 'tenant-demo', 'Tenant Demo', 'menu', true);
insert into public.tenant_members (tenant_id, user_id, role) values
  ('aaaaaaaa-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000c1', 'owner'),
  ('aaaaaaaa-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1', 'manager'),
  ('aaaaaaaa-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a2', 'waiter'),
  ('bbbbbbbb-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000b1', 'manager'),
  ('dddddddd-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000d1', 'manager');
insert into public.areas (id, tenant_id, name) values
  ('aaaaaaaa-0000-0000-0000-0000000000a1', 'aaaaaaaa-0000-0000-0000-000000000001', 'Hall A'),
  ('bbbbbbbb-0000-0000-0000-0000000000a1', 'bbbbbbbb-0000-0000-0000-000000000001', 'Hall B');

-- act_auth: a signed-in user (RLS applies). act: the server-only service client (spec 010 AC 11): the admin
-- functions are callable by service_role only, and take the admin's user id. who() is the id of the last persona.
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
-- lookups that work whatever the caller's role is
create function pg_temp.tid(p_slug text) returns uuid language sql security definer as
  $$ select id from public.tenants where slug = p_slug $$;
create function pg_temp.iid(p_slug text, p_email text) returns uuid language sql security definer as
  $$ select i.id from public.tenant_invites i join public.tenants t on t.id = i.tenant_id
     where t.slug = p_slug and i.email = p_email and i.revoked_at is null and i.accepted_at is null $$;
create function pg_temp.msgs(p_topic text) returns int language sql security definer as
  $$ select count(*)::int from realtime.messages where topic = p_topic and event = 'plan' $$;
create function pg_temp.audits(p_action text) returns int language sql security definer as
  $$ select count(*)::int from private.admin_audit where action = p_action $$;
create function pg_temp.audit_for(p_tenant uuid) returns int language sql security definer as
  $$ select count(*)::int from private.admin_audit where tenant_id = p_tenant $$;
create function pg_temp.slug_of(p_tenant uuid) returns text language sql security definer as
  $$ select slug from public.tenants where id = p_tenant $$;
create temp table ctx (k text primary key, v text);
grant all on ctx to public;

-- ================================================================== non-admins: 42501 everywhere
-- the tenant's own owner, a user who is nothing, and anon
create function pg_temp.calls() returns text[] language sql as $$
  select array[
    $q$select public.admin_create_tenant(pg_temp.who(), 'Nope', 'nope-slug', 'Europe/Bucharest', 'RON', 'menu')$q$,
    $q$select public.admin_update_tenant(pg_temp.who(), 'aaaaaaaa-0000-0000-0000-000000000001', 'Hacked', 'UTC')$q$,
    $q$select public.admin_delete_tenant(pg_temp.who(), 'aaaaaaaa-0000-0000-0000-000000000001')$q$,
    $q$select public.admin_invite_owner(pg_temp.who(), 'aaaaaaaa-0000-0000-0000-000000000001', 'me@test.local')$q$,
    $q$select public.admin_revoke_invite(pg_temp.who(), 'aaaaaaaa-0000-0000-0000-000000000001')$q$,
    $q$select public.admin_reissue_invite(pg_temp.who(), 'aaaaaaaa-0000-0000-0000-000000000001')$q$,
    $q$select public.admin_list_invites(pg_temp.who(), 'aaaaaaaa-0000-0000-0000-000000000001')$q$,
    $q$select public.admin_set_tenant_plan(pg_temp.who(), 'aaaaaaaa-0000-0000-0000-000000000001', 'full')$q$,
    $q$select public.admin_plan_usage(pg_temp.who(), 'aaaaaaaa-0000-0000-0000-000000000001')$q$,
    $q$select public.admin_tenant_audit(pg_temp.who(), 'aaaaaaaa-0000-0000-0000-000000000001')$q$,
    $q$select public.admin_list_tenants(pg_temp.who())$q$,
    $q$select public.admin_list_tenants(pg_temp.who(), 'a', 10, 0)$q$];
$$;
select pg_temp.act('00000000-0000-0000-0000-0000000000c1');
select throws_ok(c, '42501', null, 'the tenant''s own owner is refused: ' || c) from unnest(pg_temp.calls()) c;
reset role; select pg_temp.act('00000000-0000-0000-0000-0000000000f2');
select throws_ok(c, '42501', null, 'a non-admin is refused: ' || c) from unnest(pg_temp.calls()) c;
reset role; select pg_temp.act('00000000-0000-0000-0000-0000000000d1');
select throws_ok(c, '42501', null, 'a demo tenant''s manager is refused: ' || c) from unnest(pg_temp.calls()) c;
reset role; set local role anon;
select throws_ok(c, '42501', null, 'anon is refused: ' || c) from unnest(pg_temp.calls()) c;
reset role;
select is((select count(*)::int from private.admin_audit), 0, 'refused calls wrote no audit row');
select is((select plan_code from public.tenants where id = 'aaaaaaaa-0000-0000-0000-000000000001'), 'full', 'and changed nothing');

-- ================================================================== grants and RLS
select is((select relrowsecurity from pg_class where oid = 'public.tenant_invites'::regclass), true, 'tenant_invites has RLS enabled');
select is((select count(*)::int from pg_policies where schemaname = 'public' and tablename = 'tenant_invites'), 0, 'and no policy at all (no member policy)');
select is((select count(*)::int from information_schema.role_table_grants
           where table_schema = 'public' and table_name = 'tenant_invites' and grantee in ('anon', 'authenticated', 'public', 'PUBLIC')), 0, 'tenant_invites has no client grant');
select is((select count(*)::int from information_schema.role_table_grants
           where table_schema = 'private' and table_name = 'admin_audit' and grantee in ('anon', 'authenticated', 'public', 'PUBLIC')), 0, 'admin_audit has no client grant');
select is((select count(*)::int from pg_policies where schemaname = 'private' and tablename = 'admin_audit'), 0, 'admin_audit has no policy');
select is((select count(*)::int from information_schema.role_column_grants
           where table_schema = 'public' and table_name = 'tenant_invites' and grantee in ('anon', 'authenticated')), 0, 'tenant_invites has no column grant either');
select is(
  (select bool_and(not has_function_privilege('anon', p.oid, 'execute') and not has_function_privilege('authenticated', p.oid, 'execute') and has_function_privilege('service_role', p.oid, 'execute'))
   from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in (
     'admin_create_tenant', 'admin_update_tenant', 'admin_delete_tenant', 'admin_invite_owner', 'admin_revoke_invite',
     'admin_reissue_invite', 'admin_list_invites', 'admin_set_tenant_plan', 'admin_plan_usage', 'admin_tenant_audit', 'admin_list_tenants')),
  true, 'every admin function: only service_role may execute (spec 010 AC 11)');
select is(
  (select count(*)::int from pg_proc p where p.pronamespace = 'private'::regnamespace
     and p.proname in ('is_reserved_slug', 'tenant_has_rows', 'notify_plan')
     and (has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('anon', p.oid, 'execute'))),
  0, 'the private helpers are not callable by clients');
select is(
  (select bool_and(p.prosecdef and p.proconfig @> array['search_path=""'])
   from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'admin\_%'),
  true, 'every admin function is security definer with search_path ''''');

-- the emptiness check scans tables by their tenant_id column: every foreign key to tenants must be on one
select is((select count(*)::int from pg_constraint c
           where c.contype = 'f' and c.confrelid = 'public.tenants'::regclass
             and (c.connamespace not in ('public'::regnamespace, 'private'::regnamespace)
               or not exists (select 1 from pg_attribute a where a.attrelid = c.conrelid and a.attnum = any (c.conkey) and a.attname = 'tenant_id'))), 0,
  'every foreign key to tenants is on a tenant_id column of a public or private table');

-- ================================================================== reserved slugs
select is((select bool_and(private.is_reserved_slug(s)) from unnest(array['www', 'dashboard', 'api', 'admin', 'app', 'r', 'auth', 'login', 'demo', 'e2e-x', 'e2e-run-1']) s), true, 'reserved slugs');
select is((select bool_or(private.is_reserved_slug(s)) from unnest(array['bistro', 'e2e', 'apps', 'my-demo', 'run-e2e-1', 'rr']) s), false, 'other slugs are not reserved');

-- ================================================================== admin_create_tenant
select pg_temp.act('00000000-0000-0000-0000-0000000000f1');
insert into ctx select 'created', row_to_json(public.admin_create_tenant(pg_temp.who(), '  Casa Noua  ', 'casa-noua', 'Europe/Bucharest', 'RON', 'menu'))::text;
select is((select (v::json->>'name') from ctx where k = 'created'), 'Casa Noua', 'create: the name is trimmed');
select is((select (v::json->>'is_demo') from ctx where k = 'created'), 'false', 'create: not a demo tenant');
select is((select (v::json->>'plan_code') from ctx where k = 'created'), 'menu', 'create: the chosen plan');
select is((select (v::json->>'currency_symbol') from ctx where k = 'created'), 'lei', 'create: RON gets "lei"');
select is((select (v::json->>'decimal_separator') || (v::json->>'symbol_position') from ctx where k = 'created'), ',suffix', 'create: RON gets the default money format (42,00 lei)');
reset role;
select is((select count(*)::int from public.tenant_members where tenant_id = pg_temp.tid('casa-noua')), 0, 'create: no members');
select is((select count(*)::int from public.areas where tenant_id = pg_temp.tid('casa-noua')) + (select count(*)::int from public.menu_items where tenant_id = pg_temp.tid('casa-noua')) + (select count(*)::int from public.opening_hours where tenant_id = pg_temp.tid('casa-noua')), 0, 'create: no areas, menu items or hours');
select is(pg_temp.audit_for(pg_temp.tid('casa-noua')), 1, 'create: one audit row');
select is((select details->>'slug' from private.admin_audit where action = 'create_tenant' and tenant_id = pg_temp.tid('casa-noua')), 'casa-noua', 'create: the audit row keeps the slug');
select is((select admin_user_id from private.admin_audit where action = 'create_tenant' and tenant_id = pg_temp.tid('casa-noua')), '00000000-0000-0000-0000-0000000000f1'::uuid, 'create: and the admin');

select pg_temp.act('00000000-0000-0000-0000-0000000000f1');
insert into ctx select 'eur', row_to_json(public.admin_create_tenant(pg_temp.who(), 'Maison', 'maison-eur', 'Europe/Paris', 'EUR', 'full'))::text;
select is((select (v::json->>'currency_symbol') from ctx where k = 'eur'), 'EUR', 'create: another currency shows its ISO code as the symbol');
select is((select (v::json->>'currency') || (v::json->>'timezone') from ctx where k = 'eur'), 'EUREurope/Paris', 'create: currency and timezone are kept');

select throws_ok(format($$select public.admin_create_tenant(pg_temp.who(), 'X', %L, 'Europe/Bucharest', 'RON', 'menu')$$, s), 'AD003', null, 'reserved slug refused: ' || s)
  from unnest(array['www', 'dashboard', 'api', 'admin', 'app', 'auth', 'login', 'demo', 'e2e-run-1']) s; -- 'r' is also reserved but is too short to get this far
select throws_ok($$select public.admin_create_tenant(pg_temp.who(), 'X', 'casa-noua', 'Europe/Bucharest', 'RON', 'menu')$$, 'AD004', null, 'a taken slug is refused');
select throws_ok($$select public.admin_create_tenant(pg_temp.who(), 'X', 'tenant-a', 'Europe/Bucharest', 'RON', 'menu')$$, 'AD004', null, 'another taken slug is refused');
select throws_ok($$select public.admin_create_tenant(pg_temp.who(), 'X', 'bistro', 'Europe/Bucharest', 'RON', 'menu')$$, 'AD004', null, 'the seeded demo slug is taken');
select throws_ok(format($$select public.admin_create_tenant(pg_temp.who(), %L, %L, %L, %L, %L)$$, n, s, z, c, p), '22023', null, 'invalid: ' || coalesce(why, ''))
  from (values
    ('', 'valid-slug', 'Europe/Bucharest', 'RON', 'menu', 'empty name'),
    ('   ', 'valid-slug', 'Europe/Bucharest', 'RON', 'menu', 'blank name'),
    (repeat('n', 81), 'valid-slug', 'Europe/Bucharest', 'RON', 'menu', 'name of 81 characters'),
    ('X', 'ab', 'Europe/Bucharest', 'RON', 'menu', 'slug of 2 characters'),
    ('X', repeat('a', 41), 'Europe/Bucharest', 'RON', 'menu', 'slug of 41 characters'),
    ('X', 'Upper-Case', 'Europe/Bucharest', 'RON', 'menu', 'slug with capitals'),
    ('X', 'a--b', 'Europe/Bucharest', 'RON', 'menu', 'slug with a double hyphen'),
    ('X', '-abc', 'Europe/Bucharest', 'RON', 'menu', 'slug with a leading hyphen'),
    ('X', 'abc-', 'Europe/Bucharest', 'RON', 'menu', 'slug with a trailing hyphen'),
    ('X', 'ab_cd', 'Europe/Bucharest', 'RON', 'menu', 'slug with an underscore'),
    ('X', 'valid-slug', 'Mars/Base', 'RON', 'menu', 'unknown timezone'),
    ('X', 'valid-slug', 'EST', 'RON', 'menu', 'a timezone abbreviation'),
    ('X', 'valid-slug', 'Factory', 'RON', 'menu', 'the Factory zone'),
    ('X', 'valid-slug', 'posix/Europe/Paris', 'RON', 'menu', 'a posix/ alias'),
    ('X', 'valid-slug', 'Europe/Bucharest', 'ron', 'menu', 'lower-case currency'),
    ('X', 'valid-slug', 'Europe/Bucharest', 'XXX', 'menu', 'not an ISO currency'),
    ('X', 'valid-slug', 'Europe/Bucharest', 'RON', 'gold', 'unknown plan'),
    ('X', 'valid-slug', 'Europe/Bucharest', 'RON', null, 'no plan (there is no default)')
  ) as v(n, s, z, c, p, why);
select throws_ok($$select public.admin_create_tenant(pg_temp.who(), null, 'valid-slug', 'Europe/Bucharest', 'RON', 'menu')$$, '22023', null, 'null name');
select throws_ok($$select public.admin_create_tenant(pg_temp.who(), 'X', null, 'Europe/Bucharest', 'RON', 'menu')$$, '22023', null, 'null slug');
reset role;
select is((select count(*)::int from public.tenants where slug in ('valid-slug', 'www', 'demo')), 0, 'refused creates left no tenant');
select is(pg_temp.audits('create_tenant'), 2, 'only the two successful creates were audited');

-- ================================================================== admin_update_tenant
select pg_temp.act('00000000-0000-0000-0000-0000000000f1');
select is((select (public.admin_update_tenant(pg_temp.who(), pg_temp.tid('casa-noua'), 'Casa Noua SRL', 'Europe/London')).name), 'Casa Noua SRL', 'update: returns the new name');
reset role;
select is((select timezone || '/' || slug from public.tenants where id = pg_temp.tid('casa-noua')), 'Europe/London/casa-noua', 'update: timezone changed, slug unchanged');
select is(pg_temp.audit_for(pg_temp.tid('casa-noua')), 2, 'update: one more audit row');
select is((select details->>'name_from' from private.admin_audit where action = 'update_tenant' and tenant_id = pg_temp.tid('casa-noua')), 'Casa Noua', 'update: the audit row keeps the old name');
select pg_temp.act('00000000-0000-0000-0000-0000000000f1');
select throws_ok($$select public.admin_update_tenant(pg_temp.who(), pg_temp.tid('casa-noua'), '', 'UTC')$$, '22023', null, 'update: empty name refused');
select throws_ok($$select public.admin_update_tenant(pg_temp.who(), pg_temp.tid('casa-noua'), 'X', 'Nowhere/Land')$$, '22023', null, 'update: unknown timezone refused');
select throws_ok($$select public.admin_update_tenant(pg_temp.who(), pg_temp.tid('casa-noua'), 'X', 'EST')$$, '22023', null, 'update: a timezone abbreviation refused');
select lives_ok($$select public.admin_update_tenant(pg_temp.who(), pg_temp.tid('casa-noua'), 'Casa Noua SRL', 'UTC')$$, 'update: UTC is accepted');
select lives_ok($$select public.admin_update_tenant(pg_temp.who(), pg_temp.tid('casa-noua'), 'Casa Noua SRL', 'Europe/London')$$, 'update: and back to a region zone');
select throws_ok($$select public.admin_update_tenant(pg_temp.who(), '99999999-9999-9999-9999-999999999999', 'X', 'UTC')$$, 'AD001', null, 'update: unknown tenant');
select throws_ok($$select public.admin_update_tenant(pg_temp.who(), null, 'X', 'UTC')$$, '22023', null, 'update: null tenant');
reset role;
select is(pg_temp.audit_for(pg_temp.tid('casa-noua')), 4, 'update: refused calls wrote no audit row (create, 3 updates)');

-- ================================================================== invites
select pg_temp.act('00000000-0000-0000-0000-0000000000f1');
select is((select (public.admin_invite_owner(pg_temp.who(), pg_temp.tid('casa-noua'), '  New.Owner@Test.Local ')).email), 'new.owner@test.local', 'invite: the email is lower-cased and trimmed');
select throws_ok($$select public.admin_invite_owner(pg_temp.who(), pg_temp.tid('casa-noua'), 'NEW.owner@test.local')$$, 'AD006', null, 'invite: one open invite per tenant and email (any case)');
select throws_ok($$select public.admin_invite_owner(pg_temp.who(), pg_temp.tid('casa-noua'), 'not-an-email')$$, '22023', null, 'invite: a bad email is refused');
select throws_ok($$select public.admin_invite_owner(pg_temp.who(), pg_temp.tid('casa-noua'), 'a b@test.local')$$, '22023', null, 'invite: an email with a space is refused');
select throws_ok($$select public.admin_invite_owner(pg_temp.who(), '99999999-9999-9999-9999-999999999999', 'x@test.local')$$, 'AD001', null, 'invite: unknown tenant');
select is((select state from public.admin_list_invites(pg_temp.who(), pg_temp.tid('casa-noua'))), 'open_unsent', 'invite: listed as open, not sent');
select is((select (public.admin_invite_owner(pg_temp.who(), pg_temp.tid('casa-noua'), 'second@test.local')).role), 'owner', 'invite: co-owners are allowed (a second invite on the same restaurant)');
select is((select (public.admin_invite_owner(pg_temp.who(), pg_temp.tid('tenant-a'), 'second@test.local')).role), 'owner', 'invite: a restaurant that already has an owner can invite one more');
select is((select (public.admin_invite_owner(pg_temp.who(), pg_temp.tid('tenant-b'), 'second@test.local')).tenant_id), 'bbbbbbbb-0000-0000-0000-000000000001'::uuid, 'invite: the same email may be invited to another restaurant');
reset role;
select is(pg_temp.audits('invite_owner'), 4, 'invite: one audit row per invite');
select is((select count(*)::int from public.tenant_invites where tenant_id = pg_temp.tid('casa-noua')), 2, 'invite: refused calls inserted nothing');
-- an unsent invite has no expiry, so however old it is it is never Expired
update public.tenant_invites set created_at = now() - interval '400 days' where tenant_id = pg_temp.tid('casa-noua');
select pg_temp.act('00000000-0000-0000-0000-0000000000f1');
select is((select state from public.admin_list_invites(pg_temp.who(), pg_temp.tid('casa-noua')) where email = 'new.owner@test.local'), 'open_unsent', 'an unsent invite is never expired, however old');
select throws_ok($$select public.admin_invite_owner(pg_temp.who(), pg_temp.tid('casa-noua'), 'new.owner@test.local')$$, 'AD006', null, 'and it still blocks a second one');
reset role;
-- spec 010 sends it: sent_at set, expires 7 days later
update public.tenant_invites set sent_at = now(), expires_at = now() + interval '7 days' where tenant_id = pg_temp.tid('casa-noua') and email = 'new.owner@test.local';
select pg_temp.act('00000000-0000-0000-0000-0000000000f1');
select is((select state from public.admin_list_invites(pg_temp.who(), pg_temp.tid('casa-noua')) where email = 'new.owner@test.local'), 'open_sent', 'a sent invite before its expiry is Open');
select throws_ok($$select public.admin_invite_owner(pg_temp.who(), pg_temp.tid('casa-noua'), 'new.owner@test.local')$$, 'AD006', null, 'a sent, unexpired invite blocks a new one');
reset role;
update public.tenant_invites set sent_at = now() - interval '8 days', expires_at = now() - interval '1 day' where tenant_id = pg_temp.tid('casa-noua') and email = 'new.owner@test.local';
select pg_temp.act('00000000-0000-0000-0000-0000000000f1');
select is((select state from public.admin_list_invites(pg_temp.who(), pg_temp.tid('casa-noua')) where email = 'new.owner@test.local'), 'expired', 'a sent invite past its expiry is Expired');
select is((select count(*)::int from public.admin_list_tenants(pg_temp.who(), 'casa-noua') where owner_state = 'invite_open'), 1, 'the list: the other open invite keeps "invite_open"');
insert into ctx select 'reinvite', (public.admin_invite_owner(pg_temp.who(), pg_temp.tid('casa-noua'), 'new.owner@test.local')).id::text;
select is((select count(*)::int from public.admin_list_invites(pg_temp.who(), pg_temp.tid('casa-noua')) where email = 'new.owner@test.local' and state = 'open_unsent'), 1, 'an expired invite can be re-issued: the new one is open');
select is((select count(*)::int from public.admin_list_invites(pg_temp.who(), pg_temp.tid('casa-noua')) where email = 'new.owner@test.local' and state = 'revoked'), 1, 'and the expired one is now Revoked');
reset role;
select is((select jsonb_array_length(details->'revoked_expired_invite_ids') from private.admin_audit where action = 'invite_owner' and details->>'invite_id' = (select v from ctx where k = 'reinvite')), 1, 'the invite audit row records the expired invite it revoked');
select is((select count(*)::int from private.admin_audit where action = 'invite_owner' and tenant_id = pg_temp.tid('casa-noua') and jsonb_array_length(details->'revoked_expired_invite_ids') = 0), 2, 'and ordinary invites record none');
select pg_temp.act_auth('00000000-0000-0000-0000-0000000000f1');
reset role;
select is((select count(*)::int from public.tenant_invites where tenant_id = pg_temp.tid('casa-noua') and email = 'new.owner@test.local' and accepted_at is null and revoked_at is null), 1, 'exactly one open row per tenant and email');
select throws_ok($$insert into public.tenant_invites (tenant_id, email) values (pg_temp.tid('casa-noua'), 'new.owner@test.local')$$, '23505', null, 'the unique index itself refuses a second open row');
select throws_ok($$insert into public.tenant_invites (tenant_id, email) values (pg_temp.tid('casa-noua'), 'Mixed@Test.Local')$$, '23514', null, 'a table check refuses an email that is not lower-case');
select throws_ok($$insert into public.tenant_invites (tenant_id, email, role) values (pg_temp.tid('casa-noua'), 'x@test.local', 'admin')$$, '23514', null, 'only the staff roles can be invited (spec 006: owner, manager, host, waiter)');
select throws_ok($$insert into public.tenant_invites (tenant_id, email, expires_at) values (pg_temp.tid('casa-noua'), 'y@test.local', now())$$, '23514', null, 'an expiry without a send is refused');

-- revoke and re-issue
select pg_temp.act('00000000-0000-0000-0000-0000000000f1');
select is((select (public.admin_revoke_invite(pg_temp.who(), pg_temp.iid('casa-noua', 'second@test.local'))).revoked_at is not null), true, 'revoke: sets revoked_at');
select throws_ok(format($$select public.admin_revoke_invite(pg_temp.who(), %L)$$, (select id from public.admin_list_invites(pg_temp.who(), pg_temp.tid('casa-noua')) where state = 'revoked' limit 1)), 'AD007', null, 'revoke: a revoked invite cannot be revoked again');
select throws_ok($$select public.admin_revoke_invite(pg_temp.who(), '99999999-9999-9999-9999-999999999999')$$, 'AD001', null, 'revoke: unknown invite');
select is((select count(*)::int from public.admin_list_invites(pg_temp.who(), pg_temp.tid('casa-noua')) where email = 'second@test.local' and state = 'revoked'), 1, 'revoke: listed as Revoked');
select is((select (public.admin_invite_owner(pg_temp.who(), pg_temp.tid('casa-noua'), 'second@test.local')).revoked_at is null), true, 'a revoked pair can be invited again');
insert into ctx select 'old', pg_temp.iid('casa-noua', 'second@test.local')::text;
insert into ctx select 'new', (public.admin_reissue_invite(pg_temp.who(), pg_temp.iid('casa-noua', 'second@test.local'))).id::text;
select isnt((select v from ctx where k = 'new'), (select v from ctx where k = 'old'), 'reissue: a new row');
select is((select state from public.admin_list_invites(pg_temp.who(), pg_temp.tid('casa-noua')) where id = (select v::uuid from ctx where k = 'old')), 'revoked', 'reissue: the old row is revoked');
select is((select state from public.admin_list_invites(pg_temp.who(), pg_temp.tid('casa-noua')) where id = (select v::uuid from ctx where k = 'new')), 'open_unsent', 'reissue: the new row is open');
select throws_ok(format($$select public.admin_reissue_invite(pg_temp.who(), %L)$$, (select v from ctx where k = 'old')), 'AD007', null, 'reissue: only an open invite can be re-issued');
reset role;
select is(pg_temp.audits('revoke_invite'), 1, 'revoke: one audit row');
select is(pg_temp.audits('reissue_invite'), 1, 'reissue: one audit row');

-- an invite gives no access
insert into public.tenant_invites (tenant_id, email) values ('aaaaaaaa-0000-0000-0000-000000000001', 'invitee@test.local');
select pg_temp.act_auth('00000000-0000-0000-0000-0000000000f3');
select is((select count(*)::int from public.areas), 0, 'invited user sees no areas');
select is((select count(*)::int from public.tenant_members), 0, 'invited user sees no members');
select is((select count(*)::int from public.orders), 0, 'invited user sees no orders');
select throws_ok($$select * from public.tenant_invites$$, '42501', null, 'invited user cannot read tenant_invites (not even their own invite)');
select throws_ok($$insert into public.tenant_members (tenant_id, user_id, role) values ('aaaaaaaa-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000f3', 'owner')$$, '42501', null, 'invited user cannot make themselves a member');
select is((select count(*)::int from public.member_context('aaaaaaaa-0000-0000-0000-000000000001')), 0, 'invited user has no member context');
reset role;

-- isolation of tenant_invites
select pg_temp.act_auth('00000000-0000-0000-0000-0000000000c1');
select throws_ok($$select * from public.tenant_invites$$, '42501', null, 'owner of A cannot read tenant_invites');
select throws_ok($$insert into public.tenant_invites (tenant_id, email) values ('aaaaaaaa-0000-0000-0000-000000000001', 'own@test.local')$$, '42501', null, 'owner of A cannot insert an invite for A');
select throws_ok($$update public.tenant_invites set revoked_at = now()$$, '42501', null, 'owner of A cannot update invites');
select throws_ok($$delete from public.tenant_invites$$, '42501', null, 'owner of A cannot delete invites');
reset role; select pg_temp.act_auth('00000000-0000-0000-0000-0000000000b1');
select throws_ok($$select * from public.tenant_invites where tenant_id = 'aaaaaaaa-0000-0000-0000-000000000001'$$, '42501', null, 'tenant B cannot read A''s invites');
select throws_ok($$insert into public.tenant_invites (tenant_id, email) values ('aaaaaaaa-0000-0000-0000-000000000001', 'b@test.local')$$, '42501', null, 'tenant B cannot write A''s invites');
reset role; set local role anon;
select throws_ok($$select * from public.tenant_invites$$, '42501', null, 'anon cannot read tenant_invites');
select throws_ok($$insert into public.tenant_invites (tenant_id, email) values ('aaaaaaaa-0000-0000-0000-000000000001', 'anon@test.local')$$, '42501', null, 'anon cannot write tenant_invites');
reset role; select pg_temp.act_auth('00000000-0000-0000-0000-0000000000f1');
select throws_ok($$select * from public.tenant_invites$$, '42501', null, 'even the platform admin has no direct table access');
select throws_ok($$select * from private.admin_audit$$, '42501', null, 'nobody reads the audit log directly');
select is((select count(*)::int from public.areas), 0, 'the admin sees no tenant data: areas');
reset role;
-- invites of one tenant never show in another tenant's list
select pg_temp.act('00000000-0000-0000-0000-0000000000f1');
select is((select count(*)::int from public.admin_list_invites(pg_temp.who(), pg_temp.tid('tenant-b')) where tenant_id <> pg_temp.tid('tenant-b')), 0, 'admin_list_invites returns only the asked tenant');
select is((select count(*)::int from public.admin_list_invites(pg_temp.who(), pg_temp.tid('tenant-b'))), 1, 'tenant B has its one invite');
select throws_ok($$select public.admin_list_invites(pg_temp.who(), '99999999-9999-9999-9999-999999999999')$$, 'AD001', null, 'list invites: unknown tenant');
reset role;

-- ================================================================== plan
select pg_temp.act('00000000-0000-0000-0000-0000000000f1');
select is(public.admin_set_tenant_plan(pg_temp.who(), pg_temp.tid('casa-noua'), 'service'), 'service', 'plan: returns the new plan');
reset role;
select is((select plan_code from public.tenants where slug = 'casa-noua'), 'service', 'plan: updated');
select is(pg_temp.msgs('tenant:' || pg_temp.tid('casa-noua') || ':plan'), 1, 'plan: exactly one broadcast');
select is((select payload->>'plan_code' from realtime.messages where topic = 'tenant:' || pg_temp.tid('casa-noua') || ':plan' and event = 'plan'), 'service', 'plan: the payload carries the new plan');
select is((select private from realtime.messages where topic = 'tenant:' || pg_temp.tid('casa-noua') || ':plan' and event = 'plan'), true, 'plan: the broadcast is private');
select is((select details->>'from' || '>' || (details->>'to') from private.admin_audit where action = 'set_tenant_plan' and tenant_id = pg_temp.tid('casa-noua')), 'menu>service', 'plan: audit row with from and to');
select pg_temp.act('00000000-0000-0000-0000-0000000000f1');
select is(public.admin_set_tenant_plan(pg_temp.who(), pg_temp.tid('casa-noua'), 'service'), 'service', 'plan: the same plan again is a no-op');
reset role;
select is(pg_temp.msgs('tenant:' || pg_temp.tid('casa-noua') || ':plan'), 1, 'plan: and sends no second broadcast');
select is(pg_temp.audits('set_tenant_plan'), 1, 'plan: and writes no second audit row');
select pg_temp.act('00000000-0000-0000-0000-0000000000f1');
select throws_ok($$select public.admin_set_tenant_plan(pg_temp.who(), pg_temp.tid('casa-noua'), 'gold')$$, '22023', null, 'plan: unknown plan');
select throws_ok($$select public.admin_set_tenant_plan(pg_temp.who(), pg_temp.tid('casa-noua'), null)$$, '22023', null, 'plan: null plan');
select throws_ok($$select public.admin_set_tenant_plan(pg_temp.who(), '99999999-9999-9999-9999-999999999999', 'full')$$, 'AD001', null, 'plan: unknown tenant');
-- the demo tenant too, and the demo switch still works through the shared helper
select is(public.admin_set_tenant_plan(pg_temp.who(), pg_temp.tid('tenant-demo'), 'full'), 'full', 'plan: the demo tenant can be set by the admin');
reset role;
select is(pg_temp.msgs('tenant:dddddddd-0000-0000-0000-000000000001:plan'), 1, 'plan: one broadcast for the demo tenant');
select pg_temp.act_auth('00000000-0000-0000-0000-0000000000d1');
select is(public.set_demo_plan('dddddddd-0000-0000-0000-000000000001', 'service'), 'service', 'demo switch: set_demo_plan still works');
select lives_ok($$select public.notify_demo_plan('dddddddd-0000-0000-0000-000000000001')$$, 'demo switch: notify_demo_plan still works');
select throws_ok($$select public.notify_demo_plan('dddddddd-0000-0000-0000-000000000001')$$, 'PL003', null, 'demo switch: and keeps its once-per-change window');
reset role;
select is(pg_temp.msgs('tenant:dddddddd-0000-0000-0000-000000000001:plan'), 2, 'demo switch: one more broadcast (through private.notify_plan)');
select is((select payload->>'plan_code' from realtime.messages where topic = 'tenant:dddddddd-0000-0000-0000-000000000001:plan' and event = 'plan' order by inserted_at desc, id desc limit 1), 'service', 'demo switch: it carries the demo plan');
select pg_temp.act_auth('00000000-0000-0000-0000-0000000000a1');
select throws_ok($$select public.notify_demo_plan('aaaaaaaa-0000-0000-0000-000000000001')$$, 'PL004', null, 'demo switch: a manager cannot use it on a real tenant');
reset role;

-- usage
select pg_temp.act('00000000-0000-0000-0000-0000000000f1');
select is((select count(*)::int from public.admin_plan_usage(pg_temp.who(), pg_temp.tid('tenant-a'))), 3, 'usage: one row per plan');
select is((select staff_count || '/' || area_count from public.admin_plan_usage(pg_temp.who(), pg_temp.tid('tenant-a')) limit 1), '3/1', 'usage: staff = members, areas = areas');
select is((select max_staff || '/' || max_areas from public.admin_plan_usage(pg_temp.who(), pg_temp.tid('tenant-a')) where plan_code = 'menu'), '3/1', 'usage: Menu limits');
select is((select max_staff || '/' || max_areas from public.admin_plan_usage(pg_temp.who(), pg_temp.tid('tenant-a')) where plan_code = 'service'), '15/3', 'usage: Service limits');
select is((select max_staff is null and max_areas is null from public.admin_plan_usage(pg_temp.who(), pg_temp.tid('tenant-a')) where plan_code = 'full'), true, 'usage: Full is unlimited (null)');
select is((select plan_code from public.admin_plan_usage(pg_temp.who(), pg_temp.tid('tenant-a')) where is_current), 'full', 'usage: marks the current plan');
select is((select array_agg(plan_code order by sort_order) from public.admin_plan_usage(pg_temp.who(), pg_temp.tid('tenant-a'))), array['menu', 'service', 'full'], 'usage: in tier order');
select throws_ok($$select public.admin_plan_usage(pg_temp.who(), '99999999-9999-9999-9999-999999999999')$$, 'AD001', null, 'usage: unknown tenant');
reset role;

-- ================================================================== list
select pg_temp.act('00000000-0000-0000-0000-0000000000f1');
select lives_ok($$select * from public.admin_list_tenants(pg_temp.who())$$, 'list: a call with no search, limit or offset uses the defaults');
select is((select owner_state from public.admin_list_tenants(pg_temp.who(), 'tenant-a')), 'has_owner', 'list: a restaurant with an owner member');
select is((select owner_state from public.admin_list_tenants(pg_temp.who(), 'tenant-b')), 'invite_open', 'list: no owner but an open invite');
select is((select owner_state from public.admin_list_tenants(pg_temp.who(), 'maison-eur')), 'no_owner', 'list: nothing');
select is((select count(*)::int from public.admin_list_tenants(pg_temp.who(), 'tenant-')), 3, 'list: search by slug');
select is((select count(*)::int from public.admin_list_tenants(pg_temp.who(), 'CASA NOUA')), 1, 'list: search by name, case-insensitive');
select is((select count(*)::int from public.admin_list_tenants(pg_temp.who(), '%')), 0, 'list: % is not a wildcard in the search');
select is((select count(*)::int from public.admin_list_tenants(pg_temp.who(), '_')), 0, 'list: _ is not a wildcard in the search');
select is((select total_count from public.admin_list_tenants(pg_temp.who(), 'tenant-', 1, 0)), 3::bigint, 'list: total_count counts all matches, not the page');
select is((select count(*)::int from public.admin_list_tenants(pg_temp.who(), 'tenant-', 1, 2)), 1, 'list: offset pages through');
select is((select count(*)::int from public.admin_list_tenants(pg_temp.who(), 'tenant-', 2, 3)), 0, 'list: past the end is empty');
select is((select array_agg(slug order by created_at, id) = array_agg(slug) from public.admin_list_tenants(pg_temp.who())), true, 'list: oldest first');
select is((select count(*)::int from public.admin_list_tenants(pg_temp.who(), null, 1, 0)), 1, 'list: limit');
select throws_ok($$select * from public.admin_list_tenants(pg_temp.who(), null, 0, 0)$$, '22023', null, 'list: limit 0');
select throws_ok($$select * from public.admin_list_tenants(pg_temp.who(), null, 201, 0)$$, '22023', null, 'list: limit above 200');
select throws_ok($$select * from public.admin_list_tenants(pg_temp.who(), null, 50, -1)$$, '22023', null, 'list: negative offset');
reset role;

-- ================================================================== delete
-- an empty restaurant, with an open invite, is deleted
select pg_temp.act('00000000-0000-0000-0000-0000000000f1');
insert into ctx select 'del_id', (public.admin_create_tenant(pg_temp.who(), 'Greseala', 'greseala', 'Europe/Bucharest', 'RON', 'menu')).id::text;
select public.admin_invite_owner(pg_temp.who(), (select v::uuid from ctx where k = 'del_id'), 'oops@test.local');
select public.admin_invite_owner(pg_temp.who(), (select v::uuid from ctx where k = 'del_id'), 'oops2@test.local');
select lives_ok(format($$select public.admin_delete_tenant(pg_temp.who(), %L)$$, (select v from ctx where k = 'del_id')), 'delete: an empty restaurant (with open invites) is deleted');
reset role;
select is((select count(*)::int from public.tenants where slug = 'greseala'), 0, 'delete: the tenant is gone');
select is((select count(*)::int from public.tenant_invites where email like 'oops%'), 0, 'delete: and its invites');
select is((select count(*)::int from private.admin_audit where tenant_id = (select v::uuid from ctx where k = 'del_id')), 4, 'delete: the audit rows survive (create, 2 invites, delete)');
select is((select details->>'slug' || '|' || (details->>'name') from private.admin_audit where action = 'delete_tenant' and tenant_id = (select v::uuid from ctx where k = 'del_id')), 'greseala|Greseala', 'delete: the audit row keeps the slug and name');
select pg_temp.act('00000000-0000-0000-0000-0000000000f1');
select is((select count(*)::int from public.admin_tenant_audit(pg_temp.who(), (select v::uuid from ctx where k = 'del_id'))), 4, 'delete: admin_tenant_audit still shows them');
select lives_ok($$select public.admin_create_tenant(pg_temp.who(), 'Greseala 2', 'greseala', 'Europe/Bucharest', 'RON', 'menu')$$, 'delete: the slug is free again');
select throws_ok(format($$select public.admin_delete_tenant(pg_temp.who(), %L)$$, (select v from ctx where k = 'del_id')), 'AD001', null, 'delete: deleting it again is not_found');
select throws_ok($$select public.admin_delete_tenant(pg_temp.who(), null)$$, '22023', null, 'delete: null id');
reset role;

-- non-empty restaurants are refused, each for one kind of row
select pg_temp.act('00000000-0000-0000-0000-0000000000f1');
select public.admin_create_tenant(pg_temp.who(), 'Cu Zona', 'with-area', 'Europe/Bucharest', 'RON', 'full');
select public.admin_create_tenant(pg_temp.who(), 'Cu Masa', 'with-table', 'Europe/Bucharest', 'RON', 'full');
select public.admin_create_tenant(pg_temp.who(), 'Cu Meniu', 'with-menu', 'Europe/Bucharest', 'RON', 'full');
select public.admin_create_tenant(pg_temp.who(), 'Cu Orar', 'with-hours', 'Europe/Bucharest', 'RON', 'full');
select public.admin_create_tenant(pg_temp.who(), 'Cu Contor', 'with-counter', 'Europe/Bucharest', 'RON', 'full');
select public.admin_create_tenant(pg_temp.who(), 'Cu Membru', 'with-member', 'Europe/Bucharest', 'RON', 'full');
select public.admin_create_tenant(pg_temp.who(), 'Cu Invitat', 'with-accepted', 'Europe/Bucharest', 'RON', 'full');
reset role;
insert into public.areas (id, tenant_id, name) values
  ('eeeeeeee-0000-0000-0000-0000000000a1', pg_temp.tid('with-area'), 'Only area'),
  ('eeeeeeee-0000-0000-0000-0000000000a2', pg_temp.tid('with-table'), 'Hall');
insert into public.dining_tables (tenant_id, area_id, label, seats) values (pg_temp.tid('with-table'), 'eeeeeeee-0000-0000-0000-0000000000a2', 'T1', 2);
insert into public.menu_categories (tenant_id, name) values (pg_temp.tid('with-menu'), 'Starters');
insert into public.opening_hours (tenant_id, weekday, opens_at, closes_at) values (pg_temp.tid('with-hours'), 1, '09:00', '17:00');
insert into private.order_counters (tenant_id, last_number) values (pg_temp.tid('with-counter'), 1);
insert into public.tenant_members (tenant_id, user_id, role) values (pg_temp.tid('with-member'), '00000000-0000-0000-0000-0000000000f2', 'owner');
insert into public.tenant_invites (tenant_id, email, sent_at, expires_at, accepted_at) values (pg_temp.tid('with-accepted'), 'in@test.local', now(), now() + interval '7 days', now());

select pg_temp.act('00000000-0000-0000-0000-0000000000f1');
select throws_ok(format($$select public.admin_delete_tenant(pg_temp.who(), %L)$$, pg_temp.tid(s)), 'AD005', null, 'delete refused with tenant_not_empty: ' || why)
  from (values ('with-area', 'only one area'), ('with-table', 'a table (and its area)'), ('with-menu', 'only a menu category'),
               ('with-hours', 'only opening hours'), ('with-counter', 'an order counter that has issued a number'),
               ('with-member', 'only a member'), ('with-accepted', 'only an accepted invite'),
               ('tenant-a', 'a busy restaurant'), ('tenant-demo', 'the demo tenant')) as v(s, why);
reset role;
select is((select count(*)::int from public.tenants where slug in ('with-area', 'with-table', 'with-menu', 'with-hours', 'with-counter', 'with-member', 'with-accepted', 'tenant-a', 'tenant-demo')), 9, 'delete: every refused restaurant is still there');
select is((select count(*)::int from public.tenant_invites where tenant_id = pg_temp.tid('with-accepted')), 1, 'delete: a refused delete keeps the invites (nothing was half deleted)');
select is(pg_temp.audits('delete_tenant'), 1, 'delete: refused deletes wrote no audit row');
-- once the data is gone, the same restaurants can be deleted
delete from public.dining_tables where tenant_id = pg_temp.tid('with-table');
delete from public.areas where tenant_id in (pg_temp.tid('with-table'), pg_temp.tid('with-area'));
select pg_temp.act('00000000-0000-0000-0000-0000000000f1');
select lives_ok(format($$select public.admin_delete_tenant(pg_temp.who(), %L)$$, pg_temp.tid('with-area')), 'delete: succeeds once the only area is removed');
select lives_ok(format($$select public.admin_delete_tenant(pg_temp.who(), %L)$$, pg_temp.tid('with-table')), 'delete: succeeds once the table and area are removed');
reset role;
select is((select count(*)::int from public.tenants where slug in ('with-area', 'with-table')), 0, 'delete: both are gone');

-- create, change the currency, delete: the counter row set_tenant_currency creates does not block the undo
select pg_temp.act('00000000-0000-0000-0000-0000000000f1');
select public.admin_create_tenant(pg_temp.who(), 'Moneda', 'currency-oops', 'Europe/Bucharest', 'RON', 'menu');
select public.set_tenant_currency(pg_temp.who(), pg_temp.tid('currency-oops'), 'EUR');
reset role;
select is((select count(*)::int from private.order_counters where tenant_id = pg_temp.tid('currency-oops')), 1, 'currency change left an unused counter row');
select pg_temp.act('00000000-0000-0000-0000-0000000000f1');
select lives_ok(format($$select public.admin_delete_tenant(pg_temp.who(), %L)$$, pg_temp.tid('currency-oops')), 'delete: create, change currency, delete succeeds');
reset role;
select is((select count(*)::int from public.tenants where slug = 'currency-oops'), 0, 'delete: and the tenant is gone');
select is((select count(*)::int from private.order_counters where tenant_id not in (select id from public.tenants)), 0, 'delete: the unused counter row went with it');
-- a counter that has issued a number, or an order, still blocks
select pg_temp.act('00000000-0000-0000-0000-0000000000f1');
select public.admin_create_tenant(pg_temp.who(), 'Cu Comanda', 'with-order', 'Europe/Bucharest', 'RON', 'full');
reset role;
insert into private.order_counters (tenant_id, last_number) values (pg_temp.tid('with-order'), 0) on conflict (tenant_id) do nothing;
insert into public.areas (id, tenant_id, name) values ('eeeeeeee-0000-0000-0000-0000000000a3', pg_temp.tid('with-order'), 'Hall');
insert into public.dining_tables (id, tenant_id, area_id, label, seats) values ('eeeeeeee-0000-0000-0000-0000000000d3', pg_temp.tid('with-order'), 'eeeeeeee-0000-0000-0000-0000000000a3', 'T1', 2);
insert into public.orders (tenant_id, table_id, status, guest_count, opened_by) values (pg_temp.tid('with-order'), 'eeeeeeee-0000-0000-0000-0000000000d3', 'open', 1, '00000000-0000-0000-0000-0000000000a2');
select pg_temp.act('00000000-0000-0000-0000-0000000000f1');
select throws_ok(format($$select public.admin_delete_tenant(pg_temp.who(), %L)$$, pg_temp.tid('with-order')), 'AD005', null, 'delete: a restaurant with an order is refused');
reset role;
delete from public.orders where tenant_id = pg_temp.tid('with-order');
delete from public.dining_tables where tenant_id = pg_temp.tid('with-order');
delete from public.areas where tenant_id = pg_temp.tid('with-order');
update private.order_counters set last_number = 3 where tenant_id = pg_temp.tid('with-order');
select pg_temp.act('00000000-0000-0000-0000-0000000000f1');
select throws_ok(format($$select public.admin_delete_tenant(pg_temp.who(), %L)$$, pg_temp.tid('with-order')), 'AD005', null, 'delete: a counter that issued a number is refused even with no order left');
reset role;

-- ================================================================== audit
select pg_temp.act('00000000-0000-0000-0000-0000000000f1');
select is((select count(*)::int from public.admin_tenant_audit(pg_temp.who(), pg_temp.tid('casa-noua'))), 11, 'audit: every write of casa-noua left one row (create, 3 updates, 4 invites, revoke, reissue, plan)');
reset role;
insert into private.admin_audit (admin_user_id, action, tenant_id, at)
select '00000000-0000-0000-0000-0000000000f1', 'filler', 'bbbbbbbb-0000-0000-0000-000000000001', now() + (n || ' minutes')::interval from generate_series(1, 25) n;
select pg_temp.act('00000000-0000-0000-0000-0000000000f1');
select is((select count(*)::int from public.admin_tenant_audit(pg_temp.who(), 'bbbbbbbb-0000-0000-0000-000000000001')), 20, 'audit: only the last 20 rows');
select is((select action from public.admin_tenant_audit(pg_temp.who(), 'bbbbbbbb-0000-0000-0000-000000000001') limit 1), 'filler', 'audit: newest first');
select is((select count(*)::int from public.admin_tenant_audit(pg_temp.who(), 'bbbbbbbb-0000-0000-0000-000000000001') where tenant_id <> 'bbbbbbbb-0000-0000-0000-000000000001'), 0, 'audit: only the asked tenant');
select is((select count(*)::int from public.admin_tenant_audit(pg_temp.who(), '99999999-9999-9999-9999-999999999999')), 0, 'audit: an unknown tenant has no rows');
select is((select bool_and(not (details::text ~* 'password|secret|token')) from public.admin_tenant_audit(pg_temp.who(), pg_temp.tid('casa-noua'))), true, 'audit: no secrets in the details');
reset role;
-- tenant isolation of the writers: a write on one restaurant never touches another
select is((select name from public.tenants where slug = 'tenant-b'), 'Tenant B', 'tenant B is untouched by all of the above');
select is((select plan_code from public.tenants where slug = 'tenant-b'), 'full', 'and so is its plan');

select * from finish();
rollback;
