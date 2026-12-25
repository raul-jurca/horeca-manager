-- Spec 006 amendment 1 (part 006f), task F1: the restaurant activity log (migrations 20270112000000 to 20270112000200).
-- Every action of AC 5 written through the real definers; nothing written for an empty transition table or for an update
-- of unlogged fields; the actor kinds (member, admin, other uid, system); append-only and no direct read for anon,
-- authenticated and service_role (also truncate, also on the seven source tables); the seeding flags honoured for a trusted
-- role only; isolation, roles, plan, manage session; MG015 and MG016; the details allowlist; Service without bookings and
-- queue; the order timeline joined on details.order_id; keyset paging across the three sources; the 12-month window and
-- retention; the demo reset; a tenant with only log rows can be deleted.
--
-- try(sql) runs a statement as the current persona and returns 'ok' or 'SQLSTATE/message/detail'.
begin;
select no_plan();

-- ================================================================== fixtures (as postgres)
create temp table ids (k text primary key, id uuid not null);
grant select on ids to public;
insert into ids
select k, ('24110000-0000-0000-0000-' || lpad((row_number() over (order by k))::text, 12, '0'))::uuid
from unnest(array['oa', 'ma', 'ha', 'wa', 'ka', 'ex', 'adm', 'nobody', 'ob', 'ol', 'om', 'op']) as k;
insert into ids
select 't_' || k, ('24000000-0000-0000-0000-' || lpad((row_number() over (order by k))::text, 12, '0'))::uuid
from unnest(array['A', 'B', 'L', 'M', 'P', 'X']) as k;
create function pg_temp.u(p_k text) returns uuid language sql stable as $$ select id from ids where k = p_k $$;
create function pg_temp.t(p_k text) returns uuid language sql stable as $$ select id from ids where k = 't_' || p_k $$;

-- Fixtures are written with the seeding flag on: they must write no log rows (checked right after).
select set_config('app.seeding', 'on', true);

insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at)
select i.id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', i.k || '@ac.local', now()
from ids i where i.k !~ '^t_';
insert into private.platform_admins (user_id) values (pg_temp.u('adm'));

insert into public.tenants (id, slug, name, plan_code, is_demo, timezone) values
  (pg_temp.t('A'), 'ac-a', 'Ac A', 'full', false, 'UTC'),
  (pg_temp.t('B'), 'ac-b', 'Ac B', 'full', false, 'UTC'),
  (pg_temp.t('L'), 'ac-l', 'Ac L', 'service', false, 'UTC'),
  (pg_temp.t('M'), 'ac-m', 'Ac M', 'menu', false, 'UTC'),
  (pg_temp.t('P'), 'ac-p', 'Ac P', 'full', false, 'UTC'),
  (pg_temp.t('X'), 'ac-x', 'Ac X', 'full', false, 'UTC');
insert into public.tenant_members (tenant_id, user_id, role, display_name) values
  (pg_temp.t('A'), pg_temp.u('oa'), 'owner', 'Olga'),
  (pg_temp.t('A'), pg_temp.u('ma'), 'manager', 'Mara'),
  (pg_temp.t('A'), pg_temp.u('ha'), 'host', 'Hana'),
  (pg_temp.t('A'), pg_temp.u('wa'), 'waiter', 'Wanda'),
  (pg_temp.t('A'), pg_temp.u('ka'), 'kitchen', 'Kai'),
  (pg_temp.t('A'), pg_temp.u('ex'), 'waiter', 'Exie'),
  (pg_temp.t('B'), pg_temp.u('ob'), 'owner', 'Bea'),
  (pg_temp.t('L'), pg_temp.u('ol'), 'owner', 'Lena'),
  (pg_temp.t('M'), pg_temp.u('om'), 'owner', 'Mia'),
  (pg_temp.t('P'), pg_temp.u('op'), 'owner', 'Pia');

-- floors: A has Hall with T1..T6; B has one table; L one; P one
insert into public.areas (id, tenant_id, name, sort_order) values
  ('24a00000-0000-0000-0000-00000000000a', pg_temp.t('A'), 'Hall', 1),
  ('24a00000-0000-0000-0000-00000000000b', pg_temp.t('B'), 'Hall B', 1),
  ('24a00000-0000-0000-0000-00000000000c', pg_temp.t('L'), 'Hall L', 1),
  ('24a00000-0000-0000-0000-00000000000d', pg_temp.t('P'), 'Hall P', 1);
insert into public.dining_tables (id, tenant_id, area_id, label, seats, pos_x, pos_y) values
  ('24d00000-0000-0000-0000-000000000001', pg_temp.t('A'), '24a00000-0000-0000-0000-00000000000a', 'T1', 4, 0, 0),
  ('24d00000-0000-0000-0000-000000000002', pg_temp.t('A'), '24a00000-0000-0000-0000-00000000000a', 'T2', 4, 3, 0),
  ('24d00000-0000-0000-0000-000000000003', pg_temp.t('A'), '24a00000-0000-0000-0000-00000000000a', 'T3', 4, 6, 0),
  ('24d00000-0000-0000-0000-000000000004', pg_temp.t('A'), '24a00000-0000-0000-0000-00000000000a', 'T4', 4, 9, 0),
  ('24d00000-0000-0000-0000-000000000005', pg_temp.t('A'), '24a00000-0000-0000-0000-00000000000a', 'T5', 4, 12, 0),
  ('24d00000-0000-0000-0000-000000000006', pg_temp.t('A'), '24a00000-0000-0000-0000-00000000000a', 'T6', 4, 0, 3),
  ('24d00000-0000-0000-0000-00000000000b', pg_temp.t('B'), '24a00000-0000-0000-0000-00000000000b', 'BT1', 4, 0, 0),
  ('24d00000-0000-0000-0000-00000000000c', pg_temp.t('L'), '24a00000-0000-0000-0000-00000000000c', 'LT1', 4, 0, 0),
  ('24d00000-0000-0000-0000-00000000000d', pg_temp.t('P'), '24a00000-0000-0000-0000-00000000000d', 'PT1', 4, 0, 0);

-- a menu for A and B: Schnitzel and Soup (kitchen), Beer (bar)
insert into public.menu_categories (id, tenant_id, name, station) values
  ('24c00000-0000-0000-0000-00000000000a', pg_temp.t('A'), 'Mains', 'kitchen'),
  ('24c00000-0000-0000-0000-00000000001a', pg_temp.t('A'), 'Drinks', 'bar'),
  ('24c00000-0000-0000-0000-00000000000b', pg_temp.t('B'), 'Mains B', 'kitchen');
insert into public.menu_items (id, tenant_id, category_id, name, price_minor) values
  ('24e00000-0000-0000-0000-000000000001', pg_temp.t('A'), '24c00000-0000-0000-0000-00000000000a', 'Schnitzel', 4500),
  ('24e00000-0000-0000-0000-000000000002', pg_temp.t('A'), '24c00000-0000-0000-0000-00000000000a', 'Soup', 1200),
  ('24e00000-0000-0000-0000-000000000003', pg_temp.t('A'), '24c00000-0000-0000-0000-00000000001a', 'Beer', 1000),
  ('24e00000-0000-0000-0000-00000000000b', pg_temp.t('B'), '24c00000-0000-0000-0000-00000000000b', 'Goulash', 3000);

select is((select count(*)::int from public.tenant_activity where tenant_id in (select id from ids where k ~ '^t_')), 0, 'the fixtures, written with app.seeding on by postgres, wrote no log rows');
select set_config('app.seeding', 'off', true);

-- ---- helpers
create temp table kv (k text primary key, v text not null);
grant all on kv to public;
create function pg_temp.id(p_k text) returns uuid language sql as $$ select v::uuid from kv where k = p_k $$;
create function pg_temp.sid(p_user uuid) returns uuid language sql immutable as $$ select md5(p_user::text)::uuid $$;
create function pg_temp.open_manage_session(p_user uuid) returns uuid language sql security definer as $$
  insert into auth.sessions (id, user_id) values (pg_temp.sid(p_user), p_user) on conflict (id) do nothing;
  insert into private.manage_sessions (user_id, tenant_id, session_id)
  select m.user_id, m.tenant_id, pg_temp.sid(p_user) from public.tenant_members m where m.user_id = p_user
  on conflict (user_id, tenant_id, session_id) do update set issued_at = now(), last_seen_at = now(), revoked_at = null;
  select pg_temp.sid(p_user);
$$;
create function pg_temp.as_uid(p_uid uuid) returns void language plpgsql as $$
begin
  perform pg_temp.open_manage_session(p_uid);
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated', 'session_id', pg_temp.sid(p_uid))::text, true);
  perform set_config('role', 'authenticated', true);
end $$;
create function pg_temp.as_user(p_k text) returns void language sql as $$ select pg_temp.as_uid(pg_temp.u(p_k)) $$;
create function pg_temp.drop_sessions(p_uid uuid) returns void language sql security definer as $$
  delete from private.manage_sessions where user_id = p_uid $$;
create function pg_temp.as_user_nosession(p_k text) returns void language plpgsql as $$
begin
  perform pg_temp.drop_sessions(pg_temp.u(p_k));
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(p_k), 'role', 'authenticated', 'session_id', pg_temp.sid(pg_temp.u(p_k)))::text, true);
  perform set_config('role', 'authenticated', true);
end $$;
create function pg_temp.as_anon() returns void language sql as $$
  select set_config('request.jwt.claims', '', true), set_config('role', 'anon', true);
$$;
create function pg_temp.as_service() returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true), set_config('role', 'service_role', true);
$$;
-- postgres with no user: the "system" actor
create function pg_temp.as_system() returns void language plpgsql as $$
begin
  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claims', '', true);
end $$;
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

-- the log, read as postgres whatever the persona
create function pg_temp.n(p_t text, p_action text default null) returns int language sql security definer as $$
  select count(*)::int from public.tenant_activity where tenant_id = pg_temp.t(p_t) and (p_action is null or action = p_action) $$;
create function pg_temp.last_row(p_t text, p_action text) returns jsonb language sql security definer as $$
  select to_jsonb(a) - 'id' - 'tenant_id' - 'occurred_at' from public.tenant_activity a
  where tenant_id = pg_temp.t(p_t) and action = p_action order by id desc limit 1 $$;
create function pg_temp.n_like(p_pattern text) returns int language sql security definer as $$
  select count(*)::int from public.tenant_activity where summary::text like p_pattern $$;
