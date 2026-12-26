-- Spec 006 (manage), part 006k, task K1: the `kitchen` role.
--   * the catalog test: every staff function of POS, reservations, the queue and manage is called as a kitchen
--     member with plausible arguments; all of them refuse with 42501 except the four station functions
--   * station functions work for kitchen (and pos_set_line_status only for preparing and ready)
--   * payments and payment_lines are unreadable for kitchen, readable for host, waiter, manager; orders are readable
--   * reservations and queue data are unreadable for kitchen, and so are the :reservations and :queue topics
--   * staff rules: invite, role change (Q-Z), plan fit (kds), the demo seed and reset, the admin counts
--
-- try(sql) runs a statement as the current persona and returns 'ok' or 'SQLSTATE/message/detail'.
begin;
select no_plan();

-- ================================================================== fixtures (as postgres)
-- tenants: a0000000-0000-0000-0018-00000000000N, users: 18110000-0000-0000-0000-0000000000NN
create temp table ids (k text primary key, id uuid not null);
grant select on ids to public;
insert into ids
select k, ('18110000-0000-0000-0000-' || lpad((row_number() over (order by k))::text, 12, '0'))::uuid
from unnest(array['own', 'mgr', 'hst', 'wtr', 'kit', 'kit2', 'ownb', 'kitb', 'ownm', 'mgrm', 'adm', 'tgt', 'wtr2']) as k;
insert into ids values
  ('t_K', 'a0000000-0000-0000-0018-000000000001'),
  ('t_B', 'a0000000-0000-0000-0018-000000000002'),
  ('t_M', 'a0000000-0000-0000-0018-000000000003'),
  ('t_O', 'a0000000-0000-0000-0018-000000000004');
create function pg_temp.u(p_k text) returns uuid language sql stable as $$ select id from ids where k = p_k $$;
create function pg_temp.t(p_k text) returns uuid language sql stable as $$ select id from ids where k = 't_' || p_k $$;

insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at)
select i.id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', i.k || '@kt.local', now()
from ids i where i.k !~ '^t_';
insert into private.platform_admins (user_id) values (pg_temp.u('adm'));

insert into public.tenants (id, slug, name, plan_code, is_demo) values
  (pg_temp.t('K'), 'kt-k', 'Kt K', 'full', false),
  (pg_temp.t('B'), 'kt-b', 'Kt B', 'full', false),
  (pg_temp.t('M'), 'kt-m', 'Kt M', 'menu', false),
  (pg_temp.t('O'), 'kt-o', 'Kt O', 'full', false);
insert into public.tenant_members (tenant_id, user_id, role, display_name, active) values
  (pg_temp.t('K'), pg_temp.u('own'), 'owner', 'Olga Owner', true),
  (pg_temp.t('K'), pg_temp.u('mgr'), 'manager', 'Mara Manager', true),
  (pg_temp.t('K'), pg_temp.u('hst'), 'host', 'Hana Host', true),
  (pg_temp.t('K'), pg_temp.u('wtr'), 'waiter', 'Wanda Waiter', true),
  (pg_temp.t('K'), pg_temp.u('wtr2'), 'waiter', 'Walt Waiter', true),
  (pg_temp.t('K'), pg_temp.u('kit'), 'kitchen', 'Kai Kitchen', true),
  (pg_temp.t('B'), pg_temp.u('ownb'), 'owner', 'Bea Owner', true),
  (pg_temp.t('B'), pg_temp.u('kitb'), 'kitchen', 'Kim Kitchen', true),
  (pg_temp.t('M'), pg_temp.u('ownm'), 'owner', 'Mo Owner', true),
  (pg_temp.t('M'), pg_temp.u('mgrm'), 'manager', 'Mia Manager', true),
  (pg_temp.t('O'), pg_temp.u('tgt'), 'owner', 'Turned Off Owner', false);

-- POS fixtures on K: a table, an open order with one sent kitchen line and one payment (with a payment line);
-- a second order with a sent line for the line-status checks.
insert into public.areas (id, tenant_id, name) values ('18ee0000-0000-0000-0000-000000000001', pg_temp.t('K'), 'Hall');
insert into public.dining_tables (id, tenant_id, area_id, label, seats) values
  ('18dd0000-0000-0000-0000-000000000001', pg_temp.t('K'), '18ee0000-0000-0000-0000-000000000001', 'T1', 4),
  ('18dd0000-0000-0000-0000-000000000002', pg_temp.t('K'), '18ee0000-0000-0000-0000-000000000001', 'T2', 4);
