-- Spec 006 (manage), part 006e, task E1: the menu on the public page (AC 13a, 13b).
--   isolation (tenant B and anonymous cannot read the admin view or publish for A, nor touch the table), roles (waiter,
--   host, kitchen 42501; owner and manager ok), MG017 without a manage session, MG009, title rules, foreign and archived
--   ids refused, order kept, unavailable and archived or deleted items skipped at read, shown = false, the public read on
--   every plan, and the demo reset.
begin;
select no_plan();

-- ================================================================== fixtures (as postgres)
create temp table ids (k text primary key, id uuid not null);
grant select on ids to public;
-- users: 21110000-...-NNNNNNNNNNNN, tenants: 21000000-...-NNNNNNNNNNNN
insert into ids
select k, ('21110000-0000-0000-0000-' || lpad((row_number() over (order by k))::text, 12, '0'))::uuid
from unnest(array['oa', 'ma', 'ha', 'wa', 'ka', 'ob', 'mm', 'nosess']) as k;
insert into ids
select 't_' || k, ('21000000-0000-0000-0000-' || lpad((row_number() over (order by k))::text, 12, '0'))::uuid
from unnest(array['A', 'B', 'M', 'S']) as k;
create function pg_temp.u(p_k text) returns uuid language sql stable as $$ select id from ids where k = p_k $$;
create function pg_temp.t(p_k text) returns uuid language sql stable as $$ select id from ids where k = 't_' || p_k $$;

insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at)
select i.id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', i.k || '@pp.local', now()
from ids i where i.k !~ '^t_';
insert into public.tenants (id, slug, name, plan_code, is_demo, timezone) values
  (pg_temp.t('A'), 'pp-a', 'Pp A', 'full', false, 'UTC'),
  (pg_temp.t('B'), 'pp-b', 'Pp B', 'full', false, 'UTC'),
  (pg_temp.t('M'), 'pp-m', 'Pp M', 'menu', false, 'UTC'),
  (pg_temp.t('S'), 'pp-s', 'Pp S', 'service', false, 'UTC');
insert into public.tenant_members (tenant_id, user_id, role, display_name) values
  (pg_temp.t('A'), pg_temp.u('oa'), 'owner', 'Olga'),
  (pg_temp.t('A'), pg_temp.u('ma'), 'manager', 'Mara'),
  (pg_temp.t('A'), pg_temp.u('ha'), 'host', 'Hana'),
  (pg_temp.t('A'), pg_temp.u('wa'), 'waiter', 'Wanda'),
  (pg_temp.t('A'), pg_temp.u('ka'), 'kitchen', 'Kai'),
  (pg_temp.t('A'), pg_temp.u('nosess'), 'manager', 'Nora'),
  (pg_temp.t('B'), pg_temp.u('ob'), 'owner', 'Bea'),
  (pg_temp.t('M'), pg_temp.u('mm'), 'manager', 'Mia');
insert into public.menu_categories (id, tenant_id, name, sort_order, station) values
  ('21c00000-0000-0000-0000-00000000000a', pg_temp.t('A'), 'Mains', 1, 'kitchen'),
  ('21c00000-0000-0000-0000-00000000000b', pg_temp.t('B'), 'Mains B', 1, 'kitchen'),
  ('21c00000-0000-0000-0000-00000000000c', pg_temp.t('M'), 'Mains M', 1, 'kitchen'),
  ('21c00000-0000-0000-0000-00000000000d', pg_temp.t('S'), 'Mains S', 1, 'kitchen');