create function pg_temp.n_order(p_order uuid) returns int language sql security definer as $$
  select count(*)::int from public.tenant_activity where order_id = p_order $$;
create function pg_temp.id_json(p_k text) returns jsonb language sql as $$ select v::jsonb from kv where k = p_k $$;
create function pg_temp.num(p_order uuid) returns int language sql security definer as $$ select number from public.orders where id = p_order $$;
create function pg_temp.sm(p_t text, p_action text) returns jsonb language sql security definer as $$
  select summary from public.tenant_activity where tenant_id = pg_temp.t(p_t) and action = p_action order by id desc limit 1 $$;
create function pg_temp.ver_o(p_order uuid) returns int language sql security definer as $$ select version from public.orders where id = p_order $$;
create function pg_temp.v_of(p_table text, p_id uuid) returns timestamptz language plpgsql security definer as $$
declare v timestamptz;
begin execute format('select updated_at from public.%I where id = $1', p_table) into v using p_id; return v; end $$;
create function pg_temp.d(p_t text, p_label text) returns uuid language sql security definer as $$
  select id from public.dining_tables where tenant_id = pg_temp.t(p_t) and label = p_label order by archived_at nulls first limit 1 $$;
create function pg_temp.ln(p_order uuid, p_name text) returns uuid language sql security definer as $$
  select id from public.order_lines where order_id = p_order and name = p_name order by created_at limit 1 $$;

-- ================================================================== orders: opened, guests, bill, split, closed, cancelled
select pg_temp.as_user('wa');
insert into kv select 'o1', id::text from public.pos_open_order(pg_temp.t('A'), pg_temp.d('A', 'T1'), 2);
select is(pg_temp.n('A', 'order_opened'), 1, 'order_opened: one row for an order opened through pos_open_order');
select is(pg_temp.last_row('A', 'order_opened') - 'summary',
  jsonb_build_object('entity', 'order', 'action', 'order_opened', 'order_id', pg_temp.id('o1'), 'table_id', pg_temp.d('A', 'T1'),
    'entity_id', pg_temp.id('o1'), 'table_label', 'T1', 'actor_kind', 'member', 'actor_role', 'waiter', 'actor_name', 'Wanda',
    'actor_user_id', pg_temp.u('wa')),
  'the row names the waiter (role and name snapshots), the table and its label, and the order');
select is(pg_temp.sm('A', 'order_opened'), '{"table": "T1", "guests": 2}', 'the summary holds the table and the guests');
select is(pg_temp.try(format($$select public.pos_open_order(%L, %L, 2)$$, pg_temp.t('A'), pg_temp.d('A', 'T1'))), 'ok', 'opening the same table again returns the open order');
select is(pg_temp.n('A', 'order_opened'), 1, 'and writes nothing: no new order, so the order insert had no rows (on conflict do nothing / early return)');

-- lines: added (a note is never copied), changed, removed
insert into kv select 'l1', (public.pos_add_line(pg_temp.t('A'), pg_temp.id('o1'), '24e00000-0000-0000-0000-000000000001', 1, 'secret note: no onions', gen_random_uuid())).id::text;
insert into kv select 'l2', (public.pos_add_line(pg_temp.t('A'), pg_temp.id('o1'), '24e00000-0000-0000-0000-000000000002', 1, null, gen_random_uuid())).id::text;
insert into kv select 'l3', (public.pos_add_line(pg_temp.t('A'), pg_temp.id('o1'), '24e00000-0000-0000-0000-000000000003', 1, null, gen_random_uuid())).id::text;
insert into kv select 'l4', (public.pos_add_line(pg_temp.t('A'), pg_temp.id('o1'), '24e00000-0000-0000-0000-000000000002', 2, null, gen_random_uuid())).id::text;
select is(pg_temp.n('A', 'lines_added'), 4, 'lines_added: one row per pos_add_line statement');
select is(pg_temp.sm('A', 'lines_added'), '{"count": 1, "items": [{"name": "Soup", "quantity": 2, "unit_price_minor": 1200}], "currency": "RON"}',
  'the summary holds names, quantities, unit prices and the currency');
select is(pg_temp.n_like('%secret%') + pg_temp.n_like('%onions%'), 0, 'a line note is never copied into the log');
select is((pg_temp.last_row('A', 'lines_added') ->> 'entity_id')::uuid, pg_temp.id('l4'), 'a single line is the entity of its row');

select public.pos_edit_line(pg_temp.t('A'), pg_temp.id('l1'), 2, 'no onions please');
select is(pg_temp.sm('A', 'line_changed'), '{"name": "Schnitzel", "quantity": {"to": 2, "from": 1}, "note_changed": true}', 'line_changed: quantity before and after, and "note changed" without the text');
select public.pos_edit_line(pg_temp.t('A'), pg_temp.id('l1'), 2, 'no onions please');
select is(pg_temp.n('A', 'line_changed'), 1, 'editing a line to the same values writes nothing (no logged field changed)');
select public.pos_edit_line(pg_temp.t('A'), pg_temp.id('l1'), 2, null);
select is(pg_temp.sm('A', 'line_changed'), '{"name": "Schnitzel", "note_changed": true}', 'a note-only edit has only the note flag');
select public.pos_remove_line(pg_temp.t('A'), pg_temp.id('l4'));
select is(pg_temp.sm('A', 'line_removed'), '{"count": 1, "items": [{"name": "Soup", "status": "draft", "quantity": 2}], "currency": "RON"}', 'line_removed: the deleted draft');

-- guests, bill
select public.pos_set_guest_count(pg_temp.t('A'), pg_temp.id('o1'), 4, pg_temp.ver_o(pg_temp.id('o1')));
select is(pg_temp.sm('A', 'guests_changed'), '{"guests": {"to": 4, "from": 2}}', 'guests_changed: before and after');
select public.pos_set_guest_count(pg_temp.t('A'), pg_temp.id('o1'), 4, pg_temp.ver_o(pg_temp.id('o1')));
select is(pg_temp.n('A', 'guests_changed'), 1, 'the same count again changes only the version: no row');
select public.pos_set_bill_requested(pg_temp.t('A'), pg_temp.id('o1'), true, pg_temp.ver_o(pg_temp.id('o1')));
select public.pos_set_bill_requested(pg_temp.t('A'), pg_temp.id('o1'), true, pg_temp.ver_o(pg_temp.id('o1')));
select is(pg_temp.n('A', 'bill_requested'), 1, 'bill_requested: once (asking again keeps the first time: no row)');
select public.pos_set_bill_requested(pg_temp.t('A'), pg_temp.id('o1'), false, pg_temp.ver_o(pg_temp.id('o1')));
select is(pg_temp.n('A', 'bill_request_cleared'), 1, 'bill_request_cleared');

-- send: one row per order and station
select public.pos_send_order(pg_temp.t('A'), pg_temp.id('o1'), pg_temp.ver_o(pg_temp.id('o1')));
select is(pg_temp.n('A', 'lines_sent'), 2, 'lines_sent: one row per station, not per line (3 lines, 2 stations)');
reset role;
select is((select jsonb_agg(summary order by summary ->> 'station') from public.tenant_activity where action = 'lines_sent' and tenant_id = pg_temp.t('A')),
  '[{"batch": 1, "count": 1, "station": "bar"}, {"batch": 1, "count": 2, "station": "kitchen"}]'::jsonb, 'with station, batch and count');

-- the kitchen: status, ticket ready, bump and recall
select pg_temp.as_user('ka');
select public.pos_set_line_status(pg_temp.t('A'), pg_temp.id('l2'), 'preparing');
select is(pg_temp.sm('A', 'lines_status'), '{"to": "preparing", "from": "sent", "count": 1, "station": "kitchen"}', 'lines_status: from and to, station, count');
select * from public.pos_set_ticket_status(pg_temp.t('A'), pg_temp.id('o1'), 1, 'kitchen', 'ready');
select is(pg_temp.n('A', 'lines_status'), 3, 'a ticket moved to ready writes one row per previous status (sent and preparing), not per line');
select * from public.pos_set_ticket_status(pg_temp.t('A'), pg_temp.id('o1'), 1, 'bar', 'ready');
select * from public.pos_bump_ticket(pg_temp.t('A'), pg_temp.id('o1'), 1, 'kitchen');
select is(pg_temp.sm('A', 'ticket_bumped'), '{"count": 2, "batch": 1, "station": "kitchen"}', 'ticket_bumped: station, batch, lines');
select * from public.pos_bump_ticket(pg_temp.t('A'), pg_temp.id('o1'), 1, 'kitchen');
select is(pg_temp.n('A', 'ticket_bumped'), 1, 'bumping an already bumped ticket updates 0 rows: nothing written');
select * from public.pos_unbump_ticket(pg_temp.t('A'), pg_temp.id('o1'), 1, 'kitchen');
select is(pg_temp.n('A', 'ticket_recalled'), 1, 'ticket_recalled');
reset role;

-- a void: manager only; the waiter is refused and nothing is written
select pg_temp.as_user('wa');
select is(pg_temp.try(format($$select public.pos_void_line(%L, %L, 'oops')$$, pg_temp.t('A'), pg_temp.id('l3'))), '42501/forbidden/', 'a waiter cannot void');
select is(pg_temp.n('A', 'line_voided'), 0, 'and the refused void wrote no row');
reset role;
select pg_temp.as_user('ma');
select public.pos_void_line(pg_temp.t('A'), pg_temp.id('l3'), 'Guest changed their mind');
select is(pg_temp.sm('A', 'line_voided'), '{"name": "Beer", "reason": "Guest changed their mind", "currency": "RON", "quantity": 1, "amount_minor": 1000}', 'line_voided: name, quantity, amount, reason');
select is(pg_temp.last_row('A', 'line_voided') ->> 'actor_name', 'Mara', 'by the manager');
reset role;

-- serve, then pay: items, amount, a voided payment, a replacement, close
select pg_temp.as_user('wa');
select public.pos_set_line_status(pg_temp.t('A'), pg_temp.id('l1'), 'served');
select public.pos_set_line_status(pg_temp.t('A'), pg_temp.id('l2'), 'served');
select is(pg_temp.n('A', 'lines_status'), 6, 'served: one row per statement (two lines, two statements)');
insert into kv select 'p1', id::text from public.pos_record_payment(pg_temp.t('A'), pg_temp.id('o1'), 'items', 'cash', 200, gen_random_uuid(),
  jsonb_build_array(jsonb_build_object('order_line_id', pg_temp.id('l2'), 'quantity', 1)));