insert into public.menu_categories (id, tenant_id, name, station) values
  ('18cc0000-0000-0000-0000-000000000001', pg_temp.t('K'), 'Mains', 'kitchen');
insert into public.menu_items (id, tenant_id, category_id, name, price_minor, available) values
  ('18aa0000-0000-0000-0000-000000000001', pg_temp.t('K'), '18cc0000-0000-0000-0000-000000000001', 'Schnitzel', 4500, true);
insert into public.orders (id, tenant_id, table_id, guest_count, opened_by) values
  ('18bb0000-0000-0000-0000-000000000001', pg_temp.t('K'), '18dd0000-0000-0000-0000-000000000001', 2, pg_temp.u('wtr')),
  ('18bb0000-0000-0000-0000-000000000002', pg_temp.t('K'), '18dd0000-0000-0000-0000-000000000002', 2, pg_temp.u('wtr'));
insert into public.order_lines (id, tenant_id, order_id, menu_item_id, name, unit_price_minor, currency, station, quantity, status, send_batch, client_key, sent_at) values
  ('18110000-1111-0000-0000-000000000001', pg_temp.t('K'), '18bb0000-0000-0000-0000-000000000001', '18aa0000-0000-0000-0000-000000000001', 'Schnitzel', 4500, 'RON', 'kitchen', 2, 'sent', 1, '18110000-2222-0000-0000-000000000001', now()),
  ('18110000-1111-0000-0000-000000000002', pg_temp.t('K'), '18bb0000-0000-0000-0000-000000000002', '18aa0000-0000-0000-0000-000000000001', 'Schnitzel', 4500, 'RON', 'kitchen', 1, 'sent', 1, '18110000-2222-0000-0000-000000000002', now()),
  ('18110000-1111-0000-0000-000000000003', pg_temp.t('K'), '18bb0000-0000-0000-0000-000000000002', '18aa0000-0000-0000-0000-000000000001', 'Schnitzel', 4500, 'RON', 'kitchen', 1, 'sent', 1, '18110000-2222-0000-0000-000000000003', now());
insert into public.payments (id, tenant_id, order_id, amount_minor, method, client_key, created_by) values
  ('18990000-0000-0000-0000-000000000001', pg_temp.t('K'), '18bb0000-0000-0000-0000-000000000001', 3000, 'cash', '18110000-3333-0000-0000-000000000001', pg_temp.u('wtr'));
insert into public.payment_lines (tenant_id, payment_id, order_line_id, quantity) values
  (pg_temp.t('K'), '18990000-0000-0000-0000-000000000001', '18110000-1111-0000-0000-000000000001', 1);

-- guest data on K: a booking and a queue entry; broadcasts on the three topics
insert into public.reservations (tenant_id, starts_at, ends_at, party, name, phone, notify_channel, status, source, manage_token_hash)
values (pg_temp.t('K'), now() + interval '2 days', now() + interval '2 days 2 hours', 2, 'Guest Name', '+40722000018', 'phone', 'requested', 'staff', extensions.digest('k', 'sha256'));
insert into public.queue_entries (tenant_id, name, party, phone, source, status, position, expires_at)
values (pg_temp.t('K'), 'Queue Guest', 2, '+40722000019', 'door', 'waiting', 1, now() + interval '1 day');
select realtime.send('{}'::jsonb, 'x', 'tenant:' || pg_temp.t('K') || ':orders', true);
select realtime.send('{}'::jsonb, 'x', 'tenant:' || pg_temp.t('K') || ':reservations', true);
select realtime.send('{}'::jsonb, 'x', 'tenant:' || pg_temp.t('K') || ':queue', true);
select realtime.send('{}'::jsonb, 'x', 'tenant:' || pg_temp.t('B') || ':orders', true);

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
create function pg_temp.topic(p_t text, p_topic text) returns void language sql as $$
  select set_config('realtime.topic', 'tenant:' || pg_temp.t(p_t) || ':' || p_topic, true);