-- A: Burrata, Rata, Carbonara, Tiramisu, Soup (five dishes); B: one; M and S: one each
insert into public.menu_items (id, tenant_id, category_id, name, description, price_minor, sort_order, allergens, dietary) values
  ('21e00000-0000-0000-0000-000000000001', pg_temp.t('A'), '21c00000-0000-0000-0000-00000000000a', 'Burrata', 'Creamy', 3200, 1, '{milk}', '{vegetarian}'),
  ('21e00000-0000-0000-0000-000000000002', pg_temp.t('A'), '21c00000-0000-0000-0000-00000000000a', 'Rata', null, 5200, 2, '{}', '{}'),
  ('21e00000-0000-0000-0000-000000000003', pg_temp.t('A'), '21c00000-0000-0000-0000-00000000000a', 'Carbonara', 'Guanciale', 3400, 3, '{gluten,eggs}', '{}'),
  ('21e00000-0000-0000-0000-000000000004', pg_temp.t('A'), '21c00000-0000-0000-0000-00000000000a', 'Tiramisu', null, 2200, 4, '{eggs}', '{}'),
  ('21e00000-0000-0000-0000-000000000005', pg_temp.t('A'), '21c00000-0000-0000-0000-00000000000a', 'Soup', null, 1500, 5, '{}', '{}'),
  ('21e00000-0000-0000-0000-000000000009', pg_temp.t('B'), '21c00000-0000-0000-0000-00000000000b', 'Schnitzel B', null, 4000, 1, '{}', '{}'),
  ('21e00000-0000-0000-0000-00000000000c', pg_temp.t('M'), '21c00000-0000-0000-0000-00000000000c', 'Dish M', null, 1000, 1, '{}', '{}'),
  ('21e00000-0000-0000-0000-00000000000d', pg_temp.t('S'), '21c00000-0000-0000-0000-00000000000d', 'Dish S', null, 1000, 1, '{}', '{}');

-- ---- helpers (the personas of 019)
create function pg_temp.sid(p_user uuid) returns uuid language sql immutable as $$ select md5(p_user::text)::uuid $$;
create function pg_temp.open_manage_session(p_user uuid) returns uuid language sql security definer as $$
  insert into auth.sessions (id, user_id) values (pg_temp.sid(p_user), p_user) on conflict (id) do nothing;
  insert into private.manage_sessions (user_id, tenant_id, session_id)
  select m.user_id, m.tenant_id, pg_temp.sid(p_user) from public.tenant_members m where m.user_id = p_user
  on conflict (user_id, tenant_id, session_id) do update set issued_at = now(), last_seen_at = now(), revoked_at = null;
  select pg_temp.sid(p_user);
$$;
create function pg_temp.as_user(p_k text, p_session boolean default true) returns void language plpgsql as $$
declare v uuid := pg_temp.u(p_k);
begin
  if p_session then perform pg_temp.open_manage_session(v); end if;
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
create function pg_temp.i(p_n int) returns uuid language sql immutable as $$ select ('21e00000-0000-0000-0000-' || lpad(p_n::text, 12, '0'))::uuid $$;
-- the names of the public section of tenant p_t, in order
create function pg_temp.pub(p_t text) returns text language sql as $$
  select coalesce(string_agg(e ->> 'name', ',' order by o), '') from jsonb_array_elements(public.public_page_menu_section(pg_temp.t(p_t)) -> 'items') with ordinality x(e, o) $$;
create function pg_temp.adm(p_t text) returns text language sql security definer as $$
  select coalesce(string_agg(e ->> 'name' || case when (e ->> 'available')::boolean then '' else '*' end, ',' order by o), '')
  from jsonb_array_elements(private.ppm_admin_view(pg_temp.t(p_t)) -> 'items') with ordinality x(e, o) $$;
create function pg_temp.rows_of(p_t text) returns int language sql security definer as $$
  select count(*)::int from public.public_page_menu where tenant_id = pg_temp.t(p_t) $$;
create function pg_temp.pub_json(p_t text) returns jsonb language sql as $$ select public.public_page_menu_section(pg_temp.t(p_t)) $$;

-- ================================================================== shape
select is((select relrowsecurity from pg_class where oid = 'public.public_page_menu'::regclass), true, 'RLS is on');
select is((select count(*)::int from pg_policies where tablename = 'public_page_menu'), 0, 'no policy: only the definers reach the table');
select is((select count(*)::int from information_schema.role_table_grants where table_name = 'public_page_menu' and table_schema = 'public'
           and grantee in ('anon', 'authenticated', 'public')), 0, 'no client grant on the table');
select is((select array_agg(p.proname::text order by p.proname) from pg_proc p where p.pronamespace = 'public'::regnamespace
   and p.proname in ('public_page_menu_section', 'manage_get_public_page_menu', 'manage_publish_public_page_menu')
   and p.prosecdef and p.proconfig @> array['search_path=""']),
  array['manage_get_public_page_menu', 'manage_publish_public_page_menu', 'public_page_menu_section'], 'the three functions are security definers with an empty search_path');
select is((select array_agg(p.proname::text order by p.proname) from pg_proc p where p.pronamespace = 'public'::regnamespace
   and p.proname like '%public\_page\_menu%' and has_function_privilege('anon', p.oid, 'execute')),
  array['public_page_menu_section'], 'anon may call only the public read');