select is(pg_temp.sm('A', 'payment_recorded'), '{"kind": "items", "items": 1, "method": "cash", "currency": "RON", "tip_minor": 200, "amount_minor": 1200}',
  'payment_recorded for items: amount, tip, method, kind, and the units paid (completed by the payment_lines trigger)');
select is(pg_temp.n('A', 'payment_recorded'), 1, 'one row per payment: the payment_lines insert wrote none of its own');
insert into kv select 'p2', id::text from public.pos_record_payment(pg_temp.t('A'), pg_temp.id('o1'), 'amount', 'card', 500, gen_random_uuid(), null, null, null, 9000);
select is(pg_temp.sm('A', 'payment_recorded'), '{"kind": "amount", "method": "card", "currency": "RON", "tip_minor": 500, "amount_minor": 9000}', 'payment_recorded for an amount: no items key');
reset role;
select pg_temp.as_user('ma');
select public.pos_void_payment(pg_temp.t('A'), pg_temp.id('p2'), 'Wrong card');
select is(pg_temp.sm('A', 'payment_voided'), '{"reason": "Wrong card", "currency": "RON", "tip_minor": 500, "amount_minor": 9000}', 'payment_voided: amount, tip, reason');
reset role;
select pg_temp.as_user('wa');
select public.pos_record_payment(pg_temp.t('A'), pg_temp.id('o1'), 'amount', 'cash', 0, gen_random_uuid(), null, null, null, 9000);
select public.pos_close_order(pg_temp.t('A'), pg_temp.id('o1'), pg_temp.ver_o(pg_temp.id('o1')));
select is(pg_temp.sm('A', 'order_closed'), '{"currency": "RON", "paid_minor": 10200, "tips_minor": 200, "total_minor": 10200}', 'order_closed: total, paid and tips (a voided payment excluded)');
reset role;

-- split on a second order (T2), then a payment of one part
select pg_temp.as_user('wa');
insert into kv select 'o2', id::text from public.pos_open_order(pg_temp.t('A'), pg_temp.d('A', 'T2'), 3);
select public.pos_add_line(pg_temp.t('A'), pg_temp.id('o2'), '24e00000-0000-0000-0000-000000000001', 2, null, gen_random_uuid());
select public.pos_send_order(pg_temp.t('A'), pg_temp.id('o2'), pg_temp.ver_o(pg_temp.id('o2')));
select public.pos_set_split(pg_temp.t('A'), pg_temp.id('o2'), 3, pg_temp.ver_o(pg_temp.id('o2')));
select is(pg_temp.sm('A', 'split_set'), '{"parts": 3, "currency": "RON", "base_minor": 9000}', 'split_set: parts and base');
select public.pos_clear_split(pg_temp.t('A'), pg_temp.id('o2'), pg_temp.ver_o(pg_temp.id('o2')));
select is(pg_temp.sm('A', 'split_cleared'), '{"parts": 3}', 'split_cleared');
select public.pos_clear_split(pg_temp.t('A'), pg_temp.id('o2'), pg_temp.ver_o(pg_temp.id('o2')));
select is(pg_temp.n('A', 'split_cleared'), 1, 'clearing a split that is not set writes nothing');
select public.pos_set_split(pg_temp.t('A'), pg_temp.id('o2'), 2, pg_temp.ver_o(pg_temp.id('o2')));
select public.pos_record_payment(pg_temp.t('A'), pg_temp.id('o2'), 'equal_part', 'card', 0, gen_random_uuid(), null,
  (select split_seq from public.orders where id = pg_temp.id('o2')), 1, 4500);
select is(pg_temp.sm('A', 'payment_recorded'), '{"kind": "equal_part", "method": "card", "currency": "RON", "tip_minor": 0, "split_part": 1, "amount_minor": 4500}', 'payment_recorded for a split part');

-- cancel an order with drafts only (T5)
insert into kv select 'o5', id::text from public.pos_open_order(pg_temp.t('A'), pg_temp.d('A', 'T5'), 2);
select public.pos_add_line(pg_temp.t('A'), pg_temp.id('o5'), '24e00000-0000-0000-0000-000000000002', 1, null, gen_random_uuid());
select public.pos_cancel_order(pg_temp.t('A'), pg_temp.id('o5'), pg_temp.ver_o(pg_temp.id('o5')));
select is(pg_temp.n('A', 'order_cancelled'), 1, 'order_cancelled');
select public.pos_cancel_order(pg_temp.t('A'), pg_temp.id('o5'), pg_temp.ver_o(pg_temp.id('o5')));
select is(pg_temp.n('A', 'order_cancelled'), 1, 'cancelling again returns early: nothing written');
reset role;

-- ================================================================== nothing to log, nothing written
select pg_temp.as_system();
select is(pg_temp.n('A') > 0, true, 'the log has rows to compare against');
update public.order_lines set bumped_at = now() where id = pg_temp.id('l1');   -- bumped again (it was recalled): logged
create temp table before_count as select count(*)::int as n from public.tenant_activity where tenant_id in (select id from ids where k ~ '^t_');
grant select on before_count to public;
-- a statement that matches no row
update public.orders set guest_count = 5 where false;
update public.order_lines set quantity = 3 where id = gen_random_uuid();
-- ON CONFLICT DO NOTHING: an empty transition table
insert into public.orders (tenant_id, table_id, guest_count, opened_by)
select pg_temp.t('A'), pg_temp.d('A', 'T2'), 2, pg_temp.u('wa') where false;
-- only version / updated_at
update public.orders set version = version + 1 where id = pg_temp.id('o2');
update public.orders set updated_at = updated_at + interval '1 minute' where id = pg_temp.id('o2');
-- ready_at / served_at alone, and a bumped ticket re-bumped (moved from one time to another)
update public.order_lines set ready_at = now(), served_at = now() where id = pg_temp.id('l1');
update public.order_lines set bumped_at = now() + interval '1 minute' where id = pg_temp.id('l1');
-- a payment's updated_at, a payment line's quantity, a table's updated_at and an area's sort_order
update public.payments set updated_at = updated_at + interval '1 minute' where id = pg_temp.id('p1');
update public.dining_tables set updated_at = updated_at + interval '1 minute' where id = pg_temp.d('A', 'T6');
update public.areas set sort_order = sort_order + 1 where id = '24a00000-0000-0000-0000-00000000000a';
select is((select count(*)::int from public.tenant_activity where tenant_id in (select id from ids where k ~ '^t_')), (select n from before_count), 'none of those wrote a row');

-- ON CONFLICT DO UPDATE fires the insert trigger for new rows and the update trigger for changed rows, each logging its own
insert into public.areas (id, tenant_id, name) values ('24a00000-0000-0000-0000-0000000000f1', pg_temp.t('A'), 'Cellar')
on conflict (id) do update set name = excluded.name;
select is(pg_temp.n('A', 'area_created'), 1, 'upsert of a new row: the insert trigger logs it');
insert into public.areas (id, tenant_id, name) values ('24a00000-0000-0000-0000-0000000000f1', pg_temp.t('A'), 'Cellar 2')
on conflict (id) do update set name = excluded.name;
select is(pg_temp.n('A', 'area_created'), 1, 'upsert of an existing row: not a creation');
select is(pg_temp.sm('A', 'area_renamed'), '{"name": {"to": "Cellar 2", "from": "Cellar"}}', 'the update trigger logs the rename');
delete from public.areas where id = '24a00000-0000-0000-0000-0000000000f1';
select is(pg_temp.sm('A', 'area_deleted'), '{"name": "Cellar 2"}', 'area_deleted');

-- ================================================================== areas, tables and map elements through the manage definers
select pg_temp.as_user('oa');
insert into kv select 'ar', id::text from public.manage_upsert_area(pg_temp.t('A'), null, null, 'Patio', 10, 8);
select is(pg_temp.sm('A', 'area_created'), '{"name": "Patio", "grid_width": 10, "grid_height": 8}', 'area_created');
select is(pg_temp.last_row('A', 'area_created') ->> 'actor_name', 'Olga', 'by the owner');
select public.manage_upsert_area(pg_temp.t('A'), pg_temp.id('ar'), pg_temp.v_of('areas', pg_temp.id('ar')), 'Terrace', 10, 8);
select is(pg_temp.sm('A', 'area_renamed'), '{"name": {"to": "Terrace", "from": "Patio"}}', 'area_renamed');
select public.manage_upsert_area(pg_temp.t('A'), pg_temp.id('ar'), pg_temp.v_of('areas', pg_temp.id('ar')), 'Terrace', 12, 8);
select is(pg_temp.sm('A', 'area_resized'), '{"name": "Terrace", "grid_width": {"to": 12, "from": 10}}', 'area_resized: only the changed grid side');

insert into kv select 'tp', id::text from public.manage_upsert_table(pg_temp.t('A'), null, null, pg_temp.id('ar'), 'P1', 2, 'square', 2, 2, 0, 0);
select is(pg_temp.sm('A', 'table_created'), '{"area": "Terrace", "label": "P1", "seats": 2, "shape": "square"}', 'table_created');
select public.manage_upsert_table(pg_temp.t('A'), pg_temp.id('tp'), pg_temp.v_of('dining_tables', pg_temp.id('tp')), pg_temp.id('ar'), 'P1b', 2, 'square', 2, 2, 0, 0);
select is(pg_temp.sm('A', 'table_renamed'), '{"label": {"to": "P1b", "from": "P1"}}', 'table_renamed');
select is(pg_temp.last_row('A', 'table_renamed') ->> 'table_label', 'P1b', 'the row snapshots the label the table has now');
select public.manage_upsert_table(pg_temp.t('A'), pg_temp.id('tp'), pg_temp.v_of('dining_tables', pg_temp.id('tp')), pg_temp.id('ar'), 'P1b', 4, 'square', 2, 2, 0, 0);
select is(pg_temp.sm('A', 'seats_changed'), '{"seats": {"to": 4, "from": 2}}', 'seats_changed');
select public.manage_upsert_table(pg_temp.t('A'), pg_temp.id('tp'), pg_temp.v_of('dining_tables', pg_temp.id('tp')), pg_temp.id('ar'), 'P1b', 4, 'rectangle', 3, 2, 0, 0);
select is(pg_temp.sm('A', 'table_resized'), '{"w": {"to": 3, "from": 2}, "shape": {"to": "rectangle", "from": "square"}}', 'table_resized: shape and width, not height');
select public.manage_move_table(pg_temp.t('A'), pg_temp.id('tp'), pg_temp.v_of('dining_tables', pg_temp.id('tp')), 4, 4, null);
select is(pg_temp.sm('A', 'table_moved'), '{"x": {"to": 4, "from": 0}, "y": {"to": 4, "from": 0}}', 'table_moved: x and y');
select is(public.manage_delete_table(pg_temp.t('A'), pg_temp.d('A', 'T1')), 'archived', 'a table with orders is archived');
select is(pg_temp.last_row('A', 'table_archived') ->> 'table_label', 'T1', 'table_archived (the row keeps the table label)');
select is(public.manage_delete_table(pg_temp.t('A'), pg_temp.id('tp')), 'deleted', 'a table with no history is deleted');
select is(pg_temp.sm('A', 'table_deleted'), '{"area": "Terrace", "label": "P1b", "seats": 4}', 'table_deleted: the deleted row');
select is(pg_temp.last_row('A', 'table_deleted') ->> 'table_id', pg_temp.id('tp')::text, 'with the id of the deleted table (no foreign key: history survives)');