$$;
create function pg_temp.msgs() returns int language sql as $$ select count(*)::int from realtime.messages where extension = 'broadcast' $$;
create function pg_temp.mrole(p_t text, p_u text) returns text language sql security definer as
  $$ select role::text from public.tenant_members where tenant_id = pg_temp.t(p_t) and user_id = pg_temp.u(p_u) $$;
create function pg_temp.mid(p_t text, p_u text) returns uuid language sql security definer as
  $$ select id from public.tenant_members where tenant_id = pg_temp.t(p_t) and user_id = pg_temp.u(p_u) $$;

-- The catalog probe. For every function of the catalog (public, executable by authenticated, first argument
-- p_tenant_id uuid, named pos_*, reservation_*, queue_* or manage_*, plus set_menu_item_available) it builds a call
-- with plausible, non-null arguments for tenant K and returns the SQLSTATE the call ends with ('ok' when it works).
create function pg_temp.probe() returns table (fname text, outcome text) language plpgsql as $$
declare r record; args text; i int; typ text; nm text; v text; o text;
begin
  for r in
    select p.oid, p.proname, string_to_array(p.proargtypes::text, ' ')::oid[] as ts, p.proargnames as ns
    from pg_proc p
    where p.pronamespace = 'public'::regnamespace and p.prokind = 'f'
      and has_function_privilege('authenticated', p.oid, 'execute')
      and ((p.proname ~ '^(pos_|reservation_|queue_|manage_|requests_)' and p.proargtypes[0] = 'uuid'::regtype and p.proargnames[1] = 'p_tenant_id')
           or p.proname = 'set_menu_item_available')
    order by p.proname
  loop
    args := '';
    for i in 1 .. coalesce(array_length(r.ts, 1), 0) loop
      typ := r.ts[i]::regtype::text;
      nm := r.ns[i];
      v := case
        when nm = 'p_tenant_id' then quote_literal(pg_temp.t('K')) || '::uuid'
        when nm = 'p_item_id' then quote_literal('18aa0000-0000-0000-0000-000000000001') || '::uuid'
        -- 'preparing' is a station transition: pos_set_line_status then reaches its kitchen-allowed list
        when nm = 'p_status' then quote_literal('preparing')
        when typ = 'uuid' then 'gen_random_uuid()'
        when typ = 'integer' then '1'
        when typ = 'text' then quote_literal('x')
        when typ = 'boolean' then 'true'
        when typ = 'jsonb' then quote_literal('[]') || '::jsonb'
        when typ = 'date' then '(current_date + 1)'
        when typ in ('bigint', 'smallint', 'numeric') then '1'
        when typ = 'text[]' then 'array[''x'']'
        when typ = 'uuid[]' then 'array[gen_random_uuid()]'
        when typ = 'timestamp with time zone' then '(now() + interval ''1 day'')'
        else null end;
      if v is null then raise exception 'probe: no dummy for % (%) of %', nm, typ, r.proname; end if;
      args := args || case when i > 1 then ', ' else '' end || v;
    end loop;
    begin
      execute format('select * from public.%I(%s)', r.proname, args);
      o := 'ok';
    exception when others then
      o := sqlstate;
    end;
    fname := r.proname; outcome := o; return next;
  end loop;
end $$;
create temp table probe_kitchen (fname text, outcome text);
create temp table probe_waiter (fname text, outcome text);
grant all on probe_kitchen, probe_waiter to public;

-- ================================================================== the catalog test
select pg_temp.as_user('kit');
insert into probe_kitchen select * from pg_temp.probe();
reset role;

select cmp_ok((select count(*)::int from probe_kitchen), '>=', 40, 'catalog: the probe found the POS, reservation, queue and manage functions');
select is((select array_agg(fname order by fname) from probe_kitchen where outcome <> '42501'),
  array['manage_close_session', 'manage_leave_session', 'manage_touch_session', 'pos_bump_ticket', 'pos_set_line_status', 'pos_set_ticket_status', 'pos_unbump_ticket'],
  'catalog: kitchen gets 42501 from every function except the four station functions and the three own-session ones (close, leave, touch: no-ops without a manage session of their own)');
select is((select count(*)::int from probe_kitchen where fname in ('pos_open_order', 'pos_add_line', 'pos_record_payment', 'pos_void_line', 'pos_void_payment', 'set_menu_item_available', 'reservation_confirm', 'queue_seat', 'queue_staff_list', 'manage_invite_staff', 'requests_serve_ready', 'requests_take') and outcome = '42501'), 12,
  'catalog: the probe really reaches the named writers (open order, add line, payment, voids, sold-out switch, reservation, queue, manage, guest requests)');