-- ================================================================== roles and isolation
select pg_temp.as_user('wa');
select is(pg_temp.try(format($$select public.manage_get_public_page_menu(%L)$$, pg_temp.t('A'))), '42501/forbidden/', 'waiter: no admin read');
select is(pg_temp.try(format($$select public.manage_publish_public_page_menu(%L, true, null, '{}')$$, pg_temp.t('A'))), '42501/forbidden/', 'waiter: no publish');
reset role;
select pg_temp.as_user('ha');
select is(pg_temp.try(format($$select public.manage_publish_public_page_menu(%L, true, null, '{}')$$, pg_temp.t('A'))), '42501/forbidden/', 'host: no publish');
select is(pg_temp.try(format($$select public.manage_get_public_page_menu(%L)$$, pg_temp.t('A'))), '42501/forbidden/', 'host: no admin read');
reset role;
select pg_temp.as_user('ka');
select is(pg_temp.try(format($$select public.manage_publish_public_page_menu(%L, true, null, '{}')$$, pg_temp.t('A'))), '42501/forbidden/', 'kitchen: no publish');
select is(pg_temp.try(format($$select public.manage_get_public_page_menu(%L)$$, pg_temp.t('A'))), '42501/forbidden/', 'kitchen: no admin read');
reset role;
-- tenant B's owner on tenant A
select pg_temp.as_user('ob');
select is(pg_temp.try(format($$select public.manage_get_public_page_menu(%L)$$, pg_temp.t('A'))), '42501/forbidden/', 'tenant B owner: no admin read of A');
select is(pg_temp.try(format($$select public.manage_publish_public_page_menu(%L, true, 't', %L)$$, pg_temp.t('A'), array[pg_temp.i(1)])), '42501/forbidden/', 'tenant B owner: no publish for A');
select is(pg_temp.try(format($$select public.manage_publish_public_page_menu(%L, true, null, %L)$$, pg_temp.t('B'), array[pg_temp.i(1)])), 'MG010/not_found/item_ids', 'B publishing A''s item for B: refused (MG010)');
reset role;
-- anonymous
select pg_temp.as_anon();
select throws_ok(format($$select public.manage_get_public_page_menu(%L)$$, pg_temp.t('A')), '42501', null, 'anon: no admin read');
select throws_ok(format($$select public.manage_publish_public_page_menu(%L, true, null, '{}')$$, pg_temp.t('A')), '42501', null, 'anon: no publish');
select throws_ok($$select * from public.public_page_menu$$, '42501', null, 'anon: no direct select');
reset role;
select pg_temp.as_user('oa');
select throws_ok($$select * from public.public_page_menu$$, '42501', null, 'authenticated: no direct select');
select throws_ok(format($$insert into public.public_page_menu (tenant_id) values (%L)$$, pg_temp.t('A')), '42501', null, 'authenticated: no direct insert');
select throws_ok($$update public.public_page_menu set shown = false$$, '42501', null, 'authenticated: no direct update');
select throws_ok($$delete from public.public_page_menu$$, '42501', null, 'authenticated: no direct delete');
reset role;

