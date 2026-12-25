-- Spec 006 amendment 1 (006f), AC 8: manage_activity_actors (migration 20270112000300), the staff filter's list.
-- A removed member appears with active = false, from the snapshots; another tenant's actors never; no guest, system or
-- admin; the 12-month window; the plan gates the event actors; roles, plan and manage session like the feed.
begin;
select no_plan();

create temp table ids (k text primary key, id uuid not null);
grant select on ids to public;
insert into ids select k, ('25110000-0000-0000-0000-' || lpad((row_number() over (order by k))::text, 12, '0'))::uuid
from unnest(array['oa', 'ma', 'wa', 'ka', 'gone', 'off', 'hosta', 'old', 'adm', 'ob', 'bx', 'ol', 'lh', 'om']) as k;
insert into ids select 't_' || k, ('25000000-0000-0000-0000-' || lpad((row_number() over (order by k))::text, 12, '0'))::uuid
from unnest(array['A', 'B', 'L', 'M']) as k;
create function pg_temp.u(p_k text) returns uuid language sql stable as $$ select id from ids where k = p_k $$;
create function pg_temp.t(p_k text) returns uuid language sql stable as $$ select id from ids where k = 't_' || p_k $$;

select set_config('app.seeding', 'on', true);
insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at)
select i.id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', i.k || '@aa.local', now() from ids i where i.k !~ '^t_';
insert into private.platform_admins (user_id) values (pg_temp.u('adm'));
insert into public.tenants (id, slug, name, plan_code, is_demo, timezone) values
  (pg_temp.t('A'), 'aa-a', 'Aa A', 'full', false, 'UTC'), (pg_temp.t('B'), 'aa-b', 'Aa B', 'full', false, 'UTC'),
  (pg_temp.t('L'), 'aa-l', 'Aa L', 'service', false, 'UTC'), (pg_temp.t('M'), 'aa-m', 'Aa M', 'menu', false, 'UTC');
insert into public.tenant_members (tenant_id, user_id, role, display_name, active) values
  (pg_temp.t('A'), pg_temp.u('oa'), 'owner', 'Olga', true), (pg_temp.t('A'), pg_temp.u('ma'), 'manager', 'Mara', true),
  (pg_temp.t('A'), pg_temp.u('wa'), 'waiter', 'Wanda', true), (pg_temp.t('A'), pg_temp.u('ka'), 'kitchen', 'Kai', true),
  (pg_temp.t('A'), pg_temp.u('gone'), 'waiter', 'Gina', true), (pg_temp.t('A'), pg_temp.u('off'), 'waiter', 'Otto', false),
  (pg_temp.t('A'), pg_temp.u('hosta'), 'host', 'Hana', true),
  (pg_temp.t('B'), pg_temp.u('ob'), 'owner', 'Bea', true), (pg_temp.t('B'), pg_temp.u('bx'), 'waiter', 'Bruno', true),
  (pg_temp.t('L'), pg_temp.u('ol'), 'owner', 'Lena', true), (pg_temp.t('L'), pg_temp.u('lh'), 'host', 'Lia', true),
  (pg_temp.t('M'), pg_temp.u('om'), 'owner', 'Mia', true);
insert into public.areas (id, tenant_id, name) values ('25a00000-0000-0000-0000-00000000000a', pg_temp.t('A'), 'H'), ('25a00000-0000-0000-0000-00000000000c', pg_temp.t('L'), 'H');
insert into public.dining_tables (id, tenant_id, area_id, label, seats) values
  ('25d00000-0000-0000-0000-00000000000a', pg_temp.t('A'), '25a00000-0000-0000-0000-00000000000a', 'T1', 4),
  ('25d00000-0000-0000-0000-00000000000c', pg_temp.t('L'), '25a00000-0000-0000-0000-00000000000c', 'L1', 4);