-- the same for every function that names kitchen: its source says so
select is((select array_agg(p.proname::text order by p.proname) from pg_proc p
  where p.pronamespace in ('public'::regnamespace, 'private'::regnamespace) and p.prokind = 'f' and p.prosrc ~ $re$array\[[^]]*'kitchen'[^]]*\]$re$ and p.proname ~ '^(pos_|reservation_|queue_|manage_|requests_|qu_|res_)'),
  array['pos_bump_ticket', 'pos_set_line_status', 'pos_set_ticket_status', 'pos_unbump_ticket'],
  'catalog: of the POS, reservation, queue and manage functions only the four station functions name kitchen in a role list');

-- Discovery is by name (pos_, reservation_, queue_, manage_) and a first parameter p_tenant_id. This guards the rule: no
-- other executable public function may write the POS, reservation or queue tables.
select is((select array_agg(p.proname::text order by p.proname) from pg_proc p
  where p.pronamespace = 'public'::regnamespace and p.prokind = 'f' and has_function_privilege('authenticated', p.oid, 'execute')
    and p.proname !~ '^(pos_|reservation_|queue_|manage_|requests_)' and p.proname <> 'set_menu_item_available'
    and p.prosrc ~* '(insert\s+into|update|delete\s+from)\s+(public\.)?(orders|order_lines|payments|payment_lines|reservations|reservation_events|reservation_settings|queue_entries|queue_events|queue_settings|queue_entry_secrets|notifications)\M'),
  null, 'catalog: no function outside the probed names writes the POS, reservation or queue tables');

-- ================================================================== station functions work for kitchen
select pg_temp.as_user('kit');
select is(pg_temp.try($$select * from public.pos_set_ticket_status(pg_temp.t('K'), '18bb0000-0000-0000-0000-000000000001', 1, 'kitchen', 'preparing')$$), 'ok', 'kitchen: starts a ticket');
select is(pg_temp.try($$select * from public.pos_set_ticket_status(pg_temp.t('K'), '18bb0000-0000-0000-0000-000000000001', 1, 'kitchen', 'ready')$$), 'ok', 'kitchen: marks a ticket ready');
select is(pg_temp.try($$select * from public.pos_bump_ticket(pg_temp.t('K'), '18bb0000-0000-0000-0000-000000000001', 1, 'kitchen')$$), 'ok', 'kitchen: bumps a ticket');
select is(pg_temp.try($$select * from public.pos_unbump_ticket(pg_temp.t('K'), '18bb0000-0000-0000-0000-000000000001', 1, 'kitchen')$$), 'ok', 'kitchen: recalls a ticket');
select is(pg_temp.try($$select * from public.pos_set_line_status(pg_temp.t('K'), '18110000-1111-0000-0000-000000000002', 'preparing')$$), 'ok', 'kitchen: a line to preparing');
select is(pg_temp.try($$select * from public.pos_set_line_status(pg_temp.t('K'), '18110000-1111-0000-0000-000000000002', 'ready')$$), 'ok', 'kitchen: a line to ready');
select ok(pg_temp.try($$select * from public.pos_set_line_status(pg_temp.t('K'), '18110000-1111-0000-0000-000000000003', 'served')$$) like '42501/%', 'kitchen: a line to served is refused (42501): that is the waiter''s');
select ok(pg_temp.try($$select * from public.pos_set_line_status(pg_temp.t('K'), '18110000-1111-0000-0000-000000000003', 'voided')$$) like '42501/%', 'kitchen: a line to voided through the status function is refused');
select ok(pg_temp.try($$select * from public.pos_set_line_status(pg_temp.t('K'), '18110000-1111-0000-0000-000000000003', null)$$) like '42501/%', 'kitchen: a null status is refused');
select is((select status from public.order_lines where id = '18110000-1111-0000-0000-000000000003'), 'sent', 'kitchen: the refused line did not change');
select ok(pg_temp.try($$select * from public.pos_open_order(pg_temp.t('K'), '18dd0000-0000-0000-0000-000000000001', 2)$$) like '42501/%', 'kitchen: cannot open an order');
select ok(pg_temp.try($$select * from public.pos_void_line(pg_temp.t('K'), '18110000-1111-0000-0000-000000000003', 'no')$$) like '42501/%', 'kitchen: cannot void a line');
select ok(pg_temp.try($$select public.set_menu_item_available('18aa0000-0000-0000-0000-000000000001', false)$$) like '42501/%', 'kitchen: cannot switch a dish sold out');
select is((select available from public.menu_items where id = '18aa0000-0000-0000-0000-000000000001'), true, 'kitchen: the dish is still available');
-- another tenant's order: the station function refuses a kitchen member of a different tenant
select ok(pg_temp.try($$select * from public.pos_bump_ticket(pg_temp.t('B'), '18bb0000-0000-0000-0000-000000000001', 1, 'kitchen')$$) like '42501/%', 'kitchen of K cannot bump on tenant B');
reset role;
-- the kitchen member of tenant B cannot touch K either
select pg_temp.as_user('kitb');
select ok(pg_temp.try($$select * from public.pos_bump_ticket(pg_temp.t('K'), '18bb0000-0000-0000-0000-000000000001', 1, 'kitchen')$$) like '42501/%', 'kitchen of B cannot bump on tenant K');
reset role;
-- the waiter still serves
select pg_temp.as_user('wtr');
select is(pg_temp.try($$select * from public.pos_set_line_status(pg_temp.t('K'), '18110000-1111-0000-0000-000000000003', 'served')$$), 'ok', 'waiter: serves a line (unchanged)');
reset role;