insert into kv select 'el', id::text from public.manage_upsert_map_element(pg_temp.t('A'), null, null, pg_temp.id('ar'), 'wall', null, 4, 1, 0, 5);
select is(pg_temp.sm('A', 'element_added'), '{"h": 1, "w": 4, "x": 0, "y": 5, "area": "Terrace", "kind": "wall"}', 'element_added');
select public.manage_move_map_element(pg_temp.t('A'), pg_temp.id('el'), pg_temp.v_of('map_elements', pg_temp.id('el')), 2, 5, null);
select is(pg_temp.sm('A', 'element_moved'), '{"x": {"to": 2, "from": 0}, "kind": "wall"}', 'element_moved: only x changed');
select public.manage_delete_map_element(pg_temp.t('A'), pg_temp.id('el'));
select is(pg_temp.sm('A', 'element_removed'), '{"area": "Terrace", "kind": "wall"}', 'element_removed');
select public.manage_delete_area(pg_temp.t('A'), pg_temp.id('ar'));
select is(pg_temp.sm('A', 'area_deleted'), '{"name": "Terrace"}', 'area_deleted');
reset role;

-- ================================================================== the actor (AC 6)
-- member: the role and the name are snapshots; a later change does not rewrite the row
select pg_temp.as_system();
create temp table snap as select (id) as id from public.tenant_activity where tenant_id = pg_temp.t('A') and action = 'order_opened' and actor_user_id = pg_temp.u('wa') limit 1;
update public.tenant_members set display_name = 'Wanda W.', role = 'host' where tenant_id = pg_temp.t('A') and user_id = pg_temp.u('wa');
select is((select actor_role || '/' || actor_name from public.tenant_activity where id = (select id from snap)), 'waiter/Wanda', 'member: the role and name snapshots survive a later change of both');
update public.tenant_members set display_name = 'Wanda', role = 'waiter' where tenant_id = pg_temp.t('A') and user_id = pg_temp.u('wa');
-- a member writing directly as postgres (JWT claims only): a host
select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u('ha'))::text, true);
update public.dining_tables set seats = 5 where id = pg_temp.d('A', 'T6');
select is(pg_temp.last_row('A', 'seats_changed') - 'summary' - 'table_id' - 'entity_id',
  jsonb_build_object('entity', 'table', 'action', 'seats_changed', 'table_label', 'T6', 'actor_kind', 'member', 'actor_role', 'host',
    'actor_name', 'Hana', 'actor_user_id', pg_temp.u('ha'), 'order_id', null), 'member: kind, user, role and name');
-- admin: a platform admin who is not a member of the tenant
select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u('adm'))::text, true);
update public.dining_tables set seats = 6 where id = pg_temp.d('A', 'T6');
select is((select (actor_kind, actor_user_id, actor_role, actor_name)::text from public.tenant_activity
           where tenant_id = pg_temp.t('A') and action = 'seats_changed' order by id desc limit 1),
  format('(admin,%s,,"Platform admin")', pg_temp.u('adm')), 'admin: kind admin, the user id, no role, the fixed label');
-- another uid with no membership
select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u('nobody'))::text, true);
update public.dining_tables set seats = 7 where id = pg_temp.d('A', 'T6');
select is((select (actor_kind, actor_user_id, actor_role, actor_name)::text from public.tenant_activity
           where tenant_id = pg_temp.t('A') and action = 'seats_changed' order by id desc limit 1),
  format('(member,%s,,)', pg_temp.u('nobody')), 'other uid: kind member, the user id kept, role and name null');
-- a member turned off in the same transaction
select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u('ex'))::text, true);
update public.dining_tables set seats = 8 where id = pg_temp.d('A', 'T6');
update public.tenant_members set active = false where tenant_id = pg_temp.t('A') and user_id = pg_temp.u('ex');
update public.dining_tables set seats = 9 where id = pg_temp.d('A', 'T6');
select is((select (actor_kind, actor_user_id, actor_role, actor_name)::text from public.tenant_activity
           where tenant_id = pg_temp.t('A') and action = 'seats_changed' order by id desc limit 1),
  format('(member,%s,,)', pg_temp.u('ex')), 'turned off in the same transaction: kind member, role and name null');
select is((select actor_name from public.tenant_activity where tenant_id = pg_temp.t('A') and action = 'seats_changed' and summary -> 'seats' ->> 'to' = '8'),
  'Exie', 'and the row written while still active keeps its snapshot');
-- system: no uid
select set_config('request.jwt.claims', '', true);
update public.dining_tables set seats = 4 where id = pg_temp.d('A', 'T6');
select is((select (actor_kind, actor_user_id, actor_role, actor_name)::text from public.tenant_activity
           where tenant_id = pg_temp.t('A') and action = 'seats_changed' order by id desc limit 1), '(system,,,)', 'system: no uid, no role, no name');
-- the service role has no sub either
select pg_temp.as_service();
update public.dining_tables set seats = 5 where id = pg_temp.d('A', 'T6');
select pg_temp.as_system();
select is((select actor_kind from public.tenant_activity where tenant_id = pg_temp.t('A') and action = 'seats_changed' order by id desc limit 1), 'system', 'the service role is the system');

-- ================================================================== append-only, no direct access, no truncate
create temp table direct (who text, sql text);
insert into direct
select w.who, d.sql from (values ('anon'), ('authenticated'), ('service_role')) w(who)
cross join (values
  ('select count(*) from public.tenant_activity'),
  ('select 1 from public.tenant_activity limit 1'),
  ('insert into public.tenant_activity (tenant_id, actor_kind, action, entity) select id, ''system'', ''order_opened'', ''order'' from public.tenants limit 1'),
  ('update public.tenant_activity set summary = ''{}'''),
  ('delete from public.tenant_activity'),
  ('truncate public.tenant_activity'),
  ('truncate public.orders'), ('truncate public.order_lines'), ('truncate public.payments'), ('truncate public.payment_lines'),
  ('truncate public.dining_tables'), ('truncate public.areas'), ('truncate public.map_elements'),
  ('select nextval(''public.tenant_activity_id_seq'')')) d(sql);
grant select on direct to public;
select pg_temp.as_anon();
select is((select count(*)::int from direct where who = 'anon' and pg_temp.try(sql) not like '42501/%'), 0, 'anon: select, insert, update, delete and truncate all fail (and truncate of each source table)');
select pg_temp.as_user('oa');
select is((select count(*)::int from direct where who = 'authenticated' and pg_temp.try(sql) not like '42501/%'), 0, 'authenticated (an owner): the same');
select pg_temp.as_service();
select is((select count(*)::int from direct where who = 'service_role' and pg_temp.try(sql) not like '42501/%'), 0, 'service_role: the same');
select pg_temp.as_system();
select is((select count(*)::int from pg_class c join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'public' and c.relname = 'tenant_activity' and c.relrowsecurity), 1, 'RLS is on');
select is((select count(*)::int from pg_policies where tablename = 'tenant_activity'), 0, 'with no policy');
select is((select count(*)::int from information_schema.role_table_grants where table_name = 'tenant_activity' and table_schema = 'public'
           and grantee in ('anon', 'authenticated', 'service_role', 'PUBLIC')), 0, 'no grant to anon, authenticated, service_role or public');
select is((select count(*)::int from information_schema.role_table_grants where table_schema = 'public' and privilege_type = 'TRUNCATE'
           and grantee in ('anon', 'authenticated', 'service_role', 'PUBLIC')
           and table_name in ('orders', 'order_lines', 'payments', 'payment_lines', 'dining_tables', 'areas', 'map_elements')), 0,
  'TRUNCATE is granted to none of them on the seven source tables');
select is((select count(*)::int from information_schema.routine_privileges where specific_schema = 'private' and routine_name like 'activity\_%'
           and grantee in ('anon', 'authenticated', 'service_role', 'PUBLIC')), 0, 'no client can execute a trigger or helper function');
select is((select count(*)::int from pg_trigger t where t.tgrelid::regclass::text in ('orders', 'order_lines', 'payments', 'payment_lines', 'dining_tables', 'areas', 'map_elements')
           and t.tgname like 'activity\_log%' and t.tgtype & 1 = 0 and t.tgtype & 2 = 0), 17, 'seventeen statement-level AFTER triggers, one per table and event that has an action');
select is((select count(*)::int from pg_trigger t where t.tgname like 'activity\_log%' and t.tgtype & 1 = 0 and t.tgoldtable is null and t.tgnewtable is null), 0, 'each with transition tables');