-- the log (A): Gina (will be removed) wrote twice, the second time under a new name and role; Otto (turned off); an old user only
-- 13 months ago; a guest, the system and an admin; B has its own
insert into public.tenant_activity (tenant_id, occurred_at, actor_user_id, actor_kind, actor_role, actor_name, action, entity) values
  (pg_temp.t('A'), now() - interval '5 days', pg_temp.u('gone'), 'member', 'waiter', 'Gina Old', 'table_created', 'table'),
  (pg_temp.t('A'), now() - interval '1 day', pg_temp.u('gone'), 'member', 'manager', 'Gina New', 'table_created', 'table'),
  (pg_temp.t('A'), now() - interval '2 days', pg_temp.u('off'), 'member', 'waiter', 'Otto', 'table_created', 'table'),
  (pg_temp.t('A'), now() - interval '2 days', pg_temp.u('oa'), 'member', 'owner', 'Olga', 'table_created', 'table'),
  (pg_temp.t('A'), now() - interval '13 months', pg_temp.u('old'), 'member', 'waiter', 'Ola', 'table_created', 'table'),
  (pg_temp.t('A'), now() - interval '2 days', null, 'system', null, null, 'table_created', 'table'),
  (pg_temp.t('A'), now() - interval '2 days', pg_temp.u('adm'), 'admin', null, 'Platform admin', 'table_created', 'table'),
  (pg_temp.t('B'), now() - interval '1 day', pg_temp.u('bx'), 'member', 'waiter', 'Bruno', 'table_created', 'table'),
  (pg_temp.t('L'), now() - interval '1 day', pg_temp.u('ol'), 'member', 'owner', 'Lena', 'table_created', 'table');
-- reservation and queue events: Hana (host, only here), a guest, the system; on L (Service) Lia
insert into public.reservations (id, tenant_id, starts_at, ends_at, party, name, phone, notify_channel, status, table_id, source, manage_token_hash) values
  ('25f00000-0000-0000-0000-00000000000a', pg_temp.t('A'), now() + interval '1 day', now() + interval '1 day 2 hours', 2, 'Jane', '+40722000001', 'phone', 'booked', '25d00000-0000-0000-0000-00000000000a', 'staff', extensions.digest('a', 'sha256')),
  ('25f00000-0000-0000-0000-00000000000c', pg_temp.t('L'), now() + interval '1 day', now() + interval '1 day 2 hours', 2, 'Jane', '+40722000001', 'phone', 'booked', '25d00000-0000-0000-0000-00000000000c', 'staff', extensions.digest('c', 'sha256'));
insert into public.queue_entries (id, tenant_id, name, party, source, status, position, joined_at, expires_at) values
  ('25f10000-0000-0000-0000-00000000000a', pg_temp.t('A'), 'John', 2, 'door', 'waiting', 1, now(), now() + interval '5 hours');
insert into public.reservation_events (tenant_id, reservation_id, actor, action, at) values
  (pg_temp.t('A'), '25f00000-0000-0000-0000-00000000000a', pg_temp.u('hosta')::text, 'confirmed', now() - interval '3 hours'),
  (pg_temp.t('A'), '25f00000-0000-0000-0000-00000000000a', 'guest', 'created', now() - interval '4 hours'),
  (pg_temp.t('L'), '25f00000-0000-0000-0000-00000000000c', pg_temp.u('lh')::text, 'confirmed', now() - interval '3 hours');
insert into public.queue_events (tenant_id, entry_id, actor, action, at) values
  (pg_temp.t('A'), '25f10000-0000-0000-0000-00000000000a', 'system', 'expired', now() - interval '3 hours'),
  (pg_temp.t('A'), '25f10000-0000-0000-0000-00000000000a', pg_temp.u('ka')::text, 'called', now() - interval '2 hours');
select set_config('app.seeding', 'off', true);
-- Gina is removed after writing
delete from public.tenant_members where tenant_id = pg_temp.t('A') and user_id = pg_temp.u('gone');