-- the sold-out switch: host can (spec 006 Q-X), kitchen cannot
select pg_temp.as_user('hst');
select is(pg_temp.try($$select public.set_menu_item_available('18aa0000-0000-0000-0000-000000000001', false)$$), 'ok', 'host: can switch a dish sold out');
select is((select available from public.menu_items where id = '18aa0000-0000-0000-0000-000000000001'), false, 'host: the dish is sold out');
select is(pg_temp.try($$select public.set_menu_item_available('18aa0000-0000-0000-0000-000000000001', true)$$), 'ok', 'host: and back');
reset role;

-- ================================================================== reads
select pg_temp.as_user('kit');
select is((select count(*)::int from public.orders where tenant_id = pg_temp.t('K')), 2, 'kitchen: reads the tenant''s orders (the KDS needs them)');
select is((select count(*)::int from public.order_lines where tenant_id = pg_temp.t('K')), 3, 'kitchen: reads the order lines');
select is((select count(*)::int from public.orders where tenant_id = pg_temp.t('B')), 0, 'kitchen: reads no order of another tenant');
select is((select count(*)::int from public.payments), 0, 'kitchen: reads 0 payments');
select is((select count(*)::int from public.payment_lines), 0, 'kitchen: reads 0 payment lines');
select is((select count(*)::int from public.reservations), 0, 'kitchen: reads 0 reservations');
select is((select count(*)::int from public.reservation_events), 0, 'kitchen: reads 0 reservation events');
select is((select count(*)::int from public.reservation_settings), 0, 'kitchen: reads no reservation settings');
select is((select count(*)::int from public.queue_entries), 0, 'kitchen: reads 0 queue entries');
select is((select count(*)::int from public.queue_events), 0, 'kitchen: reads 0 queue events');
select is((select count(*)::int from public.queue_settings), 0, 'kitchen: reads no queue settings');
select is((select count(*)::int from public.notifications), 0, 'kitchen: reads 0 notifications');
select pg_temp.topic('K', 'orders');
select cmp_ok(pg_temp.msgs(), '>', 0, 'kitchen: joins the :orders topic');
select pg_temp.topic('K', 'reservations');
select is(pg_temp.msgs(), 0, 'kitchen: cannot join the :reservations topic');
select pg_temp.topic('K', 'queue');
select is(pg_temp.msgs(), 0, 'kitchen: cannot join the :queue topic');
select pg_temp.topic('B', 'orders');
select is(pg_temp.msgs(), 0, 'kitchen: cannot join another tenant''s :orders topic');
reset role;