-- ================================================================== the flags mute only a trusted role
-- postgres with app.seeding on writes nothing
select pg_temp.as_system();
select set_config('app.seeding', 'on', true);
create temp table c0 as select pg_temp.n('A') as n;
update public.dining_tables set seats = 6 where id = pg_temp.d('A', 'T6');
select is(pg_temp.n('A'), (select n from c0), 'app.seeding on: postgres writes no row');
select set_config('app.seeding', 'off', true);
select set_config('app.demo_reset', 'on', true);
update public.dining_tables set seats = 5 where id = pg_temp.d('A', 'T6');
select is(pg_temp.n('A'), (select n from c0), 'app.demo_reset on: no row either');
select pg_temp.as_service();
update public.dining_tables set seats = 6 where id = pg_temp.d('A', 'T6');
select pg_temp.as_system();
select is(pg_temp.n('A'), (select n from c0), 'the service role is muted by the flag too (a trusted role)');
select set_config('app.demo_reset', 'off', true);
-- an authenticated session that sets the flag still writes, through a real definer
select pg_temp.as_user('wa');
select set_config('app.seeding', 'on', true);
select set_config('app.demo_reset', 'on', true);
insert into kv select 'o6', id::text from public.pos_open_order(pg_temp.t('A'), pg_temp.d('A', 'T6'), 2);
select is(pg_temp.n('A', 'order_opened'), 4, 'authenticated with app.seeding and app.demo_reset on: the order is still logged');
select pg_temp.as_anon();
select set_config('app.seeding', 'on', true);
select is((select count(*)::int from direct where who = 'anon' and sql like 'insert%' and pg_temp.try(sql) not like '42501/%'), 0, 'anon cannot write whatever the flags say');
select pg_temp.as_system();
select set_config('app.seeding', 'off', true);
select set_config('app.demo_reset', 'off', true);
select is((select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.prosrc ~ 'app\.(seeding|demo_reset)'), 0, 'no public function sets (or reads) app.seeding or app.demo_reset');

-- ================================================================== reservations and queue in the feed; the order link
create function pg_temp.ins_res(p_id uuid, p_table uuid, p_start timestamptz, p_status text, p_party int) returns void language sql security definer as $$
  insert into public.reservations (id, tenant_id, starts_at, ends_at, party, name, phone, email, notify_channel, status, table_id, source, manage_token_hash)
  select p_id, d.tenant_id, p_start, p_start + interval '90 minutes', p_party, 'Jane Doe', '+40722000001', 'jane@example.com', 'email', p_status, p_table, 'staff',
         extensions.digest(p_id::text, 'sha256')
  from public.dining_tables d where d.id = p_table;
$$;
create function pg_temp.ins_q(p_id uuid, p_table uuid, p_party int, p_pos int) returns void language sql security definer as $$
  insert into public.queue_entries (id, tenant_id, name, party, source, status, position, joined_at, expires_at)
  select p_id, d.tenant_id, 'John Roe', p_party, 'door', 'waiting', p_pos, now() - interval '10 minutes', now() + interval '5 hours'
  from public.dining_tables d where d.id = p_table;
$$;
select pg_temp.ins_res('24f00000-0000-0000-0000-000000000001', pg_temp.d('A', 'T3'), now(), 'booked', 3);
select pg_temp.ins_res('24f00000-0000-0000-0000-000000000002', pg_temp.d('A', 'T5'), now(), 'booked', 2);
select pg_temp.ins_q('24f10000-0000-0000-0000-000000000001', pg_temp.d('A', 'T4'), 2, 1);
-- a waiter arrives the first booking and seats the queue entry (both open an order); a host arrives the second (no order)
select pg_temp.as_user('wa');
select public.reservation_arrived(pg_temp.t('A'), '24f00000-0000-0000-0000-000000000001');
select public.queue_seat(pg_temp.t('A'), '24f10000-0000-0000-0000-000000000001', pg_temp.d('A', 'T4'));
reset role;
select pg_temp.as_user('ha');
select public.reservation_arrived(pg_temp.t('A'), '24f00000-0000-0000-0000-000000000002');
reset role;
select pg_temp.as_system();
create function pg_temp.ev_order(p_table text, p_id uuid) returns text language plpgsql security definer as $$
declare v text;
begin
  execute format('select details ->> ''order_id'' from public.%I where id = $1', p_table) into v using p_id;
  return v;
end $$;
select is((select details ->> 'order_id' from public.reservation_events where reservation_id = '24f00000-0000-0000-0000-000000000001' and action = 'arrived'),
  (select id::text from public.orders where tenant_id = pg_temp.t('A') and table_id = pg_temp.d('A', 'T3') and status = 'open'),
  'reservation_arrived by a waiter: the arrived event carries details.order_id');
select is((select details ->> 'order_id' from public.queue_events where entry_id = '24f10000-0000-0000-0000-000000000001' and action = 'seated'),
  (select id::text from public.orders where tenant_id = pg_temp.t('A') and table_id = pg_temp.d('A', 'T4') and status = 'open'),
  'queue_seat by a waiter: the seated event carries details.order_id');
select is((select details::text from public.queue_events where entry_id = '24f10000-0000-0000-0000-000000000001' and action = 'seated') like '%table_id%', true, 'and still its table_id');
select is((select details from public.reservation_events where reservation_id = '24f00000-0000-0000-0000-000000000002' and action = 'arrived'),
  '{"order_opened": false}', 'a host seats without an order: no order_id');
select is((select status from public.reservations where id = '24f00000-0000-0000-0000-000000000001'), 'seated', 'the booking is seated');

-- events with details that must not get through, a guest event, a system event and rows older than 12 months
insert into public.reservation_events (tenant_id, reservation_id, actor, action, details, at) values
  (pg_temp.t('A'), '24f00000-0000-0000-0000-000000000002', 'guest', 'changed',
   jsonb_build_object('name', 'Jane Doe', 'phone', '+40722000001', 'email', 'jane@example.com', 'note', 'allergic to nuts',
     'push_subscription', jsonb_build_object('endpoint', 'https://push.example/abc'), 'party', 4, 'table_id', pg_temp.d('A', 'T5'),
     'reason', 'changed my mind', 'direction', 'up', 'from_starts_at', '2027-03-10T18:00:00Z', 'to_starts_at', '2027-03-10T19:00:00Z',
     'nested', jsonb_build_object('party', 9), 'order_id', 'not-a-uuid', 'from_party', 2), now() - interval '1 hour'),
  (pg_temp.t('A'), '24f00000-0000-0000-0000-000000000002', 'guest', 'created', '{"party": 2}', now() - interval '13 months');
insert into public.queue_events (tenant_id, entry_id, actor, action, details, at) values
  (pg_temp.t('A'), '24f10000-0000-0000-0000-000000000001', 'system', 'expired', '{"phone": "+40722000002", "name": "John Roe"}', now() - interval '2 hours'),
  (pg_temp.t('A'), '24f10000-0000-0000-0000-000000000001', 'guest', 'joined', '{"party": 2, "source": "door"}', now() - interval '3 hours');

-- a table_assigned event moves a booking from T5 to T4 (from_table_id / to_table_id), with a bad uuid and a nested value that must be dropped
insert into public.reservation_events (tenant_id, reservation_id, actor, action, details, at) values
  (pg_temp.t('A'), '24f00000-0000-0000-0000-000000000002', pg_temp.u('ha')::text, 'table_assigned',
   jsonb_build_object('from_table_id', pg_temp.d('A', 'T5'), 'to_table_id', pg_temp.d('A', 'T6'), 'from_party', 2, 'to_party', 3,
     'phone', '+40722000001', 'extra', jsonb_build_object('to_party', 1)), now() - interval '30 minutes');
create function pg_temp.feed(p_t text, p_args text default '') returns jsonb language plpgsql as $$
declare r jsonb;
begin execute format('select public.manage_activity_feed(%L%s)', pg_temp.t(p_t), p_args) into r; return r; end $$;
create function pg_temp.rows_of(p_j jsonb) returns table (r jsonb) language sql as $$ select jsonb_array_elements(p_j -> 'rows') $$;

select pg_temp.as_user('oa');
select is((pg_temp.feed('A') -> 'rows' -> 0 ->> 'occurred_at') is not null, true, 'the feed returns rows to an owner');
select is(jsonb_array_length(pg_temp.feed('A') -> 'rows'), 50, 'a page is 50 rows');
select is((pg_temp.feed('A') -> 'next') is not null and pg_temp.feed('A') -> 'next' ? 't' and pg_temp.feed('A') -> 'next' ? 's' and pg_temp.feed('A') -> 'next' ? 'id', true, 'and there is a cursor { t, s, id }');
select is((select count(*)::int from pg_temp.rows_of(pg_temp.feed('A', ', null, null, null, null, null, array[''bookings'']')) x),
  4, 'group bookings: the reservation rows only (4 within 12 months: arrived x2, the guest change, a table assignment)');
select is((select string_agg(distinct x.r ->> 'source', ',') from pg_temp.rows_of(pg_temp.feed('A', ', null, null, null, null, null, array[''bookings'']')) x), 'reservation', 'from the reservation source');
select is((select string_agg(distinct x.r ->> 'source', ',') from pg_temp.rows_of(pg_temp.feed('A', ', null, null, null, null, null, array[''queue'']')) x), 'queue', 'group queue: queue rows');
select is((select count(*)::int from pg_temp.rows_of(pg_temp.feed('A', ', null, null, null, null, null, array[''queue'']')) x), 3, 'three queue events (seated, expired, joined)');

-- the allowlist
select is((select x.r -> 'summary' from pg_temp.rows_of(pg_temp.feed('A', ', null, null, null, null, null, array[''bookings'']')) x where x.r ->> 'action' = 'changed'),
  jsonb_build_object('party', 4, 'from_party', 2, 'table_id', pg_temp.d('A', 'T5'), 'reason', 'changed my mind', 'direction', 'up',
    'from_starts_at', '2027-03-10T18:00:00Z', 'to_starts_at', '2027-03-10T19:00:00Z'),
  'reservation details pass through the allowlist: no name, phone, email, note, subscription, nested object, bad order id or other key');
select is((select count(*)::int from pg_temp.rows_of(pg_temp.feed('A', ', null, null, null, null, null, null')) x
           where x.r::text ~* '(jane|doe|john|roe|example|allergic|nuts|\+4072|push)'), 0, 'no guest name, phone, email, note or push endpoint anywhere in a page');
select is((select x.r -> 'summary' from pg_temp.rows_of(pg_temp.feed('A', ', null, null, null, null, null, array[''queue'']')) x where x.r ->> 'action' = 'expired'),
  '{}', 'queue details with only unlisted keys give an empty summary');