create function pg_temp.sid(p_user uuid) returns uuid language sql immutable as $$ select md5(p_user::text)::uuid $$;
create function pg_temp.as_uid(p_uid uuid) returns void language plpgsql as $$
begin
  insert into auth.sessions (id, user_id) values (pg_temp.sid(p_uid), p_uid) on conflict (id) do nothing;
  insert into private.manage_sessions (user_id, tenant_id, session_id)
  select m.user_id, m.tenant_id, pg_temp.sid(p_uid) from public.tenant_members m where m.user_id = p_uid
  on conflict (user_id, tenant_id, session_id) do update set issued_at = now(), last_seen_at = now(), revoked_at = null;
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated', 'session_id', pg_temp.sid(p_uid))::text, true);
  perform set_config('role', 'authenticated', true);
end $$;
create function pg_temp.as_user(p_k text) returns void language sql as $$ select pg_temp.as_uid(pg_temp.u(p_k)) $$;
create function pg_temp.try(p_sql text) returns text language plpgsql as $$
declare s text; m text; d text;
begin execute p_sql; return 'ok';
exception when others then get stacked diagnostics m = message_text, d = pg_exception_detail; s := sqlstate; return s || '/' || m || '/' || coalesce(d, '');
end $$;
create function pg_temp.as_system() returns void language plpgsql as $$
begin perform set_config('role', 'postgres', true); perform set_config('request.jwt.claims', '', true); end $$;
create function pg_temp.actors(p_t text) returns jsonb language sql as $$ select public.manage_activity_actors(pg_temp.t(p_t)) -> 'actors' $$;

-- as the owner of A
select pg_temp.as_user('oa');
select is(pg_temp.actors('A'), jsonb_build_array(
  jsonb_build_object('user_id', pg_temp.u('hosta'), 'name', 'Hana', 'role', 'host', 'active', true),
  jsonb_build_object('user_id', pg_temp.u('ka'), 'name', 'Kai', 'role', 'kitchen', 'active', true),
  jsonb_build_object('user_id', pg_temp.u('oa'), 'name', 'Olga', 'role', 'owner', 'active', true),
  jsonb_build_object('user_id', pg_temp.u('gone'), 'name', 'Gina New', 'role', 'manager', 'active', false),
  jsonb_build_object('user_id', pg_temp.u('off'), 'name', 'Otto', 'role', 'waiter', 'active', false)),
  'active first then by name; the removed member from her latest snapshot (active false); a turned-off member (active false); event actors from their membership');
select is((select count(*)::int from jsonb_array_elements(pg_temp.actors('A')) x where x ->> 'user_id' in (pg_temp.u('old')::text, pg_temp.u('adm')::text, pg_temp.u('bx')::text, pg_temp.u('ob')::text)), 0,
  'not: a user only older than 12 months, an admin, or another tenant''s staff');
select is(jsonb_array_length(pg_temp.actors('A')), 5, 'no guest and no system row (five people)');
reset role;
-- an active member who acted under another name and role: the filter shows the name and role they have now
select pg_temp.as_system();
insert into public.tenant_activity (tenant_id, occurred_at, actor_user_id, actor_kind, actor_role, actor_name, action, entity)
values (pg_temp.t('A'), now() - interval '1 hour', pg_temp.u('wa'), 'member', 'host', 'Wanda Old', 'table_created', 'table');
select pg_temp.as_user('oa');
select is((select x from jsonb_array_elements(pg_temp.actors('A')) x where x ->> 'user_id' = pg_temp.u('wa')::text),
  jsonb_build_object('user_id', pg_temp.u('wa'), 'name', 'Wanda', 'role', 'waiter', 'active', true), 'an active member: the current name and role, not the snapshot');