-- controls: the roles that keep their access
select pg_temp.as_user('hst');
select is((select count(*)::int from public.payments), 1, 'host: still reads the payment of an open order (spec 003)');
select is((select count(*)::int from public.payment_lines), 1, 'host: still reads its payment line');
select is((select count(*)::int from public.reservations), 1, 'host: reads reservations');
select is((select count(*)::int from public.queue_entries), 1, 'host: reads the queue');
select pg_temp.topic('K', 'queue');
select cmp_ok(pg_temp.msgs(), '>', 0, 'host: joins :queue');
reset role;
select pg_temp.as_user('wtr2');
select is((select count(*)::int from public.payments), 1, 'waiter: reads the payment of an open order');
select pg_temp.topic('K', 'reservations');
select cmp_ok(pg_temp.msgs(), '>', 0, 'waiter: joins :reservations');
reset role;
select pg_temp.as_user('mgr');
select is((select count(*)::int from public.payments), 1, 'manager: reads payments');
reset role;
select pg_temp.as_anon();
select ok(pg_temp.try($$select * from public.orders$$) like '42501/%', 'anon: cannot read orders');
select ok(pg_temp.try($$select * from public.pos_bump_ticket(pg_temp.t('K'), '18bb0000-0000-0000-0000-000000000001', 1, 'kitchen')$$) like '42501/%', 'anon: cannot bump');
reset role;
-- direct table writes stay refused for kitchen (no write grants or policies on the POS tables)
select pg_temp.as_user('kit');
select ok(pg_temp.try($$update public.order_lines set status = 'served' where id = '18110000-1111-0000-0000-000000000003'$$) like '42501/%', 'kitchen: no direct update of order lines');
select ok(pg_temp.try($$insert into public.payments (tenant_id, order_id, amount_minor, method, client_key, created_by) values (pg_temp.t('K'), '18bb0000-0000-0000-0000-000000000001', 1, 'cash', gen_random_uuid(), pg_temp.u('kit'))$$) like '42501/%', 'kitchen: no direct payment insert');
reset role;

-- ================================================================== staff rules
-- owner and manager invite kitchen; the plan must offer kds
select pg_temp.as_user('own');
select is(pg_temp.try($$select * from public.manage_invite_staff(pg_temp.t('K'), 'k1@kt.local', 'kitchen')$$), 'ok', 'owner: invites a kitchen member');
select ok((select 'kitchen' = any (invitable_roles) from public.manage_staff_summary(pg_temp.t('K'))), 'owner: kitchen is offered on Full');
reset role;
select pg_temp.as_user('mgr');
select is(pg_temp.try($$select * from public.manage_invite_staff(pg_temp.t('K'), 'k2@kt.local', 'kitchen')$$), 'ok', 'manager: invites a kitchen member (Q-Z)');
select is(pg_temp.try($$select * from public.manage_invite_staff(pg_temp.t('K'), 'k3@kt.local', 'manager')$$), '42501/forbidden/role_rule', 'manager: still cannot invite a manager');
select is(pg_temp.try($$select * from public.manage_set_member_role(pg_temp.t('K'), pg_temp.mid('K', 'wtr'), 'kitchen')$$), 'ok', 'manager: makes a waiter a kitchen member');
select is(pg_temp.mrole('K', 'wtr'), 'kitchen', 'the role is kitchen');
select is(pg_temp.try($$select * from public.manage_set_member_role(pg_temp.t('K'), pg_temp.mid('K', 'wtr'), 'waiter')$$), 'ok', 'manager: changes a kitchen member back to waiter');
select is(pg_temp.try($$select * from public.manage_set_member_role(pg_temp.t('K'), pg_temp.mid('K', 'kit'), 'host')$$), 'ok', 'manager: changes a kitchen member to host');
select is(pg_temp.try($$select * from public.manage_set_member_role(pg_temp.t('K'), pg_temp.mid('K', 'kit'), 'kitchen')$$), 'ok', 'manager: and back to kitchen');
select is(pg_temp.try($$select * from public.manage_set_member_active(pg_temp.t('K'), pg_temp.mid('K', 'kit'), false)$$), 'ok', 'manager: turns a kitchen member off');
select is(pg_temp.try($$select * from public.manage_set_member_active(pg_temp.t('K'), pg_temp.mid('K', 'kit'), true)$$), 'ok', 'manager: and on');
select is((select role::text from public.manage_list_staff(pg_temp.t('K')) where display_name = 'Kai Kitchen'), 'kitchen', 'the staff list shows the kitchen role');
reset role;
-- a kitchen member is not staff-manager material
select pg_temp.as_user('kit');
select ok(pg_temp.try($$select * from public.manage_list_staff(pg_temp.t('K'))$$) like '42501/%', 'kitchen: cannot list staff');
select ok(pg_temp.try($$select * from public.manage_set_member_role(pg_temp.t('K'), pg_temp.mid('K', 'wtr'), 'kitchen')$$) like '42501/%', 'kitchen: cannot change a role');
reset role;
-- Menu plan: kds is not in the plan
select pg_temp.as_user('ownm');
select is(pg_temp.try($$select * from public.manage_invite_staff(pg_temp.t('M'), 'km@kt.local', 'kitchen')$$), 'PL001/feature_not_in_plan/kds', 'Menu: an owner inviting kitchen is PL001 (detail kds)');
select ok((select not ('kitchen' = any (invitable_roles)) from public.manage_staff_summary(pg_temp.t('M'))), 'Menu: kitchen is not offered');
reset role;
select pg_temp.as_user('mgrm');
select ok(pg_temp.try($$select * from public.manage_invite_staff(pg_temp.t('M'), 'km2@kt.local', 'kitchen')$$) like '%feature_not_in_plan/kds', 'Menu: a manager inviting kitchen is refused for the plan');
reset role;
select is(private.is_staff_role('kitchen'), true, 'is_staff_role knows kitchen');
select is(private.is_staff_role('chef'), false, 'is_staff_role refuses an unknown role');
select is(private.role_plan_feature('kitchen'), 'kds', 'kitchen needs the kds feature');
select is(private.staff_can_manage('manager', 'kitchen'), true, 'a manager manages kitchen');
select is(private.staff_can_manage('kitchen', 'kitchen'), false, 'a kitchen member manages nobody');
select is(private.staff_can_manage('owner', 'kitchen'), true, 'an owner manages kitchen');
select lives_ok($$insert into public.tenant_invites (tenant_id, email, role, sent_at, expires_at) values (pg_temp.t('M'), 'chk@kt.local', 'kitchen', now(), now() + interval '1 day')$$, 'tenant_invites accepts the role kitchen (check constraint)');
select throws_ok($$insert into public.tenant_invites (tenant_id, email, role) values (pg_temp.t('M'), 'chk2@kt.local', 'chef')$$, '23514', null, 'tenant_invites still refuses an unknown role');