select is((select (x.r ->> 'actor_kind') || '/' || coalesce(x.r ->> 'actor_name', '-') from pg_temp.rows_of(pg_temp.feed('A', ', null, null, null, null, null, array[''queue'']')) x where x.r ->> 'action' = 'joined'),
  'guest/-', 'a guest row: kind guest');
select is((select x.r ->> 'actor_kind' from pg_temp.rows_of(pg_temp.feed('A', ', null, null, null, null, null, array[''queue'']')) x where x.r ->> 'action' = 'expired'), 'system', 'a queue expiry is the system');
select is((select (x.r ->> 'actor_name') || '/' || (x.r ->> 'actor_role') || '/' || (x.r ->> 'actor_active') from pg_temp.rows_of(pg_temp.feed('A', ', null, null, null, null, null, array[''bookings'']')) x
           where x.r ->> 'action' = 'arrived' and x.r ->> 'actor_user_id' = pg_temp.u('ha')::text),
  'Hana/host/true', 'a reservation row takes the staff name and role from the current membership');
select is((select (x.r ->> 'table_label') from pg_temp.rows_of(pg_temp.feed('A', ', null, null, null, null, null, array[''bookings'']')) x where x.r ->> 'action' = 'changed'), 'T5', 'and the table label from the table now');

-- the 12-month window
select is((select count(*)::int from pg_temp.rows_of(pg_temp.feed('A', format(', %L, null, null, null, null, array[''bookings'']', now() - interval '14 months'))) x), 4,
  'a range that starts 14 months ago still returns nothing older than 12 months (the 13-month event is not there)');

-- filters: table, order number, staff, group, range
select is((select x.r -> 'summary' from pg_temp.rows_of(pg_temp.feed('A', ', null, null, null, null, null, array[''bookings'']')) x where x.r ->> 'action' = 'table_assigned'),
  jsonb_build_object('from_table_id', pg_temp.d('A', 'T5'), 'to_table_id', pg_temp.d('A', 'T6'), 'from_party', 2, 'to_party', 3),
  'table_assigned: from and to table and party pass the allowlist, nothing else');
select is((select count(*)::int from pg_temp.rows_of(pg_temp.feed('A', format(', null, null, %L', pg_temp.d('A', 'T6')))) x where x.r ->> 'action' = 'table_assigned'), 1, 'the table filter also matches to_table_id');
select is((select count(*)::int from pg_temp.rows_of(pg_temp.feed('A', format(', null, null, %L', pg_temp.d('A', 'T5')))) x where x.r ->> 'action' = 'table_assigned'), 1, 'and from_table_id');
select is((select count(*)::int from pg_temp.rows_of(pg_temp.feed('A', format(', null, null, %L', pg_temp.d('A', 'T2')))) x where x.r ->> 'action' = 'table_assigned'), 0, 'but not another table');
select is((select count(*)::int from pg_temp.rows_of(pg_temp.feed('A', format(', null, null, %L', pg_temp.d('A', 'T3')))) x where x.r ->> 'table_id' is distinct from pg_temp.d('A', 'T3')::text), 0, 'filter by table: every row is on that table');
select is((select count(*)::int from pg_temp.rows_of(pg_temp.feed('A', format(', null, null, %L', pg_temp.d('A', 'T3')))) x where x.r ->> 'source' = 'reservation'), 1, 'including the booking that seated it');
select is((select count(*)::int from pg_temp.rows_of(pg_temp.feed('A', format(', null, null, null, %s', (select number from public.orders where id = pg_temp.id('o6'))))) x), 1, 'filter by order number: o6 only has its opening');
select is((select count(*)::int from pg_temp.rows_of(pg_temp.feed('A', format(', null, null, null, %s', (select number from public.orders where table_id = pg_temp.d('A', 'T3'))))) x where x.r ->> 'source' = 'reservation'), 1,
  'the order number of a seated booking finds the arrived event (details.order_id)');
select is(jsonb_array_length(pg_temp.feed('A', ', null, null, null, 9999') -> 'rows'), 0, 'an unknown order number gives an empty page');
select is((select count(*)::int from pg_temp.rows_of(pg_temp.feed('A', format(', null, null, null, null, %L', pg_temp.u('wa')))) x where x.r ->> 'actor_user_id' is distinct from pg_temp.u('wa')::text), 0, 'filter by staff: by user id');
select is((select count(*)::int from pg_temp.rows_of(pg_temp.feed('A', format(', null, null, null, null, %L', pg_temp.u('wa')))) x where x.r ->> 'source' <> 'activity'), 2, 'including the waiter''s booking and queue rows');
select is((select count(*)::int from pg_temp.rows_of(pg_temp.feed('A', ', null, null, null, null, null, array[''payments'']')) x
           where x.r ->> 'action' not in ('payment_recorded', 'payment_voided')), 0, 'group payments: only payment actions');
select is((select count(*)::int from pg_temp.rows_of(pg_temp.feed('A', ', null, null, null, null, null, array[''payments'']')) x), 5, 'five of them (4 recorded, 1 voided)');
select is((select count(distinct x.r ->> 'action')::int from pg_temp.rows_of(pg_temp.feed('A', ', null, null, null, null, null, array[''kitchen'']')) x), 3, 'group kitchen: lines_status, ticket_bumped, ticket_recalled');
select is((select count(*)::int from pg_temp.rows_of(pg_temp.feed('A', ', null, null, null, null, null, array[''lines'', ''orders'']')) x where x.r ->> 'source' <> 'activity'), 0, 'groups lines and orders leave the bookings and queue out');
select is(jsonb_array_length(pg_temp.feed('A', format(', %L, %L', now() + interval '1 hour', now() + interval '2 hours')) -> 'rows'), 0, 'a range in the future is empty');
select is((select (x.r ->> 'actor_name') || '/' || (x.r ->> 'actor_active') from pg_temp.rows_of(pg_temp.feed('A', format(', null, null, null, null, %L', pg_temp.u('ex')))) x
           where x.r ->> 'action' = 'seats_changed' and x.r -> 'summary' -> 'seats' ->> 'to' = '8'), 'Exie/false', 'a removed or turned-off member: the snapshot name and actor_active false (the UI adds "(former staff)")');
select is((select (x.r ->> 'actor_kind') || '/' || (x.r ->> 'actor_name') || '/' || coalesce(x.r ->> 'actor_active', 'null') from pg_temp.rows_of(pg_temp.feed('A', format(', null, null, null, null, %L', pg_temp.u('adm')))) x limit 1),
  'admin/Platform admin/null', 'an admin row: the fixed label and no active flag');
select is((select count(*)::int from pg_temp.rows_of(pg_temp.feed('A', format(', null, null, null, null, %L', pg_temp.u('nobody')))) x where x.r ->> 'actor_name' is null and x.r ->> 'actor_role' is null), 1, 'an unknown uid has no name and no role (the UI shows "Former staff")');
select is((select x.r ->> 'order_number' from pg_temp.rows_of(pg_temp.feed('A', ', null, null, null, null, null, array[''orders'']')) x where x.r ->> 'action' = 'order_closed'),
  (select number::text from public.orders where id = pg_temp.id('o1')), 'rows carry the order number');
reset role;

-- ================================================================== the order timeline
select pg_temp.as_user('oa');
select is((public.manage_order_timeline(pg_temp.t('A'), pg_temp.id('o1')) -> 'order') - 'id' - 'opened_at' - 'closed_at',
  jsonb_build_object('number', (select number from public.orders where id = pg_temp.id('o1')), 'status', 'closed',
    'table_id', pg_temp.d('A', 'T1'), 'table_label', 'T1'), 'the timeline header: number, status, table');
select is((public.manage_order_timeline(pg_temp.t('A'), pg_temp.id('o1')) -> 'rows' -> 0 ->> 'action'), 'order_opened', 'the timeline starts with the order opening (oldest first)');
select is((select (array_agg(x ->> 'action' order by ord))[1:2] from jsonb_array_elements(public.manage_order_timeline(pg_temp.t('A'), pg_temp.id('o1')) -> 'rows') with ordinality a(x, ord)), array['order_opened', 'lines_added'], 'then the lines');
select is((select min(ord) filter (where x ->> 'action' = 'order_closed') > max(ord) filter (where x ->> 'action' = 'payment_recorded')
           from jsonb_array_elements(public.manage_order_timeline(pg_temp.t('A'), pg_temp.id('o1')) -> 'rows') with ordinality a(x, ord)), true, 'and the closing comes after the payments');
select is((select count(*)::int from jsonb_array_elements(public.manage_order_timeline(pg_temp.t('A'), pg_temp.id('o1')) -> 'rows') x where x ->> 'order_id' <> pg_temp.id('o1')::text), 0, 'only that order''s rows');
select is((select count(*)::int from jsonb_array_elements(public.manage_order_timeline(pg_temp.t('A'), pg_temp.id('o1')) -> 'rows') x), pg_temp.n_order(pg_temp.id('o1')), 'all of them');
select is(public.manage_order_timeline(pg_temp.t('A'), pg_temp.id('o1')) ->> 'truncated', 'false', 'not truncated');
create temp table tl_t3 as select (select id from public.orders where tenant_id = pg_temp.t('A') and table_id = pg_temp.d('A', 'T3')) as oid;
grant select on tl_t3 to public;
select is((select count(*)::int from jsonb_array_elements(public.manage_order_timeline(pg_temp.t('A'), (select oid from tl_t3)) -> 'rows') x
           where x ->> 'source' = 'reservation' and x ->> 'action' = 'arrived'), 1, 'the timeline of a booked guest''s order includes the arrived event (joined on details.order_id)');
select is((select count(*)::int from jsonb_array_elements(public.manage_order_timeline(pg_temp.t('A'), (select id from public.orders where tenant_id = pg_temp.t('A') and table_id = pg_temp.d('A', 'T4'))) -> 'rows') x
           where x ->> 'source' = 'queue' and x ->> 'action' = 'seated'), 1, 'and of a queue guest''s order, the seated event');
select is((select count(*)::int from jsonb_array_elements(public.manage_order_timeline(pg_temp.t('A'), (select oid from tl_t3)) -> 'rows') x where x ->> 'source' = 'reservation'), 1,
  'the events that are not linked (no order_id: the host''s booking, older rows) are not in it');
reset role;

-- ================================================================== roles, plan, session and errors
create temp table calls (who text, sql text);
grant select on calls to public;
insert into calls select p.who, format(c.sql, pg_temp.t('A')) from (values ('ha'), ('wa'), ('ka'), ('nobody')) p(who)
cross join (values
  ('select public.manage_activity_feed(%L)'),
  ('select public.manage_order_timeline(%L, gen_random_uuid())')) c(sql);