-- ================================================================== the manage session (#167)
select pg_temp.as_user('nosess', false);
select is(pg_temp.try(format($$select public.manage_publish_public_page_menu(%L, true, null, '{}')$$, pg_temp.t('A'))), 'MG017/reauth_required/reauth', 'a manager without a manage session: MG017 on publish');
select is(pg_temp.try(format($$select public.manage_get_public_page_menu(%L)$$, pg_temp.t('A'))), 'MG017/reauth_required/reauth', 'and on the admin read');
reset role;
select is(pg_temp.rows_of('A'), 0, 'nothing was written');

-- ================================================================== empty state, publish, order (criteria 1, 3)
select pg_temp.as_user('ma');
select is(public.manage_get_public_page_menu(pg_temp.t('A')), '{"shown": true, "title": null, "updated_at": null, "items": []}'::jsonb, 'nothing published yet: the admin view starts shown, no title, no items');
reset role;
select pg_temp.as_anon();
select is(pg_temp.pub_json('A'), '{"shown": false, "title": null, "items": []}'::jsonb, 'anon: no section yet (nothing to show)');
reset role;

select pg_temp.as_user('ma');
select is(pg_temp.try(format($$select public.manage_publish_public_page_menu(%L, true, 'Our recommendations', %L)$$, pg_temp.t('A'),
  array[pg_temp.i(1), pg_temp.i(2), pg_temp.i(3), pg_temp.i(4)])), 'ok', 'a manager publishes four dishes');
select is((select (public.manage_get_public_page_menu(pg_temp.t('A')) ->> 'title')), 'Our recommendations', 'the admin view returns the title');
reset role;
select pg_temp.as_anon();
select is(pg_temp.pub('A'), 'Burrata,Rata,Carbonara,Tiramisu', 'anon sees the dishes in the published order');
select is((pg_temp.pub_json('A') -> 'items' -> 0), '{"id": "21e00000-0000-0000-0000-000000000001", "name": "Burrata", "description": "Creamy", "price_minor": 3200, "currency": "RON", "allergens": ["milk"], "dietary": ["vegetarian"], "featured": false}'::jsonb,
  'an item carries id, name, description, price, currency, allergens, dietary and featured');
reset role;
select pg_temp.as_user('oa');
select is(pg_temp.try(format($$select public.manage_publish_public_page_menu(%L, true, 'Our recommendations', %L)$$, pg_temp.t('A'),
  array[pg_temp.i(1), pg_temp.i(2), pg_temp.i(4), pg_temp.i(3)])), 'ok', 'an owner moves Tiramisu up one place and publishes');
reset role;
select pg_temp.as_anon();
select is(pg_temp.pub('A'), 'Burrata,Rata,Tiramisu,Carbonara', 'the public order changed the same way');
reset role;
select is((select count(*)::int from public.public_page_menu where tenant_id = pg_temp.t('A')), 1, 'publishing again updates the one row');
select isnt((select updated_by from public.public_page_menu where tenant_id = pg_temp.t('A')), null, 'updated_by is the caller');

-- ================================================================== limits and validation (criteria 2, 4)
select pg_temp.as_user('ma');
select is(pg_temp.try(format($$select public.manage_publish_public_page_menu(%L, true, null, %L)$$, pg_temp.t('A'),
  array[pg_temp.i(1), pg_temp.i(2), pg_temp.i(3), pg_temp.i(4), pg_temp.i(5)])), 'MG009/too_many_public_dishes/item_ids', 'a fifth dish: MG009');
select is(pg_temp.try(format($$select public.manage_publish_public_page_menu(%L, true, null, %L)$$, pg_temp.t('A'), array[pg_temp.i(1), pg_temp.i(1)])), '22023/invalid_input/item_ids', 'a duplicate id: 22023 item_ids');
select is(pg_temp.try(format($$select public.manage_publish_public_page_menu(%L, true, null, null)$$, pg_temp.t('A'))), '22023/invalid_input/item_ids', 'null ids: 22023 item_ids');
select is(pg_temp.try(format($$select public.manage_publish_public_page_menu(%L, null, null, '{}')$$, pg_temp.t('A'))), '22023/invalid_input/shown', 'null shown: 22023 shown');
select is(pg_temp.try(format($$select public.manage_publish_public_page_menu(%L, true, %L, '{}')$$, pg_temp.t('A'), repeat('x', 31))), '22023/invalid_input/title', 'a 31-character title: 22023 title');
select is(pg_temp.try(format($$select public.manage_publish_public_page_menu(%L, true, %L, '{}')$$, pg_temp.t('A'), repeat('x', 30))), 'ok', 'a 30-character title is fine');
select is(pg_temp.try(format($$select public.manage_publish_public_page_menu(%L, true, %L, '{}')$$, pg_temp.t('A'), E'bad\u200btitle')), '22023/invalid_input/title', 'a zero-width character in the title: 22023');
select is(pg_temp.try(format($$select public.manage_publish_public_page_menu(%L, true, %L, '{}')$$, pg_temp.t('A'), repeat(' ', 40) || 'Hi' || repeat(' ', 40))), 'ok', 'the title is trimmed before its length is checked');
select is((public.manage_get_public_page_menu(pg_temp.t('A')) ->> 'title'), 'Hi', 'and stored trimmed');
select is(pg_temp.try(format($$select public.manage_publish_public_page_menu(%L, true, '   ', '{}')$$, pg_temp.t('A'))), 'ok', 'a blank title is fine');
select is((public.manage_get_public_page_menu(pg_temp.t('A')) -> 'title'), 'null'::jsonb, 'and stored as null (the app shows "From the menu")');
select is(pg_temp.try(format($$select public.manage_publish_public_page_menu(%L, true, null, %L)$$, pg_temp.t('A'), array[pg_temp.i(1), null])), '22023/invalid_input/item_ids', 'a null element: 22023');
-- foreign id
select is(pg_temp.try(format($$select public.manage_publish_public_page_menu(%L, true, null, %L)$$, pg_temp.t('A'), array[pg_temp.i(1), pg_temp.i(9)])), 'MG010/not_found/item_ids', 'another tenant''s item: MG010');
select is(pg_temp.try(format($$select public.manage_publish_public_page_menu(%L, true, null, %L)$$, pg_temp.t('A'), array[gen_random_uuid()])), 'MG010/not_found/item_ids', 'an unknown id: MG010');
reset role;
select is(pg_temp.rows_of('A'), 1, 'refused calls left the row as it was');
-- the table check backs the definer
select throws_ok(format($$insert into public.public_page_menu (tenant_id, title) values (%L, %L)$$, pg_temp.t('M'), repeat('x', 31)), '23514', null, 'the table refuses a long title');
select throws_ok(format($$insert into public.public_page_menu (tenant_id, item_ids) values (%L, %L)$$, pg_temp.t('M'), array[pg_temp.i(1), pg_temp.i(2), pg_temp.i(3), pg_temp.i(4), pg_temp.i(5)]), '23514', null, 'and five ids');
select throws_ok(format($$insert into public.public_page_menu (tenant_id, title) values (%L, '')$$, pg_temp.t('M')), '23514', null, 'and an empty title');

-- ================================================================== unavailable (6, 7), archived and deleted (9)
select pg_temp.as_user('ma');
select is(pg_temp.try(format($$select public.manage_publish_public_page_menu(%L, true, 'Picks', %L)$$, pg_temp.t('A'), array[pg_temp.i(1), pg_temp.i(2), pg_temp.i(3)])), 'ok', 'publish Burrata, Rata, Carbonara');
reset role;
update public.menu_items set available = false where id = pg_temp.i(3);
select pg_temp.as_anon();
select is(pg_temp.pub('A'), 'Burrata,Rata', 'Carbonara is unavailable: the public page shows the others');
reset role;
select pg_temp.as_user('ma');
select is(pg_temp.adm('A'), 'Burrata,Rata,Carbonara*', 'the admin view still lists it, flagged unavailable');
reset role;
update public.menu_items set available = true where id = pg_temp.i(3);
select pg_temp.as_anon();
select is(pg_temp.pub('A'), 'Burrata,Rata,Carbonara', 'available again: back in its place with no new publish');
reset role;
update public.menu_items set available = false where id in (pg_temp.i(1), pg_temp.i(2), pg_temp.i(3));
select pg_temp.as_anon();
select is(pg_temp.pub_json('A'), '{"shown": true, "title": "Picks", "items": []}'::jsonb, 'every picked dish unavailable: shown but no items (the app shows no section)');
reset role;
update public.menu_items set available = true where id in (pg_temp.i(1), pg_temp.i(2), pg_temp.i(3));
-- archived
update public.menu_items set archived_at = now() where id = pg_temp.i(2);
select pg_temp.as_anon();
select is(pg_temp.pub('A'), 'Burrata,Carbonara', 'an archived dish does not render');
reset role;
select pg_temp.as_user('ma');
select is(pg_temp.adm('A'), 'Burrata,Carbonara', 'and the admin view drops it');
select is(pg_temp.try(format($$select public.manage_publish_public_page_menu(%L, true, 'Picks', %L)$$, pg_temp.t('A'), array[pg_temp.i(1), pg_temp.i(2)])), 'MG010/not_found/item_ids', 'publishing an archived id: MG010');
-- deleted through the definer
select is(pg_temp.try(format($$select public.manage_delete_item(%L, %L)$$, pg_temp.t('A'), pg_temp.i(3))), 'ok', 'Carbonara is deleted by the manager');
select is(pg_temp.adm('A'), 'Burrata', 'a deleted dish leaves the admin view');
reset role;
select pg_temp.as_anon();
select is(pg_temp.pub('A'), 'Burrata', 'and the public page shows the rest');
reset role;
select is((select cardinality(item_ids) from public.public_page_menu where tenant_id = pg_temp.t('A')), 3, 'the stored ids are not rewritten (the reads skip them)');

-- ================================================================== shown = false (5)
select pg_temp.as_user('ma');
select is(pg_temp.try(format($$select public.manage_publish_public_page_menu(%L, false, 'Hidden', %L)$$, pg_temp.t('A'), array[pg_temp.i(1), pg_temp.i(4)])), 'ok', 'switch the section off and publish');
select is((public.manage_get_public_page_menu(pg_temp.t('A')) ->> 'shown'), 'false', 'the admin view says hidden and keeps the picks');
select is(pg_temp.adm('A'), 'Burrata,Tiramisu', 'with the dishes still picked');
reset role;
select pg_temp.as_anon();
select is(pg_temp.pub_json('A'), '{"shown": false, "title": null, "items": []}'::jsonb, 'hidden: the public read returns no items and no title');
reset role;

-- ================================================================== every plan reads (public_page), isolation of the data
select pg_temp.as_user('mm');
select is(pg_temp.try(format($$select public.manage_publish_public_page_menu(%L, true, 'Menu plan', %L)$$, pg_temp.t('M'), array['21e00000-0000-0000-0000-00000000000c'::uuid])), 'ok', 'a manager on the Menu plan publishes (menu_admin is on every plan)');
reset role;
update public.tenants set plan_code = 'service' where id = pg_temp.t('S');
insert into public.public_page_menu (tenant_id, shown, title, item_ids) values (pg_temp.t('S'), true, 'Service plan', array['21e00000-0000-0000-0000-00000000000d'::uuid]);
select pg_temp.as_anon();
select is(pg_temp.pub('M'), 'Dish M', 'anon reads on the Menu plan');
select is(pg_temp.pub('S'), 'Dish S', 'anon reads on the Service plan');
select is(pg_temp.pub('A'), '', 'and on the Full plan (A is hidden here)');
select is(pg_temp.pub_json('B'), '{"shown": false, "title": null, "items": []}'::jsonb, 'a tenant that never published: nothing');
select is(pg_temp.pub_json('M') ->> 'title', 'Menu plan', 'each tenant has its own title');
select is(public.public_page_menu_section(null), '{"shown": false, "title": null, "items": []}'::jsonb, 'a null tenant: nothing');
select is(public.public_page_menu_section(gen_random_uuid()), '{"shown": false, "title": null, "items": []}'::jsonb, 'an unknown tenant: nothing');
reset role;
-- a foreign id planted in the row never renders (the read joins on tenant_id)
insert into public.public_page_menu (tenant_id, shown, item_ids) values (pg_temp.t('B'), true, array[pg_temp.i(1), pg_temp.i(9)]);
select pg_temp.as_anon();
select is(pg_temp.pub('B'), 'Schnitzel B', 'a planted foreign id (A''s Burrata in B''s row) does not render');
reset role;
-- a tenant with no public_page feature
delete from public.plan_features where plan_code = 'service' and feature = 'public_page';
select pg_temp.as_anon();
select is(pg_temp.pub_json('S'), '{"shown": false, "title": null, "items": []}'::jsonb, 'without the public_page feature the read returns nothing');
reset role;

-- ================================================================== demo reset (12)
select is((select count(*)::int from public.public_page_menu where tenant_id = '10000000-0000-0000-0000-000000000001'), 1, 'the demo bistro has a seeded section');
select is(public.public_page_menu_section('10000000-0000-0000-0000-000000000001') ->> 'title', 'Our recommendations', 'with its title');
select is((select string_agg(e ->> 'name', ',' order by o) from jsonb_array_elements(public.public_page_menu_section('10000000-0000-0000-0000-000000000001') -> 'items') with ordinality x(e, o)),
  'Ciorbă de burtă,Sarmale cu mămăligă,Mici cu muștar,Papanași', 'and four dishes in order');
update public.public_page_menu set shown = false, title = 'Changed', item_ids = '{}' where tenant_id = '10000000-0000-0000-0000-000000000001';
select lives_ok($$select private.reset_demo_tenant('10000000-0000-0000-0000-000000000001')$$, 'the nightly reset runs');
select is((select row(shown, title, cardinality(item_ids))::text from public.public_page_menu where tenant_id = '10000000-0000-0000-0000-000000000001'), '(t,"Our recommendations",4)', 'the reset restores the section');
select is(public.public_page_menu_section('10000000-0000-0000-0000-000000000001') -> 'items' -> 0 ->> 'name', 'Ciorbă de burtă', 'and its first dish renders');

select * from finish();
rollback;