-- accept_invite gives kitchen
update auth.users set email = 'kit2x@kt.local', encrypted_password = extensions.crypt('Right-pass-1', extensions.gen_salt('bf')) where id = pg_temp.u('kit2');
insert into public.tenant_invites (id, tenant_id, email, role, sent_at, expires_at)
values ('18aa0000-0000-0000-0000-0000000000a1', pg_temp.t('K'), 'kit2x@kt.local', 'kitchen', now(), now() + interval '7 days');
select pg_temp.as_user('kit2');
select is(pg_temp.try($$select * from public.accept_invite('18aa0000-0000-0000-0000-0000000000a1', 'New Cook')$$), 'ok', 'accept_invite: a kitchen invite is accepted');
reset role;
select is(pg_temp.mrole('K', 'kit2'), 'kitchen', 'accept_invite gave the role kitchen');

-- ================================================================== demo seed and reset
select is((select role::text from public.tenant_members where tenant_id = '10000000-0000-0000-0000-000000000001' and user_id = '11111111-0000-0000-0000-000000000006'), 'kitchen', 'seed: kitchen@bistro.demo is a kitchen member');
select is((select role::text from public.tenant_members where tenant_id = '10000000-0000-0000-0000-000000000002' and user_id = '11111111-0000-0000-0000-000000000007'), 'kitchen', 'seed: kitchen@barul-vechi.demo is a kitchen member');
select is((select u.email from auth.users u where u.id = '11111111-0000-0000-0000-000000000006'), 'kitchen@bistro.demo', 'seed: the account is kitchen@bistro.demo');
update public.tenant_members set role = 'waiter' where tenant_id = '10000000-0000-0000-0000-000000000001' and user_id = '11111111-0000-0000-0000-000000000006';
select private.reset_demo_tenant('10000000-0000-0000-0000-000000000001');
select is((select role::text from public.tenant_members where tenant_id = '10000000-0000-0000-0000-000000000001' and user_id = '11111111-0000-0000-0000-000000000006'), 'kitchen', 'reset: the demo kitchen member is restored to kitchen');
select is((select count(*)::int from public.tenant_members where tenant_id = '10000000-0000-0000-0000-000000000001' and role = 'kitchen'), 1, 'reset: exactly one kitchen member in the demo restaurant');
-- the demo kitchen tablet can bump but not read payments
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', '11111111-0000-0000-0000-000000000006', 'role', 'authenticated')::text, true);
select is((select count(*)::int from public.payments), 0, 'demo kitchen: reads 0 payments');
select cmp_ok((select count(*)::int from public.order_lines), '>', 0, 'demo kitchen: reads the demo order lines');
select ok(pg_temp.try($$select * from public.queue_staff_list('10000000-0000-0000-0000-000000000001')$$) like '42501/%', 'demo kitchen: cannot read the queue');
select is((select count(*)::int from public.queue_entries), 0, 'demo kitchen: reads 0 queue entries');
select ok(pg_temp.try($$select public.set_demo_plan('10000000-0000-0000-0000-000000000001', 'menu')$$) like '42501/%', 'demo kitchen: cannot switch the demo plan');
select ok(pg_temp.try($$select public.notify_demo_plan('10000000-0000-0000-0000-000000000001')$$) like '42501/%', 'demo kitchen: cannot notify a demo plan change');
reset role;
select is((select plan_code from public.tenants where id = '10000000-0000-0000-0000-000000000001'), 'full', 'the demo plan is unchanged');
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', '11111111-0000-0000-0000-000000000001', 'role', 'authenticated')::text, true);
select is(pg_temp.try($$select public.set_demo_plan('10000000-0000-0000-0000-000000000001', 'full')$$), 'ok', 'demo manager: can still switch the demo plan');
reset role;