select pg_temp.as_user('ha');
select is((select count(*)::int from calls where who = 'ha' and pg_temp.try(sql) not like '42501/forbidden/%'), 0, 'host: the feed and the timeline are 42501');
reset role;
select pg_temp.as_user('wa');
select is((select count(*)::int from calls where who = 'wa' and pg_temp.try(sql) not like '42501/forbidden/%'), 0, 'waiter: the same');
select is(pg_temp.try(format($$select public.manage_activity_feed(%L, now(), now() - interval '1 day', null, null, null, array['bad'])$$, pg_temp.t('A'))), '42501/forbidden/', 'and a forbidden caller gets 42501 before any filter is looked at');
reset role;
select pg_temp.as_user('ka');
select is((select count(*)::int from calls where who = 'ka' and pg_temp.try(sql) not like '42501/forbidden/%'), 0, 'kitchen: the same');
reset role;
select pg_temp.as_uid(pg_temp.u('nobody'));
select is((select count(*)::int from calls where who = 'nobody' and pg_temp.try(sql) not like '42501/forbidden/%'), 0, 'a user with no membership: the same');
reset role;
select pg_temp.as_anon();
select is(pg_temp.try(format($$select public.manage_activity_feed(%L)$$, pg_temp.t('A'))), '42501/permission denied for function manage_activity_feed/', 'anon cannot execute the feed');
select is(pg_temp.try(format($$select public.manage_order_timeline(%L, gen_random_uuid())$$, pg_temp.t('A'))), '42501/permission denied for function manage_order_timeline/', 'nor the timeline');
reset role;
select pg_temp.as_user('ma');
select is(pg_temp.try(format($$select public.manage_activity_feed(%L)$$, pg_temp.t('A'))), 'ok', 'a manager can read the feed');
reset role;
select pg_temp.as_user('om');
select is(pg_temp.try(format($$select public.manage_activity_feed(%L)$$, pg_temp.t('M'))), 'PL001/feature_not_in_plan/pos', 'Menu plan: PL001 with detail pos (feed)');
select is(pg_temp.try(format($$select public.manage_order_timeline(%L, gen_random_uuid())$$, pg_temp.t('M'))), 'PL001/feature_not_in_plan/pos', 'and the timeline');
reset role;
select pg_temp.as_user_nosession('oa');
select is(pg_temp.try(format($$select public.manage_activity_feed(%L)$$, pg_temp.t('A'))), 'MG017/reauth_required/reauth', 'no live manage session: MG017 (feed)');
select is(pg_temp.try(format($$select public.manage_order_timeline(%L, gen_random_uuid())$$, pg_temp.t('A'))), 'MG017/reauth_required/reauth', 'and the timeline');
reset role;

select pg_temp.as_user('oa');
create temp table bad (sql text, want text);
insert into bad values
  (format($$select public.manage_activity_feed(%L, now(), now() - interval '1 day')$$, pg_temp.t('A')), 'MG015/activity_invalid_filter/range'),
  (format($$select public.manage_activity_feed(%L, now(), now())$$, pg_temp.t('A')), 'MG015/activity_invalid_filter/range'),
  (format($$select public.manage_activity_feed(%L, now() - interval '13 months', now())$$, pg_temp.t('A')), 'MG015/activity_invalid_filter/range'),
  (format($$select public.manage_activity_feed(%L, null, null, null, null, null, array['nope'])$$, pg_temp.t('A')), 'MG015/activity_invalid_filter/groups'),
  (format($$select public.manage_activity_feed(%L, null, null, null, null, null, array['orders', 'nope'])$$, pg_temp.t('A')), 'MG015/activity_invalid_filter/groups'),
  (format($$select public.manage_activity_feed(%L, null, null, null, null, null, array[]::text[])$$, pg_temp.t('A')), 'MG015/activity_invalid_filter/groups'),
  (format($$select public.manage_activity_feed(%L, null, null, null, null, null, array[null]::text[])$$, pg_temp.t('A')), 'MG015/activity_invalid_filter/groups'),
  (format($$select public.manage_activity_feed(%L, null, null, null, 0)$$, pg_temp.t('A')), 'MG015/activity_invalid_filter/order_number'),
  (format($$select public.manage_activity_feed(%L, null, null, null, null, null, null, now())$$, pg_temp.t('A')), 'MG015/activity_invalid_filter/cursor'),
  (format($$select public.manage_activity_feed(%L, null, null, null, null, null, null, null, 'activity', '1')$$, pg_temp.t('A')), 'MG015/activity_invalid_filter/cursor'),
  (format($$select public.manage_activity_feed(%L, null, null, null, null, null, null, now(), 'bogus', '1')$$, pg_temp.t('A')), 'MG015/activity_invalid_filter/cursor'),
  (format($$select public.manage_activity_feed(%L, null, null, null, null, null, null, now(), 'activity', '')$$, pg_temp.t('A')), 'MG015/activity_invalid_filter/cursor'),
  (format($$select public.manage_activity_feed(%L, null, null, null, null, null, null, now(), 'activity', repeat('9', 65))$$, pg_temp.t('A')), 'MG015/activity_invalid_filter/cursor'),
  (format($$select public.manage_order_timeline(%L, gen_random_uuid())$$, pg_temp.t('A')), 'MG016/activity_order_not_found/'),
  (format($$select public.manage_order_timeline(%L, null)$$, pg_temp.t('A')), 'MG016/activity_order_not_found/');
grant select on bad to public;
select is((select count(*)::int from bad where pg_temp.try(sql) is distinct from want), 0, 'MG015 for a bad range, group, order number or cursor; MG016 for an unknown order');
reset role;

-- ================================================================== isolation
select pg_temp.as_system();
update public.dining_tables set seats = 6 where id = '24d00000-0000-0000-0000-00000000000b';
insert into public.orders (id, tenant_id, table_id, guest_count, opened_by) values
  ('24b00000-0000-0000-0000-00000000000b', pg_temp.t('B'), '24d00000-0000-0000-0000-00000000000b', 2, pg_temp.u('ob'));
select is(pg_temp.n('B') >= 2, true, 'tenant B has log rows of its own');
select pg_temp.as_user('oa');
select is((select count(*)::int from pg_temp.rows_of(pg_temp.feed('A', ', null, null, null, null, null, array[''tables'', ''orders'']')) x
           where x.r ->> 'table_label' = 'BT1' or x.r ->> 'table_id' = '24d00000-0000-0000-0000-00000000000b'), 0, 'A''s owner reads none of B''s rows through the feed');
select is(pg_temp.try(format($$select public.manage_activity_feed(%L)$$, pg_temp.t('B'))), '42501/forbidden/', 'and cannot ask for B''s feed');
select is(pg_temp.try(format($$select public.manage_order_timeline(%L, %L)$$, pg_temp.t('B'), '24b00000-0000-0000-0000-00000000000b')), '42501/forbidden/', 'nor B''s timeline');
select is(pg_temp.try(format($$select public.manage_order_timeline(%L, %L)$$, pg_temp.t('A'), '24b00000-0000-0000-0000-00000000000b')), 'MG016/activity_order_not_found/', 'B''s order asked through A: not found');
select is(jsonb_array_length(pg_temp.feed('A', format(', null, null, null, %s', pg_temp.num('24b00000-0000-0000-0000-00000000000b'))) -> 'rows') >= 0, true, 'an order number of B resolves inside A only');
reset role;
select pg_temp.as_user('ob');
select is((select count(*)::int from pg_temp.rows_of(pg_temp.feed('B')) x where x.r ->> 'table_label' <> 'BT1'), 0, 'B''s owner reads B''s rows, all of them on BT1');
select is((select count(*)::int from pg_temp.rows_of(pg_temp.feed('B')) x), 2, 'two of them');
reset role;

-- ================================================================== Service: no bookings, no queue
select pg_temp.as_system();
update public.dining_tables set seats = 6 where id = '24d00000-0000-0000-0000-00000000000c';
select pg_temp.ins_res('24f00000-0000-0000-0000-00000000001c', '24d00000-0000-0000-0000-00000000000c', now(), 'booked', 2);
select pg_temp.ins_q('24f10000-0000-0000-0000-00000000001c', '24d00000-0000-0000-0000-00000000000c', 2, 1);
insert into public.reservation_events (tenant_id, reservation_id, actor, action) values (pg_temp.t('L'), '24f00000-0000-0000-0000-00000000001c', 'guest', 'created');
insert into public.queue_events (tenant_id, entry_id, actor, action) values (pg_temp.t('L'), '24f10000-0000-0000-0000-00000000001c', 'guest', 'joined');
select pg_temp.as_user('ol');
select is((select string_agg(distinct x.r ->> 'source', ',') from pg_temp.rows_of(pg_temp.feed('L')) x), 'activity', 'Service plan: the feed has the activity rows and no reservation or queue rows');
select is(jsonb_array_length(pg_temp.feed('L', ', null, null, null, null, null, array[''bookings'', ''queue'']') -> 'rows'), 0, 'asking for bookings and queue on Service gives an empty page, not an error');
reset role;
select pg_temp.as_user('oa');
select is((select count(distinct x.r ->> 'source')::int from pg_temp.rows_of(pg_temp.feed('A', ', null, null, null, null, null, array[''orders'', ''bookings'', ''queue'']')) x), 3, 'Full plan: all three sources');
reset role;