reset role;
select pg_temp.as_system();
update public.tenant_members set display_name = 'Wanda Renamed' where tenant_id = pg_temp.t('A') and user_id = pg_temp.u('wa');
select pg_temp.as_user('oa');
select is((select x ->> 'name' from jsonb_array_elements(pg_temp.actors('A')) x where x ->> 'user_id' = pg_temp.u('wa')::text), 'Wanda Renamed', 'renamed after acting: the filter shows the new name');
select is((select x ->> 'name' from jsonb_array_elements(pg_temp.actors('A')) x where x ->> 'user_id' = pg_temp.u('gone')::text), 'Gina New', 'while the removed member keeps her latest snapshot');
reset role;
-- the queue and reservation gates are separate: take queue out of the Full plan for this transaction
select pg_temp.as_system();
delete from public.plan_features where plan_code = 'full' and feature = 'queue';
select pg_temp.as_user('oa');
select is((select count(*)::int from jsonb_array_elements(pg_temp.actors('A')) x where x ->> 'user_id' = pg_temp.u('ka')::text), 0, 'no queue feature: a staff member who only acted in the queue is not listed');
select is((select count(*)::int from jsonb_array_elements(pg_temp.actors('A')) x where x ->> 'user_id' = pg_temp.u('hosta')::text), 1, 'while the reservation actor still is');
reset role;
select pg_temp.as_system();
insert into public.plan_features (plan_code, feature) values ('full', 'queue');
delete from public.plan_features where plan_code = 'full' and feature = 'reservations';
select pg_temp.as_user('oa');
select is((select count(*)::int from jsonb_array_elements(pg_temp.actors('A')) x where x ->> 'user_id' = pg_temp.u('hosta')::text), 0, 'no reservations feature: the reservation-only actor is not listed');
select is((select count(*)::int from jsonb_array_elements(pg_temp.actors('A')) x where x ->> 'user_id' = pg_temp.u('ka')::text), 1, 'and the queue actor is');
reset role;
select pg_temp.as_system();
insert into public.plan_features (plan_code, feature) values ('full', 'reservations');
-- a platform admin who is not a member
select pg_temp.as_uid(pg_temp.u('adm'));
select is(pg_temp.try(format($$select public.manage_activity_actors(%L)$$, pg_temp.t('A'))), '42501/forbidden/', 'a platform admin who is not a member: 42501');
reset role;
-- a manager can read it too; B sees only B
select pg_temp.as_user('ma');
select is(pg_temp.try(format($$select public.manage_activity_actors(%L)$$, pg_temp.t('A'))), 'ok', 'a manager can');
reset role;
select pg_temp.as_user('ob');
select is(pg_temp.actors('B'), jsonb_build_array(jsonb_build_object('user_id', pg_temp.u('bx'), 'name', 'Bruno', 'role', 'waiter', 'active', true)), 'tenant B: only its own actor');
select is(pg_temp.try(format($$select public.manage_activity_actors(%L)$$, pg_temp.t('A'))), '42501/forbidden/', 'and A is forbidden to B''s owner');
reset role;
-- Service: the event actors are left out (bookings and queue are not in the plan)
select pg_temp.as_user('ol');
select is((select jsonb_agg(x ->> 'name') from jsonb_array_elements(pg_temp.actors('L')) x), '["Lena"]', 'Service plan: only activity actors (Lia acted only in booking events)');
reset role;
-- roles, plan, session, anon
select pg_temp.as_user('wa');
select is(pg_temp.try(format($$select public.manage_activity_actors(%L)$$, pg_temp.t('A'))), '42501/forbidden/', 'waiter: 42501');
reset role;
select pg_temp.as_user('ka');
select is(pg_temp.try(format($$select public.manage_activity_actors(%L)$$, pg_temp.t('A'))), '42501/forbidden/', 'kitchen: 42501');
reset role;
select pg_temp.as_user('om');
select is(pg_temp.try(format($$select public.manage_activity_actors(%L)$$, pg_temp.t('M'))), 'PL001/feature_not_in_plan/pos', 'Menu plan: PL001 detail pos');
reset role;
select pg_temp.as_user('oa');
reset role;
delete from private.manage_sessions where user_id = pg_temp.u('oa');
select set_config('role', 'authenticated', true);
select is(pg_temp.try(format($$select public.manage_activity_actors(%L)$$, pg_temp.t('A'))), 'MG017/reauth_required/reauth', 'no manage session: MG017');
reset role;
select set_config('role', 'anon', true);
select is(pg_temp.try(format($$select public.manage_activity_actors(%L)$$, pg_temp.t('A'))), '42501/permission denied for function manage_activity_actors/', 'anon: permission denied');
reset role;

select * from finish();
rollback;