-- ================================================================== admin counts: active owners and members only
select is((select owner_state from public.admin_list_tenants(pg_temp.u('adm'), 'kt-o')), 'no_owner', 'admin: a tenant whose only owner is turned off has no owner');
select is((select owner_state from public.admin_list_tenants(pg_temp.u('adm'), 'kt-k')), 'has_owner', 'admin: an active owner is an owner');
insert into public.tenant_invites (tenant_id, email, role, sent_at, expires_at)
values (pg_temp.t('O'), 'newowner@kt.local', 'owner', now(), now() + interval '7 days');
select is((select owner_state from public.admin_list_tenants(pg_temp.u('adm'), 'kt-o')), 'invite_open', 'admin: with an open owner invite the state is invite_open');
update public.tenant_members set active = true where tenant_id = pg_temp.t('O');
select is((select owner_state from public.admin_list_tenants(pg_temp.u('adm'), 'kt-o')), 'has_owner', 'admin: turned back on, the owner counts');
update public.tenant_members set active = false where tenant_id = pg_temp.t('O');
select is((select staff_count from public.admin_plan_usage(pg_temp.u('adm'), pg_temp.t('O')) where is_current), 0::bigint, 'admin: a turned-off member is not counted in staff_count');
update public.tenant_members set active = true where tenant_id = pg_temp.t('O');
select is((select staff_count from public.admin_plan_usage(pg_temp.u('adm'), pg_temp.t('O')) where is_current), 1::bigint, 'admin: an active member is');
select is((select staff_count from public.admin_plan_usage(pg_temp.u('adm'), pg_temp.t('B')) where is_current), 2::bigint, 'admin: tenant B has an owner and a kitchen member');

-- a waiter passes the role check of every function the kitchen is refused by, except manage and the manager-only ones:
-- proves that the 42501 above is the role and not a bad dummy argument
select pg_temp.as_user('wtr');
insert into probe_waiter select * from pg_temp.probe();
reset role;
select is((select array_agg(fname order by fname) from probe_waiter where outcome = '42501'),
  (select array_agg(fname order by fname) from probe_waiter where (fname ~ '^manage_' and fname not in ('manage_close_session', 'manage_leave_session', 'manage_touch_session')) or fname in ('pos_void_line', 'pos_void_payment', 'queue_update_settings', 'reservation_erase_guest', 'reservation_update_settings')),
  'catalog: a waiter is refused only by the manage functions and the owner/manager-only writers, so the dummies are valid');

select * from finish();
rollback;