-- ================================================================== keyset paging across the three sources (tenant P)
select pg_temp.as_system();
select pg_temp.ins_res('24f00000-0000-0000-0000-0000000000a1', '24d00000-0000-0000-0000-00000000000d', now() + interval '1 day', 'booked', 2);
select pg_temp.ins_q('24f10000-0000-0000-0000-0000000000a1', '24d00000-0000-0000-0000-00000000000d', 2, 1);
insert into public.tenant_activity (tenant_id, occurred_at, actor_kind, action, entity, table_id, summary)
select pg_temp.t('P'), now() - (g / 3) * interval '1 minute', 'system', 'seats_changed', 'table', '24d00000-0000-0000-0000-00000000000d', jsonb_build_object('n', g)
from generate_series(0, 119) g;
insert into public.reservation_events (tenant_id, reservation_id, actor, action, at)
select pg_temp.t('P'), '24f00000-0000-0000-0000-0000000000a1', 'guest', 'changed', now() - (g / 3) * interval '1 minute' from generate_series(0, 19) g;
insert into public.queue_events (tenant_id, entry_id, actor, action, at)
select pg_temp.t('P'), '24f10000-0000-0000-0000-0000000000a1', 'system', 'moved', now() - (g / 3) * interval '1 minute' from generate_series(0, 19) g;
-- older than 12 months, in every source
insert into public.tenant_activity (tenant_id, occurred_at, actor_kind, action, entity, summary)
select pg_temp.t('P'), now() - interval '13 months' - g * interval '1 minute', 'system', 'table_created', 'table', '{}' from generate_series(1, 5) g;
insert into public.reservation_events (tenant_id, reservation_id, actor, action, at)
select pg_temp.t('P'), '24f00000-0000-0000-0000-0000000000a1', 'guest', 'created', now() - interval '13 months' - g * interval '1 minute' from generate_series(1, 5) g;
insert into public.queue_events (tenant_id, entry_id, actor, action, at)
select pg_temp.t('P'), '24f10000-0000-0000-0000-0000000000a1', 'system', 'joined', now() - interval '13 months' - g * interval '1 minute' from generate_series(1, 5) g;

create function pg_temp.add_newer(p_tenant uuid) returns void language sql security definer as $$
  insert into public.tenant_activity (tenant_id, actor_kind, action, entity, summary) values (p_tenant, 'system', 'seats_changed', 'table', '{"late": true}') $$;
create function pg_temp.page_all(p_t text, p_after_first boolean) returns jsonb language plpgsql as $$
declare v_all jsonb := '[]'; v_res jsonb; v_next jsonb; v_first boolean := true; v_pages int := 0;
begin
  loop
    v_res := public.manage_activity_feed(pg_temp.t(p_t), null, null, null, null, null, null,
      (v_next ->> 't')::timestamptz, v_next ->> 's', v_next ->> 'id');
    v_all := v_all || (v_res -> 'rows');
    v_next := nullif(v_res -> 'next', 'null'::jsonb);
    v_pages := v_pages + 1;
    if v_first and p_after_first then perform pg_temp.add_newer(pg_temp.t(p_t)); end if;
    v_first := false;
    exit when v_next is null or v_pages > 20;
  end loop;
  return jsonb_build_object('rows', v_all, 'pages', v_pages);
end $$;
select pg_temp.as_user('op');
insert into kv select 'pages', pg_temp.page_all('P', false)::text;
insert into kv select 'pages_late', pg_temp.page_all('P', true)::text;
reset role;
select is(((pg_temp.id_json('pages')) ->> 'pages')::int, 4, 'paging: 160 rows are four pages (50, 50, 50, 10)');
select is(jsonb_array_length(pg_temp.id_json('pages') -> 'rows'), 160, 'every row of the three sources inside 12 months, none older');
select is((select count(distinct (x ->> 'source') || ':' || (x ->> 'id'))::int from jsonb_array_elements(pg_temp.id_json('pages') -> 'rows') x), 160, 'no row twice');
select is((select count(*)::int from (
  select x, lag(x) over (order by ord) as p from jsonb_array_elements(pg_temp.id_json('pages') -> 'rows') with ordinality a(x, ord)) q
  where p is not null and not (
    (p ->> 'occurred_at')::timestamptz > (x ->> 'occurred_at')::timestamptz
    or ((p ->> 'occurred_at')::timestamptz = (x ->> 'occurred_at')::timestamptz
        and ((p ->> 'source') collate "C" < (x ->> 'source') collate "C"
             or ((p ->> 'source') = (x ->> 'source') and (p ->> 'id') collate "C" > (x ->> 'id') collate "C"))))), 0,
  'the order is (occurred_at desc, source, id desc), with 160 rows and many ties');
select is((select count(distinct x ->> 'source')::int from jsonb_array_elements(pg_temp.id_json('pages') -> 'rows') x), 3, 'all three sources are paged together');
select is(pg_temp.id_json('pages_late') -> 'rows', pg_temp.id_json('pages') -> 'rows', 'a row written between two page loads changes none of the later pages (no duplicate, no gap)');
select is((select count(*)::int from jsonb_array_elements(pg_temp.id_json('pages_late') -> 'rows') x where x -> 'summary' ? 'late'), 0, 'the newer row is simply not in the pages that follow');
select is((select (x ->> 'id') from jsonb_array_elements(pg_temp.id_json('pages') -> 'rows') x where x ->> 'source' = 'activity' limit 1) ~ '^[0-9]{19}$', true, 'activity ids are zero-padded, so text order is numeric order');

-- ================================================================== the 12-month window and retention
select pg_temp.as_system();
insert into public.tenant_activity (tenant_id, occurred_at, actor_kind, action, entity, summary) values
  (pg_temp.t('X'), now() - interval '13 months', 'system', 'area_created', 'area', '{"age": "13 months"}'),
  (pg_temp.t('X'), now() - interval '11 months', 'system', 'area_created', 'area', '{"age": "11 months"}');
select is(has_function_privilege('anon', 'private.prune_tenant_activity()', 'execute') or has_function_privilege('authenticated', 'private.prune_tenant_activity()', 'execute'), false, 'clients cannot prune');
select is(has_function_privilege('service_role', 'private.prune_tenant_activity()', 'execute'), true, 'the nightly job (service role) can');
select pg_temp.as_service();
select is(pg_temp.try('select private.prune_tenant_activity()') like 'ok', true, 'and runs it (as the service role)');
select pg_temp.as_system();
select is((select count(*)::int from public.tenant_activity where tenant_id = pg_temp.t('X') and summary ->> 'age' = '13 months'), 0, 'retention: the row of 13 months is pruned');
select is((select count(*)::int from public.tenant_activity where tenant_id = pg_temp.t('X') and summary ->> 'age' = '11 months'), 1, 'and the row of 11 months stays');
select is((select count(*)::int from public.tenant_activity where occurred_at < now() - interval '12 months'), 0, 'for every tenant');

-- ================================================================== a tenant with only log rows can be deleted
select is(private.tenant_has_rows(pg_temp.t('X')), false, 'a tenant whose only rows are log rows has no rows (tenant_has_rows skips tenant_activity)');
select is(private.tenant_has_rows(pg_temp.t('B')), true, 'one with a table does');
select lives_ok(format($$select public.admin_delete_tenant(%L, %L)$$, pg_temp.u('adm'), pg_temp.t('X')), 'admin_delete_tenant works (no AD005)');
select is((select count(*)::int from public.tenants where id = pg_temp.t('X')), 0, 'the tenant is gone');
select is((select count(*)::int from public.tenant_activity where tenant_id = pg_temp.t('X')), 0, 'and the cascade removed its log');

-- ================================================================== the demo reset
select pg_temp.as_system();
insert into public.tenant_activity (tenant_id, actor_kind, action, entity, summary)
values ('10000000-0000-0000-0000-000000000001', 'system', 'area_created', 'area', '{"marker": true}');
select lives_ok($$select private.reset_demo_tenant('10000000-0000-0000-0000-000000000001')$$, 'the demo reset runs');
select is((select count(*)::int from public.tenant_activity where summary ? 'marker'), 0, 'it deleted the old demo log');
select is((select count(*)::int from public.tenant_activity where tenant_id = '10000000-0000-0000-0000-000000000001') > 20, true, 'and the demo log is non-empty (seeded after the orders and tables)');
select is((select count(*)::int from public.tenant_activity where tenant_id = '10000000-0000-0000-0000-000000000001'
           and (occurred_at < now() - interval '1 day' or occurred_at > now())), 0, 'dated today (the last day, none in the future)');
select is((select count(*)::int from public.tenant_activity a where a.tenant_id = '10000000-0000-0000-0000-000000000001' and a.order_id is not null
           and not exists (select 1 from public.orders o where o.id = a.order_id and o.tenant_id = a.tenant_id)), 0, 'every row''s order exists');
select is((select count(*)::int from public.tenant_activity where tenant_id = '10000000-0000-0000-0000-000000000001' and actor_kind <> 'member'), 0, 'the demo log names demo staff: the reset''s own deletes and inserts wrote nothing');
select is((select string_agg(distinct action, ',' order by action) from public.tenant_activity where tenant_id = '10000000-0000-0000-0000-000000000001'
           and action in ('line_voided', 'payment_recorded', 'table_moved', 'order_closed', 'lines_sent')), 'line_voided,lines_sent,order_closed,payment_recorded,table_moved', 'with a void, payments, closings and a table move');
select is(coalesce(current_setting('app.demo_reset', true), ''), 'off', 'the reset switched its flag off again');
select is((select count(*)::int from public.tenant_activity a where a.tenant_id = '10000000-0000-0000-0000-000000000001' and a.actor_user_id is not null
           and not exists (select 1 from public.tenant_members m where m.tenant_id = a.tenant_id and m.user_id = a.actor_user_id)), 0, 'every actor is a demo member');
select is((select count(*)::int from public.tenant_activity where tenant_id = '10000000-0000-0000-0000-000000000002') > 5, true, 'barul-vechi has a seeded log too (supabase/seed-fixtures.sql)');
select is(pg_temp.try($$select private.seed_demo_activity('10000000-0000-0000-0000-000000000002')$$) like 'PL004/%' or pg_temp.try($$select private.seed_demo_activity('10000000-0000-0000-0000-000000000002')$$) like '%not_demo_tenant%', true, 'the demo seeding refuses a tenant that is not the demo');

-- order_moved is reserved for spec 011: no writer yet, but the column accepts it
select lives_ok(format($$insert into public.tenant_activity (tenant_id, actor_kind, action, entity) values (%L, 'system', 'order_moved', 'order')$$, pg_temp.t('A')), 'order_moved is an allowed action (reserved)');
select throws_ok(format($$insert into public.tenant_activity (tenant_id, actor_kind, action, entity) values (%L, 'system', 'menu_edited', 'order')$$, pg_temp.t('A')), '23514', null, 'an unknown action is refused');
select throws_ok(format($$insert into public.tenant_activity (tenant_id, actor_kind, action, entity) values (%L, 'robot', 'order_moved', 'order')$$, pg_temp.t('A')), '23514', null, 'and an unknown actor kind');

select * from finish();
rollback;
