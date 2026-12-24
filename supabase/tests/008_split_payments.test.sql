begin;
select plan(225);

-- ================================================================== fixtures
-- Runs as postgres. Tenant A (Full): owner, manager, waiter, host. Tenant B (Full): manager.
-- Tenant M (Menu plan): owner. Tenant D (demo, Full) is used for the reset.
insert into auth.users (id, instance_id, aud, role, email) values
  ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'owner-a@test.local'),
  ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'mgr-a@test.local'),
  ('00000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'waiter-a@test.local'),
  ('00000000-0000-0000-0000-0000000000a3', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'host-a@test.local'),
  ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'mgr-b@test.local'),
  ('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'owner-m@test.local');
insert into public.tenants (id, slug, name, plan_code, is_demo) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'tenant-a', 'Tenant A', 'full', false),
  ('bbbbbbbb-0000-0000-0000-000000000001', 'tenant-b', 'Tenant B', 'full', false),
  ('cccccccc-0000-0000-0000-000000000001', 'tenant-m', 'Tenant M', 'menu', false),
  ('dddddddd-0000-0000-0000-000000000001', 'tenant-d', 'Tenant D', 'full', true);
insert into public.tenant_members (tenant_id, user_id, role) values
  ('aaaaaaaa-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000c1', 'owner'),
  ('aaaaaaaa-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1', 'manager'),
  ('aaaaaaaa-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a2', 'waiter'),
  ('aaaaaaaa-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a3', 'host'),
  ('bbbbbbbb-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000b1', 'manager'),
  ('cccccccc-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000d1', 'owner');
insert into public.areas (id, tenant_id, name) values
  ('aaaaaaaa-0000-0000-0000-0000000000a1', 'aaaaaaaa-0000-0000-0000-000000000001', 'Hall A'),
  ('bbbbbbbb-0000-0000-0000-0000000000a1', 'bbbbbbbb-0000-0000-0000-000000000001', 'Hall B'),
  ('cccccccc-0000-0000-0000-0000000000a1', 'cccccccc-0000-0000-0000-000000000001', 'Hall M'),
  ('dddddddd-0000-0000-0000-0000000000a1', 'dddddddd-0000-0000-0000-000000000001', 'Hall D');
insert into public.dining_tables (id, tenant_id, area_id, label, seats) values
  ('aaaaaaaa-0000-0000-0000-0000000000d1', 'aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000a1', 'T1', 4),
  ('aaaaaaaa-0000-0000-0000-0000000000d2', 'aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000a1', 'T2', 4),
  ('aaaaaaaa-0000-0000-0000-0000000000d3', 'aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000a1', 'T3', 4),
  ('aaaaaaaa-0000-0000-0000-0000000000d4', 'aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000a1', 'T4', 4),
  ('aaaaaaaa-0000-0000-0000-0000000000d5', 'aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000a1', 'T5', 4),
  ('aaaaaaaa-0000-0000-0000-0000000000d6', 'aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000a1', 'T6', 4),
  ('aaaaaaaa-0000-0000-0000-0000000000d7', 'aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000a1', 'T7', 4),
  ('bbbbbbbb-0000-0000-0000-0000000000d1', 'bbbbbbbb-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-0000000000a1', 'T1', 4),
  ('cccccccc-0000-0000-0000-0000000000d1', 'cccccccc-0000-0000-0000-000000000001', 'cccccccc-0000-0000-0000-0000000000a1', 'T1', 4),
  ('dddddddd-0000-0000-0000-0000000000d1', 'dddddddd-0000-0000-0000-000000000001', 'dddddddd-0000-0000-0000-0000000000a1', 'T1', 4);
insert into public.menu_categories (id, tenant_id, name, station) values
  ('aaaaaaaa-0000-0000-0000-0000000000c1', 'aaaaaaaa-0000-0000-0000-000000000001', 'Mains A', 'kitchen'),
  ('aaaaaaaa-0000-0000-0000-0000000000c2', 'aaaaaaaa-0000-0000-0000-000000000001', 'Drinks A', 'bar'),
  ('bbbbbbbb-0000-0000-0000-0000000000c1', 'bbbbbbbb-0000-0000-0000-000000000001', 'Mains B', 'kitchen'),
  ('dddddddd-0000-0000-0000-0000000000c1', 'dddddddd-0000-0000-0000-000000000001', 'Mains D', 'kitchen');
insert into public.menu_items (id, tenant_id, category_id, name, price_minor) values
  ('aaaaaaaa-0000-0000-0000-0000000000e1', 'aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000c2', 'Beer', 1000),
  ('aaaaaaaa-0000-0000-0000-0000000000e2', 'aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000c1', 'Schnitzel', 4500),
  ('aaaaaaaa-0000-0000-0000-0000000000e3', 'aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000c1', 'Mint', 2),
  ('aaaaaaaa-0000-0000-0000-0000000000e4', 'aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000c1', 'Freebie', 0),
  ('bbbbbbbb-0000-0000-0000-0000000000e1', 'bbbbbbbb-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-0000000000c1', 'Goulash', 3900),
  ('dddddddd-0000-0000-0000-0000000000e1', 'dddddddd-0000-0000-0000-000000000001', 'dddddddd-0000-0000-0000-0000000000c1', 'Demo dish', 2000);

-- Direct fixtures (bypassing the functions): in B, M and D an order with a sent line and an items payment.
insert into public.orders (id, tenant_id, table_id, guest_count, opened_by) values
  ('bbbbbbbb-0000-0000-0000-0000000000f1', 'bbbbbbbb-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-0000000000d1', 2, '00000000-0000-0000-0000-0000000000b1'),
  ('cccccccc-0000-0000-0000-0000000000f1', 'cccccccc-0000-0000-0000-000000000001', 'cccccccc-0000-0000-0000-0000000000d1', 2, '00000000-0000-0000-0000-0000000000d1'),
  ('dddddddd-0000-0000-0000-0000000000f1', 'dddddddd-0000-0000-0000-000000000001', 'dddddddd-0000-0000-0000-0000000000d1', 2, '00000000-0000-0000-0000-0000000000a2');
insert into public.order_lines (id, tenant_id, order_id, name, unit_price_minor, currency, station, quantity, status, send_batch, client_key, sent_at) values
  ('bbbbbbbb-0000-0000-0000-0000000000f2', 'bbbbbbbb-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-0000000000f1', 'Goulash', 3900, 'RON', 'kitchen', 2, 'sent', 1, gen_random_uuid(), now()),
  ('cccccccc-0000-0000-0000-0000000000f2', 'cccccccc-0000-0000-0000-000000000001', 'cccccccc-0000-0000-0000-0000000000f1', 'Dish', 1000, 'RON', 'kitchen', 2, 'sent', 1, gen_random_uuid(), now()),
  ('dddddddd-0000-0000-0000-0000000000f2', 'dddddddd-0000-0000-0000-000000000001', 'dddddddd-0000-0000-0000-0000000000f1', 'Demo dish', 2000, 'RON', 'kitchen', 2, 'sent', 1, gen_random_uuid(), now());
insert into public.payments (id, tenant_id, order_id, amount_minor, tip_minor, kind, method, client_key, created_by) values
  ('bbbbbbbb-0000-0000-0000-0000000000f3', 'bbbbbbbb-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-0000000000f1', 3900, 100, 'items', 'cash', gen_random_uuid(), '00000000-0000-0000-0000-0000000000b1'),
  ('cccccccc-0000-0000-0000-0000000000f3', 'cccccccc-0000-0000-0000-000000000001', 'cccccccc-0000-0000-0000-0000000000f1', 1000, 0, 'items', 'cash', gen_random_uuid(), '00000000-0000-0000-0000-0000000000d1'),
  ('dddddddd-0000-0000-0000-0000000000f3', 'dddddddd-0000-0000-0000-000000000001', 'dddddddd-0000-0000-0000-0000000000f1', 2000, 0, 'items', 'cash', gen_random_uuid(), '00000000-0000-0000-0000-0000000000a2');
insert into public.payment_lines (id, tenant_id, payment_id, order_line_id, quantity) values
  ('bbbbbbbb-0000-0000-0000-0000000000f4', 'bbbbbbbb-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-0000000000f3', 'bbbbbbbb-0000-0000-0000-0000000000f2', 1),
  ('cccccccc-0000-0000-0000-0000000000f4', 'cccccccc-0000-0000-0000-000000000001', 'cccccccc-0000-0000-0000-0000000000f3', 'cccccccc-0000-0000-0000-0000000000f2', 1),
  ('dddddddd-0000-0000-0000-0000000000f4', 'dddddddd-0000-0000-0000-000000000001', 'dddddddd-0000-0000-0000-0000000000f3', 'dddddddd-0000-0000-0000-0000000000f2', 1);

-- Act as a signed-in user (call after `reset role`).
create function pg_temp.act(p_uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true),
         set_config('role', 'authenticated', true);
$$;
-- record a payment on tenant A's order (everything else forwarded as is)
create function pg_temp.rp(p_order text, p_kind text, p_method text, p_tip int, p_key uuid,
  p_lines jsonb default null, p_seq int default null, p_part int default null, p_amount int default null)
returns public.payments language sql as $$
  select public.pos_record_payment('aaaaaaaa-0000-0000-0000-000000000001', p_order::uuid, p_kind, p_method, p_tip, p_key, p_lines, p_seq, p_part, p_amount);
$$;
create function pg_temp.ln(p_line text, p_qty int) returns jsonb language sql as $$
  select jsonb_build_object('order_line_id', p_line, 'quantity', p_qty);
$$;
create function pg_temp.ver(p_order text) returns int language sql as $$
  select version from public.orders where id = p_order::uuid;
$$;
-- total - paid, as the caller sees it (tips are not part of it)
create function pg_temp.balance(p_order text) returns bigint language sql as $$
  select (select coalesce(sum(quantity::bigint * unit_price_minor), 0) from public.order_lines where order_id = p_order::uuid and status in ('sent', 'preparing', 'ready', 'served'))
       - (select coalesce(sum(amount_minor), 0) from public.payments where order_id = p_order::uuid and voided_at is null);
$$;
create function pg_temp.add(p_order text, p_item text, p_qty int) returns text language sql as $$
  select (public.pos_add_line('aaaaaaaa-0000-0000-0000-000000000001', p_order::uuid, p_item::uuid, p_qty, null, gen_random_uuid())).id::text;
$$;
-- the detail of the error an expression raises
create function pg_temp.detail_of(p_sql text) returns text language plpgsql as $$
declare d text;
begin
  execute p_sql;
  return 'no error';
exception when others then
  get stacked diagnostics d = pg_exception_detail;
  return d;
end $$;

-- ============================================================ structure
select is((select count(*)::int from pg_class where oid = 'public.payment_lines'::regclass and relrowsecurity), 1, 'RLS is enabled on payment_lines');
select is((select count(*)::int from pg_indexes where tablename = 'payment_lines' and indexdef ilike '%(tenant_id, payment_id)%'), 1, 'payment_lines has an index starting with tenant_id (payment)');
select is((select count(*)::int from pg_indexes where tablename = 'payment_lines' and indexdef ilike '%(tenant_id, order_line_id)%'), 1, 'payment_lines has an index starting with tenant_id (line)');
select is((select split_seq from public.orders where id = 'bbbbbbbb-0000-0000-0000-0000000000f1'), 0, 'orders.split_seq defaults to 0');
select is((select count(*)::int from public.orders where split_parts is not null and tenant_id in ('aaaaaaaa-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-000000000001', 'cccccccc-0000-0000-0000-000000000001', 'dddddddd-0000-0000-0000-000000000001')), 0, 'no order has a split by default');
select is((select kind from public.payments where id = 'bbbbbbbb-0000-0000-0000-0000000000f3'), 'items', 'a payment stores its kind');
select is((select count(*)::int from information_schema.columns where table_name = 'payments' and column_name = 'tip_minor' and column_default = '0'), 1, 'tip_minor defaults to 0');
select throws_ok($$insert into public.payments (tenant_id, order_id, amount_minor, tip_minor, method, client_key, created_by) values ('bbbbbbbb-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-0000000000f1', 1, 1000001, 'cash', gen_random_uuid(), '00000000-0000-0000-0000-0000000000b1')$$, '23514', null, 'a tip above 1 000 000 is rejected');
select throws_ok($$insert into public.payments (tenant_id, order_id, amount_minor, tip_minor, method, client_key, created_by) values ('bbbbbbbb-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-0000000000f1', 1, -1, 'cash', gen_random_uuid(), '00000000-0000-0000-0000-0000000000b1')$$, '23514', null, 'a negative tip is rejected');
select lives_ok($$insert into public.payments (tenant_id, order_id, amount_minor, tip_minor, method, client_key, created_by, voided_at, voided_by, void_reason) values ('bbbbbbbb-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-0000000000f1', 1, 1000000, 'cash', gen_random_uuid(), '00000000-0000-0000-0000-0000000000b1', now(), '00000000-0000-0000-0000-0000000000b1', 'x')$$, 'a tip of exactly 1 000 000 is accepted');
select throws_ok($$insert into public.payments (tenant_id, order_id, amount_minor, kind, method, client_key, created_by) values ('bbbbbbbb-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-0000000000f1', 1, 'tip', 'cash', gen_random_uuid(), '00000000-0000-0000-0000-0000000000b1')$$, '23514', null, 'an unknown kind is rejected');
select throws_ok($$insert into public.payments (tenant_id, order_id, amount_minor, kind, method, client_key, created_by) values ('bbbbbbbb-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-0000000000f1', 1, 'equal_part', 'cash', gen_random_uuid(), '00000000-0000-0000-0000-0000000000b1')$$, '23514', null, 'an equal part needs split_seq and split_part');
select throws_ok($$insert into public.payments (tenant_id, order_id, amount_minor, kind, split_seq, split_part, method, client_key, created_by) values ('bbbbbbbb-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-0000000000f1', 1, 'amount', 1, 1, 'cash', gen_random_uuid(), '00000000-0000-0000-0000-0000000000b1')$$, '23514', null, 'split_seq and split_part are only for equal parts');
select throws_ok($$insert into public.payments (tenant_id, order_id, amount_minor, kind, split_seq, split_part, method, client_key, created_by) values ('bbbbbbbb-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-0000000000f1', 1, 'equal_part', 1, 21, 'cash', gen_random_uuid(), '00000000-0000-0000-0000-0000000000b1')$$, '23514', null, 'split_part above 20 is rejected');
insert into public.payments (id, tenant_id, order_id, amount_minor, kind, split_seq, split_part, method, client_key, created_by) values
  ('bbbbbbbb-0000-0000-0000-0000000000f5', 'bbbbbbbb-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-0000000000f1', 1, 'equal_part', 7, 1, 'cash', gen_random_uuid(), '00000000-0000-0000-0000-0000000000b1');
select throws_ok($$insert into public.payments (tenant_id, order_id, amount_minor, kind, split_seq, split_part, method, client_key, created_by) values ('bbbbbbbb-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-0000000000f1', 1, 'equal_part', 7, 1, 'cash', gen_random_uuid(), '00000000-0000-0000-0000-0000000000b1')$$, '23505', null, 'a part is paid once (partial unique index)');
update public.payments set voided_at = now(), voided_by = '00000000-0000-0000-0000-0000000000b1', void_reason = 'x' where id = 'bbbbbbbb-0000-0000-0000-0000000000f5';
select lives_ok($$insert into public.payments (tenant_id, order_id, amount_minor, kind, split_seq, split_part, method, client_key, created_by) values ('bbbbbbbb-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-0000000000f1', 1, 'equal_part', 7, 1, 'cash', gen_random_uuid(), '00000000-0000-0000-0000-0000000000b1')$$, 'a voided part payment frees the part');
select throws_ok($$insert into public.payment_lines (tenant_id, payment_id, order_line_id, quantity) values ('bbbbbbbb-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-0000000000f3', 'bbbbbbbb-0000-0000-0000-0000000000f2', 1)$$, '23505', null, 'a payment covers a line once (unique payment_id, order_line_id)');
select throws_ok($$insert into public.payment_lines (tenant_id, payment_id, order_line_id, quantity) values ('aaaaaaaa-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-0000000000f3', 'cccccccc-0000-0000-0000-0000000000f2', 1)$$, '23503', null, 'payment_lines cannot point at another tenant''s payment and line');
select throws_ok($$insert into public.payment_lines (tenant_id, payment_id, order_line_id, quantity) values ('bbbbbbbb-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-0000000000f5', 'cccccccc-0000-0000-0000-0000000000f2', 1)$$, '23503', null, 'payment_lines cannot point at another tenant''s line');
select throws_ok($$insert into public.payment_lines (tenant_id, payment_id, order_line_id, quantity) values ('bbbbbbbb-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-0000000000f5', 'bbbbbbbb-0000-0000-0000-0000000000f2', 0)$$, '23514', null, 'a payment line quantity must be above 0');
select throws_ok($$delete from public.payments where id = 'bbbbbbbb-0000-0000-0000-0000000000f3'$$, '23503', null, 'a payment with lines cannot be deleted (restrict)');
select throws_ok($$delete from public.order_lines where id = 'bbbbbbbb-0000-0000-0000-0000000000f2'$$, '23503', null, 'a paid line cannot be deleted (restrict)');
select throws_ok($$update public.orders set split_parts = 1, split_base_minor = 1, split_seq = 1 where id = 'bbbbbbbb-0000-0000-0000-0000000000f1'$$, '23514', null, 'a split of 1 part is rejected');
select throws_ok($$update public.orders set split_parts = 21, split_base_minor = 1, split_seq = 1 where id = 'bbbbbbbb-0000-0000-0000-0000000000f1'$$, '23514', null, 'a split of 21 parts is rejected');
select throws_ok($$update public.orders set split_parts = 3 where id = 'bbbbbbbb-0000-0000-0000-0000000000f1'$$, '23514', null, 'a split needs its base amount and a sequence number');
select lives_ok($$update public.orders set split_parts = 3, split_base_minor = 100, split_seq = 1 where id = 'bbbbbbbb-0000-0000-0000-0000000000f1'$$, 'a complete split is accepted');
update public.orders set split_parts = null, split_base_minor = null where id = 'bbbbbbbb-0000-0000-0000-0000000000f1';
select is((select count(*)::int from pg_proc where pronamespace = 'public'::regnamespace and proname = 'pos_record_payment'), 1, 'only one pos_record_payment exists (the old signature is gone)');
select is((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('pos_record_payment', 'pos_set_split', 'pos_clear_split') and has_function_privilege('anon', p.oid, 'execute')), 0, 'anon can execute none of the payment functions');
select is((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('pos_record_payment', 'pos_set_split', 'pos_clear_split') and has_function_privilege('authenticated', p.oid, 'execute') and p.prosecdef and p.proconfig @> array['search_path=""']), 3, 'authenticated executes the three functions, all security definer with an empty search_path');

-- ============================================================ order 1: pay by item (waiter)
reset role; select pg_temp.act('00000000-0000-0000-0000-0000000000a2');
select set_config('t.o1', (public.pos_open_order('aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000d1')).id::text, false);
select set_config('t.l1b', pg_temp.add(current_setting('t.o1'), 'aaaaaaaa-0000-0000-0000-0000000000e1', 3), false);
select set_config('t.l1s', pg_temp.add(current_setting('t.o1'), 'aaaaaaaa-0000-0000-0000-0000000000e2', 2), false);
select set_config('t.l1x', pg_temp.add(current_setting('t.o1'), 'aaaaaaaa-0000-0000-0000-0000000000e2', 1), false);
select lives_ok($$select public.pos_send_order('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.o1')::uuid, pg_temp.ver(current_setting('t.o1')))$$, 'order 1 is sent: 3 beers, 2 schnitzels, 1 schnitzel to be voided');
select set_config('t.l1d', pg_temp.add(current_setting('t.o1'), 'aaaaaaaa-0000-0000-0000-0000000000e1', 1), false);
reset role; select pg_temp.act('00000000-0000-0000-0000-0000000000a1');
select lives_ok($$select public.pos_void_line('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.l1x')::uuid, 'wrong dish')$$, 'the manager voids the extra schnitzel (no payment yet)');
reset role; select pg_temp.act('00000000-0000-0000-0000-0000000000a2');
select is(pg_temp.balance(current_setting('t.o1')), 12000::bigint, 'the total of order 1 is 12000');

-- shape of an item payment
select throws_ok($$select pg_temp.rp(current_setting('t.o1'), 'items', 'cash', 0, gen_random_uuid(), jsonb_build_array(pg_temp.ln(current_setting('t.l1d'), 1)))$$, 'POS02', 'invalid_transition', 'a draft line cannot be paid');
select throws_ok($$select pg_temp.rp(current_setting('t.o1'), 'items', 'cash', 0, gen_random_uuid(), jsonb_build_array(pg_temp.ln(current_setting('t.l1x'), 1)))$$, 'POS02', 'invalid_transition', 'a voided line cannot be paid');
select throws_ok($$select pg_temp.rp(current_setting('t.o1'), 'items', 'cash', 0, gen_random_uuid(), jsonb_build_array(pg_temp.ln(current_setting('t.l1b'), 1)), null, null, 1000)$$, '22023', 'invalid_input', 'the client never sends an amount for an item payment');
select throws_ok($$select pg_temp.rp(current_setting('t.o1'), 'items', 'cash', 0, gen_random_uuid())$$, '22023', 'invalid_input', 'an item payment needs lines');
select throws_ok($$select pg_temp.rp(current_setting('t.o1'), 'items', 'cash', 0, gen_random_uuid(), '[]')$$, '22023', 'invalid_input', 'an empty line list is rejected');
select throws_ok($$select pg_temp.rp(current_setting('t.o1'), 'items', 'cash', 0, gen_random_uuid(), '{}')$$, '22023', 'invalid_input', 'lines must be an array');
select throws_ok($$select pg_temp.rp(current_setting('t.o1'), 'items', 'cash', 0, gen_random_uuid(), jsonb_build_array(pg_temp.ln(current_setting('t.l1b'), 1), pg_temp.ln(current_setting('t.l1b'), 1)))$$, '22023', 'invalid_input', 'the same line twice is rejected');
select throws_ok($$select pg_temp.rp(current_setting('t.o1'), 'items', 'cash', 0, gen_random_uuid(), jsonb_build_array(pg_temp.ln(current_setting('t.l1b'), 0)))$$, '22023', 'invalid_input', 'quantity 0 is rejected');
select throws_ok($$select pg_temp.rp(current_setting('t.o1'), 'items', 'cash', 0, gen_random_uuid(), jsonb_build_array(pg_temp.ln(current_setting('t.l1b'), 100)))$$, '22023', 'invalid_input', 'quantity 100 is rejected');
select throws_ok($$select pg_temp.rp(current_setting('t.o1'), 'items', 'cash', 0, gen_random_uuid(), jsonb_build_array(pg_temp.ln('not-a-uuid', 1)))$$, '22023', 'invalid_input', 'a line id that is not a uuid is rejected');
select throws_ok($$select pg_temp.rp(current_setting('t.o1'), 'items', 'cash', 0, gen_random_uuid(), jsonb_build_array(jsonb_build_object('order_line_id', current_setting('t.l1b'), 'quantity', '2')))$$, '22023', 'invalid_input', 'a quantity that is not a number is rejected');
select throws_ok($$select pg_temp.rp(current_setting('t.o1'), 'items', 'cash', -1, gen_random_uuid(), jsonb_build_array(pg_temp.ln(current_setting('t.l1b'), 1)))$$, '22023', 'invalid_input', 'a negative tip is rejected');
select throws_ok($$select pg_temp.rp(current_setting('t.o1'), 'items', 'cash', 1000001, gen_random_uuid(), jsonb_build_array(pg_temp.ln(current_setting('t.l1b'), 1)))$$, '22023', 'invalid_input', 'a tip above 1 000 000 is rejected');
select throws_ok($$select pg_temp.rp(current_setting('t.o1'), 'tip', 'cash', 0, gen_random_uuid())$$, '22023', 'invalid_input', 'an unknown kind is rejected');
select throws_ok($$select pg_temp.rp(current_setting('t.o1'), null, 'cash', 0, gen_random_uuid())$$, '22023', 'invalid_input', 'a null kind is rejected');
select throws_ok($$select pg_temp.rp(current_setting('t.o1'), 'items', 'cheque', 0, gen_random_uuid(), jsonb_build_array(pg_temp.ln(current_setting('t.l1b'), 1)))$$, '22023', 'invalid_input', 'an unknown method is rejected');
select throws_ok($$select pg_temp.rp(current_setting('t.o1'), 'amount', 'cash', 0, gen_random_uuid(), jsonb_build_array(pg_temp.ln(current_setting('t.l1b'), 1)), null, null, 100)$$, '22023', 'invalid_input', 'an amount payment takes no lines');
select throws_ok($$select pg_temp.rp(current_setting('t.o1'), 'amount', 'cash', 0, gen_random_uuid(), null, 1, null, 100)$$, '22023', 'invalid_input', 'an amount payment takes no split_seq');
select throws_ok($$select pg_temp.rp(current_setting('t.o1'), 'equal_part', 'cash', 0, gen_random_uuid(), jsonb_build_array(pg_temp.ln(current_setting('t.l1b'), 1)), 1, 1, 100)$$, '22023', 'invalid_input', 'an equal part takes no lines');
select throws_ok($$select pg_temp.rp(current_setting('t.o1'), 'equal_part', 'cash', 0, gen_random_uuid(), null, null, null, 100)$$, '22023', 'invalid_input', 'an equal part needs split_seq and split_part');
select throws_ok($$select pg_temp.rp(current_setting('t.o1'), 'equal_part', 'cash', 0, gen_random_uuid(), null, 1, 1)$$, '22023', 'invalid_input', 'an equal part needs the displayed amount');

-- a line of another order, and of another tenant
reset role; select pg_temp.act('00000000-0000-0000-0000-0000000000a2');
select set_config('t.o2', (public.pos_open_order('aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000d2')).id::text, false);
select set_config('t.l2b', pg_temp.add(current_setting('t.o2'), 'aaaaaaaa-0000-0000-0000-0000000000e1', 1), false);
select set_config('t.l2f', pg_temp.add(current_setting('t.o2'), 'aaaaaaaa-0000-0000-0000-0000000000e4', 1), false);
select lives_ok($$select public.pos_send_order('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.o2')::uuid, pg_temp.ver(current_setting('t.o2')))$$, 'order 2 is sent');
select throws_ok($$select pg_temp.rp(current_setting('t.o1'), 'items', 'cash', 0, gen_random_uuid(), jsonb_build_array(pg_temp.ln(current_setting('t.l2b'), 1)))$$, 'POS10', 'not_found', 'a line of another order is rejected');
select throws_ok($$select pg_temp.rp(current_setting('t.o1'), 'items', 'cash', 0, gen_random_uuid(), jsonb_build_array(pg_temp.ln(current_setting('t.l1b'), 1), pg_temp.ln(current_setting('t.l2b'), 1)))$$, 'POS10', 'not_found', 'one foreign line rejects the whole payment');
select throws_ok($$select pg_temp.rp(current_setting('t.o1'), 'items', 'cash', 0, gen_random_uuid(), jsonb_build_array(pg_temp.ln('bbbbbbbb-0000-0000-0000-0000000000f2', 1)))$$, 'POS10', 'not_found', 'a line of another tenant is rejected');
select is((select count(*)::int from public.payments where order_id = current_setting('t.o1')::uuid), 0, 'the rejected payments recorded nothing');
select throws_ok($$select pg_temp.rp(current_setting('t.o2'), 'items', 'cash', 0, gen_random_uuid(), jsonb_build_array(pg_temp.ln(current_setting('t.l2f'), 1)))$$, 'POS15', 'invalid_amount', 'an item payment of 0 is rejected');

-- two beers, with a tip: the server computes the amount
select set_config('t.pk1', gen_random_uuid()::text, false);
select set_config('t.p1', (pg_temp.rp(current_setting('t.o1'), 'items', 'cash', 300, current_setting('t.pk1')::uuid, jsonb_build_array(pg_temp.ln(current_setting('t.l1b'), 2)))).id::text, false);
select results_eq($$select amount_minor, tip_minor, kind, split_seq, split_part from public.payments where id = current_setting('t.p1')::uuid$$, $$values (2000, 300, 'items', null::int, null::int)$$, 'the server computed 2 x 1000 and stored the tip and the kind');
select results_eq($$select order_line_id, quantity from public.payment_lines where payment_id = current_setting('t.p1')::uuid$$, $$select current_setting('t.l1b')::uuid, 2$$, 'one payment_lines row per line: the line and the units');
select is(pg_temp.balance(current_setting('t.o1')), 10000::bigint, 'the balance is the total minus the amounts: the tip is not in it');
select throws_ok($$select pg_temp.rp(current_setting('t.o1'), 'items', 'cash', 0, gen_random_uuid(), jsonb_build_array(pg_temp.ln(current_setting('t.l1b'), 2)))$$, 'POS11', 'already_paid', 'selecting more than the unpaid units fails (2 asked, 1 left)');
select set_config('t.p2', (pg_temp.rp(current_setting('t.o1'), 'items', 'card', 1000000, gen_random_uuid(), jsonb_build_array(pg_temp.ln(current_setting('t.l1b'), 1)))).id::text, false);
select is(pg_temp.balance(current_setting('t.o1')), 9000::bigint, 'a tip of 1 000 000 does not change the balance either');
select throws_ok($$select pg_temp.rp(current_setting('t.o1'), 'items', 'cash', 0, gen_random_uuid(), jsonb_build_array(pg_temp.ln(current_setting('t.l1b'), 1)))$$, 'POS11', 'already_paid', 'paid units cannot be selected again (all 3 beers are paid)');
select throws_ok($$select pg_temp.rp(current_setting('t.o1'), 'amount', 'cash', 0, gen_random_uuid(), null, null, null, 4000)$$, 'POS15', 'invalid_amount', 'a partial amount payment is rejected');
select is(pg_temp.detail_of($$select pg_temp.rp(current_setting('t.o1'), 'amount', 'cash', 0, gen_random_uuid(), null, null, null, 4000)$$), 'remaining_minor=9000', 'invalid_amount reports the remaining balance');
select throws_ok($$select pg_temp.rp(current_setting('t.o1'), 'amount', 'cash', 0, gen_random_uuid(), null, null, null, 9001)$$, 'POS04', 'overpayment', 'more than the remaining balance is an overpayment');
select throws_ok($$select pg_temp.rp(current_setting('t.o1'), 'equal_part', 'cash', 0, gen_random_uuid(), null, 1, 1, 100)$$, 'POS14', 'invalid_split', 'an equal part with no split is rejected');
reset role;

-- the manager: paid units block a void; voiding a payment frees its items
reset role; select pg_temp.act('00000000-0000-0000-0000-0000000000a1');
select throws_ok($$select public.pos_void_line('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.l1b')::uuid, 'oops')$$, 'POS03', 'void_payment_first', 'voiding a line whose units are paid is rejected');
select is((select status from public.order_lines where id = current_setting('t.l1b')::uuid), 'sent', 'and the line is untouched');
select lives_ok($$select public.pos_void_payment('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.p1')::uuid, 'wrong guest')$$, 'the manager voids the first beer payment');
reset role; select pg_temp.act('00000000-0000-0000-0000-0000000000a2');
select is(pg_temp.balance(current_setting('t.o1')), 11000::bigint, 'the balance rises by the voided amount (not by its tip)');
select set_config('t.p1b', (pg_temp.rp(current_setting('t.o1'), 'items', 'cash', 0, gen_random_uuid(), jsonb_build_array(pg_temp.ln(current_setting('t.l1b'), 2)))).id::text, false);
select is((select amount_minor from public.payments where id = current_setting('t.p1b')::uuid), 2000, 'the freed beers can be paid again');
select throws_ok($$select pg_temp.rp(current_setting('t.o1'), 'items', 'cash', 0, gen_random_uuid(), jsonb_build_array(pg_temp.ln(current_setting('t.l1s'), 3)))$$, 'POS11', 'already_paid', '3 of 2 schnitzels is rejected');
select set_config('t.p3', (pg_temp.rp(current_setting('t.o1'), 'items', 'other', 500, gen_random_uuid(), jsonb_build_array(pg_temp.ln(current_setting('t.l1s'), 2)))).id::text, false);
select is(pg_temp.balance(current_setting('t.o1')), 0::bigint, 'both schnitzels paid: the balance is 0');
select throws_ok($$select pg_temp.rp(current_setting('t.o1'), 'items', 'cash', 0, gen_random_uuid(), jsonb_build_array(pg_temp.ln(current_setting('t.l1s'), 1)))$$, 'POS11', 'already_paid', 'nothing left to pay by item');
select lives_ok($$select public.pos_remove_line('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.l1d')::uuid)$$, 'the draft is removed');
select lives_ok($$select public.pos_set_line_status('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.l1b')::uuid, 'served')$$, 'the beers are served');
select lives_ok($$select public.pos_set_line_status('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.l1s')::uuid, 'served')$$, 'the schnitzels are served');
select results_eq($$select status from public.pos_close_order('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.o1')::uuid, pg_temp.ver(current_setting('t.o1')))$$, $$values ('closed')$$, 'Close works with tips on the payments: tips never count towards it');
-- a waiter no longer reads the payments of a closed order: the manager checks the tips
reset role; select pg_temp.act('00000000-0000-0000-0000-0000000000a1');
select is((select sum(tip_minor)::int from public.payments where order_id = current_setting('t.o1')::uuid and voided_at is null), 1000500, 'the closed order keeps its tips (the voided payment''s tip is not counted)');
select is((select tip_minor from public.payments where id = current_setting('t.p1')::uuid), 300, 'a voided payment keeps its tip on record, voided with it');
reset role;

-- ============================================================ order 3: equal split (waiter, manager)
reset role; select pg_temp.act('00000000-0000-0000-0000-0000000000a2');
select set_config('t.o3', (public.pos_open_order('aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000d3')).id::text, false);
select set_config('t.l3s', pg_temp.add(current_setting('t.o3'), 'aaaaaaaa-0000-0000-0000-0000000000e2', 2), false);
select set_config('t.l3b', pg_temp.add(current_setting('t.o3'), 'aaaaaaaa-0000-0000-0000-0000000000e1', 1), false);
select throws_ok($$select public.pos_set_split('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.o3')::uuid, 3, pg_temp.ver(current_setting('t.o3')))$$, 'POS14', 'invalid_split', 'a split of a zero balance is rejected (drafts do not count)');
select lives_ok($$select public.pos_send_order('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.o3')::uuid, pg_temp.ver(current_setting('t.o3')))$$, 'order 3 is sent: total 10000');
select throws_ok($$select public.pos_set_split('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.o3')::uuid, 1, pg_temp.ver(current_setting('t.o3')))$$, '22023', 'invalid_input', 'a split of 1 part is rejected');
select throws_ok($$select public.pos_set_split('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.o3')::uuid, 21, pg_temp.ver(current_setting('t.o3')))$$, '22023', 'invalid_input', 'a split of 21 parts is rejected');
select throws_ok($$select public.pos_set_split('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.o3')::uuid, 3, pg_temp.ver(current_setting('t.o3')) - 1)$$, 'POS01', 'stale_version', 'setting a split with a stale version is rejected');
select set_config('t.v3', pg_temp.ver(current_setting('t.o3'))::text, false);
select results_eq($$select split_parts, split_base_minor, split_seq, version from public.pos_set_split('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.o3')::uuid, 3, current_setting('t.v3')::int)$$, $$select 3, 10000, 1, current_setting('t.v3')::int + 1$$, 'the split is stored: 3 parts, base 10000, seq 1, version bumped');

-- the modes never overlap
select throws_ok($$select pg_temp.rp(current_setting('t.o3'), 'items', 'cash', 0, gen_random_uuid(), jsonb_build_array(pg_temp.ln(current_setting('t.l3b'), 1)))$$, 'POS13', 'split_active', 'an item payment during a split is rejected');
select throws_ok($$select pg_temp.rp(current_setting('t.o3'), 'amount', 'cash', 0, gen_random_uuid(), null, null, null, 10000)$$, 'POS13', 'split_active', 'pay the rest during a split is rejected');
select throws_ok($$select pg_temp.rp(current_setting('t.o3'), 'equal_part', 'cash', 0, gen_random_uuid(), null, 2, 1, 3334)$$, 'POS14', 'invalid_split', 'a split_seq ahead of the order''s is rejected');
select throws_ok($$select pg_temp.rp(current_setting('t.o3'), 'equal_part', 'cash', 0, gen_random_uuid(), null, 1, 0, 3334)$$, 'POS14', 'invalid_split', 'part 0 is rejected');
select throws_ok($$select pg_temp.rp(current_setting('t.o3'), 'equal_part', 'cash', 0, gen_random_uuid(), null, 1, 4, 3334)$$, 'POS14', 'invalid_split', 'part 4 of 3 is rejected');
select throws_ok($$select pg_temp.rp(current_setting('t.o3'), 'equal_part', 'cash', 0, gen_random_uuid(), null, 1, 25, 3334)$$, 'POS14', 'invalid_split', 'a part number above 20 is an invalid split, not a constraint error');

-- the first part takes the remainder
select throws_ok($$select pg_temp.rp(current_setting('t.o3'), 'equal_part', 'cash', 0, gen_random_uuid(), null, 1, 1, 3333)$$, 'POS16', 'part_amount_changed', 'a stale part amount is rejected');
select is(pg_temp.detail_of($$select pg_temp.rp(current_setting('t.o3'), 'equal_part', 'cash', 0, gen_random_uuid(), null, 1, 1, 3333)$$), 'amount_minor=3334', 'part_amount_changed reports the current amount of the part');
select set_config('t.pka', gen_random_uuid()::text, false);
select set_config('t.pa', (pg_temp.rp(current_setting('t.o3'), 'equal_part', 'card', 200, current_setting('t.pka')::uuid, null, 1, 1, 3334)).id::text, false);
select results_eq($$select amount_minor, tip_minor, kind, split_seq, split_part from public.payments where id = current_setting('t.pa')::uuid$$, $$values (3334, 200, 'equal_part', 1, 1)$$, 'part 1 is paid: amount, tip, kind, split_seq and split_part are stored');
select is((pg_temp.rp(current_setting('t.o3'), 'equal_part', 'card', 200, current_setting('t.pka')::uuid, null, 1, 1, 3334)).id, current_setting('t.pa')::uuid, 'a replayed key returns the original part payment');
select throws_ok($$select pg_temp.rp(current_setting('t.o3'), 'equal_part', 'card', 200, current_setting('t.pka')::uuid, null, 1, 2, 3333)$$, 'POS07', 'idempotency_conflict', 'the same key for another part is a conflict');
select throws_ok($$select pg_temp.rp(current_setting('t.o3'), 'equal_part', 'cash', 0, gen_random_uuid(), null, 1, 1, 3334)$$, 'POS12', 'part_already_paid', 'paying the same part twice fails');
select throws_ok($$select pg_temp.rp(current_setting('t.o3'), 'equal_part', 'cash', 0, gen_random_uuid(), null, 1, 2, 3334)$$, 'POS16', 'part_amount_changed', 'the unpaid parts share what is left: part 2 is now 3333');
select set_config('t.pb', (pg_temp.rp(current_setting('t.o3'), 'equal_part', 'cash', 0, gen_random_uuid(), null, 1, 2, 3333)).id::text, false);
select is(pg_temp.balance(current_setting('t.o3')), 3333::bigint, 'two parts paid: 3333 left');
select throws_ok($$select public.pos_clear_split('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.o3')::uuid, pg_temp.ver(current_setting('t.o3')))$$, 'POS13', 'split_active', 'a split with a paid part cannot be cleared');
select throws_ok($$select public.pos_set_split('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.o3')::uuid, 2, pg_temp.ver(current_setting('t.o3')))$$, 'POS13', 'split_active', 'nor replaced');
reset role;

-- a manager voids part 2: it is open again
reset role; select pg_temp.act('00000000-0000-0000-0000-0000000000a1');
select lives_ok($$select public.pos_void_payment('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.pb')::uuid, 'wrong part')$$, 'the manager voids the payment of part 2');
reset role; select pg_temp.act('00000000-0000-0000-0000-0000000000a2');
select throws_ok($$select pg_temp.rp(current_setting('t.o3'), 'equal_part', 'cash', 0, gen_random_uuid(), null, 1, 2, 3334)$$, 'POS16', 'part_amount_changed', 'part 2 is open again with the recomputed amount (3333, 3333)');
select set_config('t.pc', (pg_temp.rp(current_setting('t.o3'), 'equal_part', 'cash', 0, gen_random_uuid(), null, 1, 2, 3333)).id::text, false);
select is((select count(*)::int from public.payments where order_id = current_setting('t.o3')::uuid and kind = 'equal_part' and split_part = 2 and voided_at is null), 1, 'part 2 has one payment that is not voided again');

-- the balance changes during the split: a line is sent
select set_config('t.l3n', pg_temp.add(current_setting('t.o3'), 'aaaaaaaa-0000-0000-0000-0000000000e1', 1), false);
select lives_ok($$select public.pos_send_order('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.o3')::uuid, pg_temp.ver(current_setting('t.o3')))$$, 'a beer is sent during the split');
select is(pg_temp.detail_of($$select pg_temp.rp(current_setting('t.o3'), 'equal_part', 'cash', 0, gen_random_uuid(), null, 1, 3, 3333)$$), 'amount_minor=4333', 'the open part takes the new balance (3333 + 1000)');
reset role; select pg_temp.act('00000000-0000-0000-0000-0000000000a1');
select lives_ok($$select public.pos_void_line('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.l3n')::uuid, 'not wanted')$$, 'a line is voided during the split (unpaid, so allowed)');
reset role; select pg_temp.act('00000000-0000-0000-0000-0000000000a2');
select set_config('t.pd', (pg_temp.rp(current_setting('t.o3'), 'equal_part', 'cash', 0, gen_random_uuid(), null, 1, 3, 3333)).id::text, false);
select is((select split_parts from public.orders where id = current_setting('t.o3')::uuid), 3, 'all parts are paid: the split stays (balance 0)');
select is(pg_temp.balance(current_setting('t.o3')), 0::bigint, 'and the balance is 0');

-- all parts paid, then a line is sent: the stored split clears itself in the same transaction
select set_config('t.l3m', pg_temp.add(current_setting('t.o3'), 'aaaaaaaa-0000-0000-0000-0000000000e1', 1), false);
select set_config('t.v3', pg_temp.ver(current_setting('t.o3'))::text, false);
select lives_ok($$select public.pos_send_order('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.o3')::uuid, pg_temp.ver(current_setting('t.o3')))$$, 'another beer is sent');
select results_eq($$select split_parts, split_base_minor, split_seq, version from public.orders where id = current_setting('t.o3')::uuid$$, $$select null::int, null::int, 1, current_setting('t.v3')::int + 1$$, 'send cleared the split (all paid, balance above 0), kept split_seq and bumped the version once');

-- a second split on the rest; a payment of the first split only raises the balance
select results_eq($$select split_parts, split_base_minor, split_seq from public.pos_set_split('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.o3')::uuid, 2, pg_temp.ver(current_setting('t.o3')))$$, $$values (2, 1000, 2)$$, 'a new split of the rest has a new split_seq');
select set_config('t.pe', (pg_temp.rp(current_setting('t.o3'), 'equal_part', 'cash', 0, gen_random_uuid(), null, 2, 1, 500)).id::text, false);
reset role; select pg_temp.act('00000000-0000-0000-0000-0000000000a1');
select lives_ok($$select public.pos_void_payment('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.pa')::uuid, 'earlier split')$$, 'the manager voids a payment of the first split');
reset role; select pg_temp.act('00000000-0000-0000-0000-0000000000a2');
select is(pg_temp.detail_of($$select pg_temp.rp(current_setting('t.o3'), 'equal_part', 'cash', 0, gen_random_uuid(), null, 2, 2, 500)$$), 'amount_minor=3834', 'the balance rose: the open part of the current split takes it all');
select throws_ok($$select pg_temp.rp(current_setting('t.o3'), 'equal_part', 'cash', 0, gen_random_uuid(), null, 2, 1, 500)$$, 'POS12', 'part_already_paid', 'it reopened no part of the current split');
select set_config('t.n3', (select count(*)::text from public.payments where order_id = current_setting('t.o3')::uuid), false);
select throws_ok($$select pg_temp.rp(current_setting('t.o3'), 'equal_part', 'cash', 0, gen_random_uuid(), null, 1, 1, 3334)$$, 'POS16', 'part_amount_changed', 'and the first split''s part cannot be paid any more: a retry for the old split_seq is part_amount_changed');
select is(pg_temp.detail_of($$select pg_temp.rp(current_setting('t.o3'), 'equal_part', 'cash', 0, gen_random_uuid(), null, 1, 1, 3334)$$), 'stale_split', 'with the detail stale_split');
select is((select count(*)::text from public.payments where order_id = current_setting('t.o3')::uuid), current_setting('t.n3'), 'and no payment row was added');
select lives_ok($$select pg_temp.rp(current_setting('t.o3'), 'equal_part', 'cash', 400, gen_random_uuid(), null, 2, 2, 3834)$$, 'the last part is paid with a tip');
select is(pg_temp.balance(current_setting('t.o3')), 0::bigint, 'the balance is 0 again');
select lives_ok($$select public.pos_set_line_status('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.l3s')::uuid, 'served')$$, 'serve the schnitzels');
select lives_ok($$select public.pos_set_line_status('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.l3b')::uuid, 'served')$$, 'serve the first beer');
select lives_ok($$select public.pos_set_line_status('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.l3m')::uuid, 'served')$$, 'serve the last beer');
select results_eq($$select status from public.pos_close_order('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.o3')::uuid, pg_temp.ver(current_setting('t.o3')))$$, $$values ('closed')$$, 'a split order closes at balance 0');
reset role; select pg_temp.act('00000000-0000-0000-0000-0000000000a1');
select is((select sum(tip_minor)::int from public.payments where order_id = current_setting('t.o3')::uuid and voided_at is null), 400, 'its tips: only the last part''s');
reset role;

-- ============================================================ order 4: the balance must cover the parts; roles
reset role; select pg_temp.act('00000000-0000-0000-0000-0000000000a2');
select set_config('t.o4', (public.pos_open_order('aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000d4')).id::text, false);
select set_config('t.l4m', pg_temp.add(current_setting('t.o4'), 'aaaaaaaa-0000-0000-0000-0000000000e3', 1), false);
select lives_ok($$select public.pos_send_order('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.o4')::uuid, pg_temp.ver(current_setting('t.o4')))$$, 'order 4 holds one item worth 2');
select throws_ok($$select public.pos_set_split('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.o4')::uuid, 3, pg_temp.ver(current_setting('t.o4')))$$, 'POS14', 'invalid_split', 'a balance smaller than N cannot be split');
select is(pg_temp.detail_of($$select public.pos_set_split('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.o4')::uuid, 3, pg_temp.ver(current_setting('t.o4')))$$), 'remaining_minor=2', 'and reports the balance');
select throws_ok($$select pg_temp.rp(current_setting('t.o4'), 'equal_part', 'cash', 0, gen_random_uuid(), null, 0, 1, 1)$$, 'POS14', 'invalid_split', 'an equal part needs a split (none, seq 0)');
reset role; select pg_temp.act('00000000-0000-0000-0000-0000000000c1');
select lives_ok($$select public.pos_set_split('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.o4')::uuid, 2, pg_temp.ver(current_setting('t.o4')))$$, 'the owner sets a split of 2');
reset role; select pg_temp.act('00000000-0000-0000-0000-0000000000a1');
select throws_ok($$select public.pos_clear_split('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.o4')::uuid, pg_temp.ver(current_setting('t.o4')) - 1)$$, 'POS01', 'stale_version', 'clearing with a stale version is rejected');
select results_eq($$select split_parts, split_base_minor, split_seq from public.pos_clear_split('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.o4')::uuid, pg_temp.ver(current_setting('t.o4')))$$, $$values (null::int, null::int, 1)$$, 'the manager clears the split (split_seq stays)');
select set_config('t.v4', pg_temp.ver(current_setting('t.o4'))::text, false);
select is((public.pos_clear_split('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.o4')::uuid, current_setting('t.v4')::int)).version, current_setting('t.v4')::int, 'clearing when there is no split changes nothing');
reset role; select pg_temp.act('00000000-0000-0000-0000-0000000000a2');
select lives_ok($$select public.pos_set_split('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.o4')::uuid, 2, pg_temp.ver(current_setting('t.o4')))$$, 'a waiter sets a split of 2 (the clear freed it)');
select is((select split_seq from public.orders where id = current_setting('t.o4')::uuid), 2, 'a new split has a new split_seq');
-- re-split before any part is paid: clear, then set, with a new split_seq
select set_config('t.v4', pg_temp.ver(current_setting('t.o4'))::text, false);
select results_eq($$select split_parts, split_seq, version from public.pos_set_split('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.o4')::uuid, 2, current_setting('t.v4')::int)$$, $$select 2, 3, current_setting('t.v4')::int + 1$$, 'a re-split with no part paid replaces the split with a new split_seq');
-- a retry for the replaced split (seq 2) is stale: nothing is applied to the new split
select throws_ok($$select pg_temp.rp(current_setting('t.o4'), 'equal_part', 'cash', 0, gen_random_uuid(), null, 2, 1, 1)$$, 'POS16', 'part_amount_changed', 'a payment for the replaced split_seq is part_amount_changed');
select is((select count(*)::int from public.payments where order_id = current_setting('t.o4')::uuid), 0, 'nothing was applied: no payments row');
reset role;

-- ============================================================ order 5: voiding a payment clears a split that cannot hold
reset role; select pg_temp.act('00000000-0000-0000-0000-0000000000a2');
select set_config('t.o5', (public.pos_open_order('aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000d5')).id::text, false);
select set_config('t.l5a', pg_temp.add(current_setting('t.o5'), 'aaaaaaaa-0000-0000-0000-0000000000e1', 1), false);
select set_config('t.l5b', pg_temp.add(current_setting('t.o5'), 'aaaaaaaa-0000-0000-0000-0000000000e1', 1), false);
select lives_ok($$select public.pos_send_order('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.o5')::uuid, pg_temp.ver(current_setting('t.o5')))$$, 'order 5: two beers (2000)');
select set_config('t.p5', (pg_temp.rp(current_setting('t.o5'), 'items', 'cash', 0, gen_random_uuid(), jsonb_build_array(pg_temp.ln(current_setting('t.l5a'), 1)))).id::text, false);
select lives_ok($$select public.pos_set_split('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.o5')::uuid, 2, pg_temp.ver(current_setting('t.o5')))$$, 'items first, then the split divides what is left (1000 into 2 x 500)');
select lives_ok($$select pg_temp.rp(current_setting('t.o5'), 'equal_part', 'cash', 0, gen_random_uuid(), null, 1, 1, 500)$$, 'part 1 paid');
select lives_ok($$select pg_temp.rp(current_setting('t.o5'), 'equal_part', 'cash', 0, gen_random_uuid(), null, 1, 2, 500)$$, 'part 2 paid');
select set_config('t.v5', pg_temp.ver(current_setting('t.o5'))::text, false);
reset role; select pg_temp.act('00000000-0000-0000-0000-0000000000a1');
select lives_ok($$select public.pos_void_payment('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.p5')::uuid, 'wrong guest')$$, 'the manager voids the item payment (an earlier payment than the split)');
select results_eq($$select split_parts, split_base_minor, version from public.orders where id = current_setting('t.o5')::uuid$$, $$select null::int, null::int, current_setting('t.v5')::int + 1$$, 'the split cleared itself (all parts paid, balance 1000) in the same transaction, one version bump');
reset role; select pg_temp.act('00000000-0000-0000-0000-0000000000a2');
select is((pg_temp.rp(current_setting('t.o5'), 'items', 'cash', 0, gen_random_uuid(), jsonb_build_array(pg_temp.ln(current_setting('t.l5a'), 1)))).amount_minor, 1000, 'the freed beer is payable by item again (no split)');
reset role;

-- ============================================================ order 6: voiding a line clears a split that cannot hold
reset role; select pg_temp.act('00000000-0000-0000-0000-0000000000a2');
select set_config('t.o6', (public.pos_open_order('aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000d6')).id::text, false);
select set_config('t.l6a', pg_temp.add(current_setting('t.o6'), 'aaaaaaaa-0000-0000-0000-0000000000e1', 1), false);
select set_config('t.l6b', pg_temp.add(current_setting('t.o6'), 'aaaaaaaa-0000-0000-0000-0000000000e1', 1), false);
select lives_ok($$select public.pos_send_order('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.o6')::uuid, pg_temp.ver(current_setting('t.o6')))$$, 'order 6: two beers (2000)');
select lives_ok($$select public.pos_set_split('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.o6')::uuid, 2, pg_temp.ver(current_setting('t.o6')))$$, 'split in 2 (1000 each)');
select lives_ok($$select pg_temp.rp(current_setting('t.o6'), 'equal_part', 'card', 0, gen_random_uuid(), null, 1, 1, 1000)$$, 'part 1 paid');
select set_config('t.v6', pg_temp.ver(current_setting('t.o6'))::text, false);
reset role; select pg_temp.act('00000000-0000-0000-0000-0000000000a1');
select lives_ok($$select public.pos_void_line('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.l6b')::uuid, 'not wanted')$$, 'the manager voids a beer (unpaid line; the total stays at the amount paid)');
select results_eq($$select split_parts, split_base_minor, split_seq, version from public.orders where id = current_setting('t.o6')::uuid$$, $$select null::int, null::int, 1, current_setting('t.v6')::int + 1$$, 'the balance is 0 with a part open: the split cleared itself, version bumped once');
select is((select count(*)::int from public.payments where order_id = current_setting('t.o6')::uuid and kind = 'equal_part' and voided_at is null), 1, 'the paid part stays paid');
reset role;

-- ============================================================ order 7: a balance above 0 but below the unpaid parts
reset role; select pg_temp.act('00000000-0000-0000-0000-0000000000a2');
select set_config('t.o7', (public.pos_open_order('aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-0000000000d7')).id::text, false);
select set_config('t.l7b', pg_temp.add(current_setting('t.o7'), 'aaaaaaaa-0000-0000-0000-0000000000e1', 1), false);
select pg_temp.add(current_setting('t.o7'), 'aaaaaaaa-0000-0000-0000-0000000000e3', 99);
select pg_temp.add(current_setting('t.o7'), 'aaaaaaaa-0000-0000-0000-0000000000e3', 99);
select pg_temp.add(current_setting('t.o7'), 'aaaaaaaa-0000-0000-0000-0000000000e3', 53);
select lives_ok($$select public.pos_send_order('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.o7')::uuid, pg_temp.ver(current_setting('t.o7')))$$, 'order 7: a beer and 251 mints (1502)');
select lives_ok($$select public.pos_set_split('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.o7')::uuid, 3, pg_temp.ver(current_setting('t.o7')))$$, 'split in 3 (501, 501, 500)');
select lives_ok($$select pg_temp.rp(current_setting('t.o7'), 'equal_part', 'cash', 0, gen_random_uuid(), null, 1, 1, 501)$$, 'part 1 paid (501)');
select set_config('t.v7', pg_temp.ver(current_setting('t.o7'))::text, false);
reset role; select pg_temp.act('00000000-0000-0000-0000-0000000000a1');
select lives_ok($$select public.pos_void_line('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.l7b')::uuid, 'no beer')$$, 'the manager voids the beer: 1 left to pay for 2 open parts');
select results_eq($$select split_parts, split_base_minor, split_seq, version from public.orders where id = current_setting('t.o7')::uuid$$, $$select null::int, null::int, 1, current_setting('t.v7')::int + 1$$, 'the split cleared itself (balance 1 is below the 2 unpaid parts), one version bump');
select is(pg_temp.balance(current_setting('t.o7')), 1::bigint, 'and the balance is 1');
reset role; select pg_temp.act('00000000-0000-0000-0000-0000000000a2');
select is((pg_temp.rp(current_setting('t.o7'), 'amount', 'cash', 0, gen_random_uuid(), null, null, null, 1)).amount_minor, 1, 'pay the rest settles it');
reset role;

-- ============================================================ variant C: payments of closed orders are for owner and manager
-- order 1 is closed (it has item payments and payment_lines), order 5 is open (it has payment_lines).
select set_config('t.cl_p', (select count(*)::text from public.payments where order_id = current_setting('t.o1')::uuid), false);
select set_config('t.cl_pl', (select count(*)::text from public.payment_lines pl join public.payments p on p.id = pl.payment_id where p.order_id = current_setting('t.o1')::uuid), false);
select set_config('t.cl_ol', (select count(*)::text from public.order_lines where order_id = current_setting('t.o1')::uuid), false);
select cmp_ok(current_setting('t.cl_p')::int, '>', 0, 'fixture: the closed order has payments');
select cmp_ok(current_setting('t.cl_pl')::int, '>', 0, 'fixture: the closed order has payment_lines');
reset role; select pg_temp.act('00000000-0000-0000-0000-0000000000a2');
select is((select count(*)::int from public.payments where order_id = current_setting('t.o1')::uuid), 0, 'a waiter (also the kitchen role) reads no payments of a closed order');
select is((select count(*)::int from public.payment_lines where payment_id in (select id from public.payments where tenant_id = 'aaaaaaaa-0000-0000-0000-000000000001')) - (select count(*)::int from public.payment_lines pl where pl.order_line_id in (select id from public.order_lines where order_id = current_setting('t.o5')::uuid)), 0, 'and no payment_lines of closed orders (only those of open orders are left)');
select is((select count(*)::int from public.order_lines where order_id = current_setting('t.o1')::uuid), current_setting('t.cl_ol')::int, 'but reads the closed order''s order_lines');
select is((select count(*)::int from public.orders where id = current_setting('t.o1')::uuid), 1, 'and the closed order itself');
select cmp_ok((select count(*)::int from public.payments where order_id = current_setting('t.o7')::uuid), '>', 0, 'a waiter reads the payments of an open order');
select cmp_ok((select count(*)::int from public.payment_lines pl join public.payments p on p.id = pl.payment_id where p.order_id = current_setting('t.o5')::uuid), '>', 0, 'and its payment_lines');
reset role; select pg_temp.act('00000000-0000-0000-0000-0000000000a3');
select is((select count(*)::int from public.payments where order_id = current_setting('t.o1')::uuid), 0, 'a host reads no payments of a closed order');
select is((select count(*)::int from public.payment_lines pl where pl.order_line_id in (select id from public.order_lines where order_id = current_setting('t.o1')::uuid)), 0, 'and no payment_lines of it');
select is((select count(*)::int from public.order_lines where order_id = current_setting('t.o1')::uuid), current_setting('t.cl_ol')::int, 'but reads its order_lines');
reset role; select pg_temp.act('00000000-0000-0000-0000-0000000000a1');
select is((select count(*)::text from public.payments where order_id = current_setting('t.o1')::uuid), current_setting('t.cl_p'), 'a manager reads the payments of a closed order');
select is((select count(*)::text from public.payment_lines pl join public.payments p on p.id = pl.payment_id where p.order_id = current_setting('t.o1')::uuid), current_setting('t.cl_pl'), 'and its payment_lines');
reset role; select pg_temp.act('00000000-0000-0000-0000-0000000000c1');
select is((select count(*)::text from public.payments where order_id = current_setting('t.o1')::uuid), current_setting('t.cl_p'), 'the owner too');
reset role;

-- ============================================================ roles and tenants
-- host: reads, never writes
reset role; select pg_temp.act('00000000-0000-0000-0000-0000000000a3');
select cmp_ok((select count(*)::int from public.payment_lines where tenant_id = 'aaaaaaaa-0000-0000-0000-000000000001'), '>=', 2, 'a host reads the payment_lines of the tenant''s open orders');
select throws_ok($$select public.pos_set_split('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.o4')::uuid, 2, 1)$$, '42501', 'forbidden', 'a host cannot set a split');
select throws_ok($$select public.pos_clear_split('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.o4')::uuid, 1)$$, '42501', 'forbidden', 'a host cannot clear a split');
select throws_ok($$select pg_temp.rp(current_setting('t.o4'), 'amount', 'cash', 0, gen_random_uuid(), null, null, null, 2)$$, '42501', 'forbidden', 'a host cannot record a payment');
select throws_ok($$select public.pos_void_payment('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.p3')::uuid, 'x')$$, '42501', 'forbidden', 'a host cannot void a payment');
reset role;

-- tenant B: nothing of A
reset role; select pg_temp.act('00000000-0000-0000-0000-0000000000b1');
select is((select count(*)::int from public.payment_lines where tenant_id = 'aaaaaaaa-0000-0000-0000-000000000001'), 0, 'B cannot read A''s payment_lines');
select is((select count(*)::int from public.payment_lines), 1, 'B sees only its own payment_lines');
select throws_ok($$select public.pos_set_split('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.o4')::uuid, 2, 1)$$, '42501', 'forbidden', 'B cannot set a split on A (A''s tenant id)');
select throws_ok($$select public.pos_clear_split('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.o4')::uuid, 1)$$, '42501', 'forbidden', 'B cannot clear a split on A');
select throws_ok($$select pg_temp.rp(current_setting('t.o4'), 'amount', 'cash', 0, gen_random_uuid(), null, null, null, 2)$$, '42501', 'forbidden', 'B cannot pay A''s order (A''s tenant id)');
select throws_ok($$select public.pos_set_split('bbbbbbbb-0000-0000-0000-000000000001', current_setting('t.o4')::uuid, 2, 1)$$, 'POS10', 'not_found', 'B cannot set a split on A''s order through its own tenant id');
select throws_ok($$select public.pos_clear_split('bbbbbbbb-0000-0000-0000-000000000001', current_setting('t.o4')::uuid, 1)$$, 'POS10', 'not_found', 'B cannot clear a split on A''s order through its own tenant id');
select throws_ok($$select public.pos_record_payment('bbbbbbbb-0000-0000-0000-000000000001', current_setting('t.o4')::uuid, 'amount', 'cash', 0, gen_random_uuid(), null, null, null, 2)$$, 'POS10', 'not_found', 'B cannot pay A''s order through its own tenant id');
select throws_ok($$select public.pos_record_payment('bbbbbbbb-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-0000000000f1', 'items', 'cash', 0, gen_random_uuid(), jsonb_build_array(pg_temp.ln(current_setting('t.l5a'), 1)))$$, 'POS10', 'not_found', 'B cannot pay its own order with A''s line');
reset role;

-- anonymous
set local role anon;
select throws_ok($$select * from public.payment_lines$$, '42501', null, 'anon cannot read payment_lines');
select throws_ok($$select public.pos_set_split('aaaaaaaa-0000-0000-0000-000000000001', gen_random_uuid(), 2, 1)$$, '42501', null, 'anon cannot call pos_set_split');
select throws_ok($$select public.pos_clear_split('aaaaaaaa-0000-0000-0000-000000000001', gen_random_uuid(), 1)$$, '42501', null, 'anon cannot call pos_clear_split');
select throws_ok($$select public.pos_record_payment('aaaaaaaa-0000-0000-0000-000000000001', gen_random_uuid(), 'amount', 'cash', 0, gen_random_uuid(), null, null, null, 1)$$, '42501', null, 'anon cannot call pos_record_payment');
reset role;

-- no client writes, whoever the member is
reset role; select pg_temp.act('00000000-0000-0000-0000-0000000000c1');
select throws_ok($$insert into public.payment_lines (tenant_id, payment_id, order_line_id, quantity) values ('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.p3')::uuid, current_setting('t.l1b')::uuid, 1)$$, '42501', null, 'owner: direct insert into payment_lines');
select throws_ok($$update public.payment_lines set quantity = 1$$, '42501', null, 'owner: direct update of payment_lines');
select throws_ok($$delete from public.payment_lines$$, '42501', null, 'owner: direct delete from payment_lines');
select throws_ok($$update public.payments set tip_minor = 5$$, '42501', null, 'owner: direct update of a tip');
select throws_ok($$update public.orders set split_parts = 2, split_base_minor = 1, split_seq = 9$$, '42501', null, 'owner: direct write of a split');
reset role; select pg_temp.act('00000000-0000-0000-0000-0000000000a1');
select throws_ok($$insert into public.payment_lines (tenant_id, payment_id, order_line_id, quantity) values ('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.p3')::uuid, current_setting('t.l1b')::uuid, 1)$$, '42501', null, 'manager: direct insert into payment_lines');
select throws_ok($$delete from public.payment_lines$$, '42501', null, 'manager: direct delete from payment_lines');
reset role; select pg_temp.act('00000000-0000-0000-0000-0000000000a2');
select throws_ok($$insert into public.payment_lines (tenant_id, payment_id, order_line_id, quantity) values ('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.p3')::uuid, current_setting('t.l1b')::uuid, 1)$$, '42501', null, 'waiter: direct insert into payment_lines');
select throws_ok($$update public.payment_lines set quantity = 1$$, '42501', null, 'waiter: direct update of payment_lines');
select throws_ok($$update public.payments set kind = 'amount'$$, '42501', null, 'waiter: direct update of a payment''s kind');
select cmp_ok((select count(*)::int from public.payment_lines where tenant_id = 'aaaaaaaa-0000-0000-0000-000000000001'), '>=', 2, 'a waiter reads the payment_lines of the tenant''s open orders');
reset role;

-- plan: Menu tenant M has no pos
reset role; select pg_temp.act('00000000-0000-0000-0000-0000000000d1');
select throws_ok($$select public.pos_record_payment('cccccccc-0000-0000-0000-000000000001', gen_random_uuid(), 'x', 'x', -5, null, '[]', 0, 0, 0)$$, 'PL001', 'feature_not_in_plan', 'pos_record_payment needs the pos feature (the guard runs before validation)');
select throws_ok($$select public.pos_set_split('cccccccc-0000-0000-0000-000000000001', null, 0, null)$$, 'PL001', 'feature_not_in_plan', 'pos_set_split needs the pos feature');
select throws_ok($$select public.pos_clear_split('cccccccc-0000-0000-0000-000000000001', null, null)$$, 'PL001', 'feature_not_in_plan', 'pos_clear_split needs the pos feature');
select is((select count(*)::int from public.payment_lines), 0, 'a Menu plan member cannot read payment_lines');
select is((select count(*)::int from public.payments), 0, 'nor payments');
reset role;
update public.tenants set plan_code = 'service' where id = 'cccccccc-0000-0000-0000-000000000001';
reset role; select pg_temp.act('00000000-0000-0000-0000-0000000000d1');
select is((select count(*)::int from public.payment_lines), 1, 'on the Service plan the member reads their payment_lines');
reset role;
update public.tenants set plan_code = 'menu' where id = 'cccccccc-0000-0000-0000-000000000001';

-- ============================================================ realtime
select is((select count(*)::int from realtime.messages where payload ?| array['tip_minor', 'amount_minor', 'split_base_minor', 'client_key', 'void_reason']), 0, 'payloads never carry amounts, tips or the split base');
select is((select count(*)::int from realtime.messages where event = 'orders.update' and (payload ? 'split_parts') and (payload ? 'split_seq')), (select count(*)::int from realtime.messages where event = 'orders.update'), 'every order payload carries split_parts and split_seq');
select is((select payload->>'split_parts' from realtime.messages where event = 'orders.update' and payload->>'id' = current_setting('t.o3') and payload->>'split_parts' is not null order by inserted_at limit 1), '3', 'a payload carries the split while it is active');
select is((select count(*)::int from realtime.messages where event like 'payments.%' and not (payload ? 'kind')), 0, 'every payment payload carries its kind');
select is((select payload->>'split_part' from realtime.messages where event = 'payments.insert' and payload->>'id' = current_setting('t.pa')), '1', 'a part payment payload carries split_part');
select is((select count(*)::int from realtime.messages where event like 'payment_lines.%'), 0, 'payment_lines publishes nothing');

-- ============================================================ demo reset
-- Demo tenant D: split columns, a different money format, an item in another currency.
update public.tenants set currency = 'EUR', currency_symbol = '€', symbol_position = 'prefix', symbol_space = false, decimal_separator = '.', thousands_separator = ',' where id = 'dddddddd-0000-0000-0000-000000000001';
update public.menu_items set currency = 'EUR' where tenant_id = 'dddddddd-0000-0000-0000-000000000001';
update public.orders set split_parts = 2, split_base_minor = 1000, split_seq = 1 where id = 'dddddddd-0000-0000-0000-0000000000f1';
select set_config('t.pl_a', (select count(*)::text from public.payment_lines where tenant_id = 'aaaaaaaa-0000-0000-0000-000000000001'), false);
select lives_ok($$select private.reset_demo_tenant('dddddddd-0000-0000-0000-000000000001')$$, 'reset_demo_tenant runs with payment_lines present');
select is((select count(*)::int from public.payment_lines where tenant_id = 'dddddddd-0000-0000-0000-000000000001'), 0, 'the demo tenant''s payment_lines are gone');
select is((select count(*)::int from public.payments where tenant_id = 'dddddddd-0000-0000-0000-000000000001'), 0, 'and its payments');
select is((select count(*)::int from public.orders where tenant_id = 'dddddddd-0000-0000-0000-000000000001'), 0, 'and its orders (with their splits)');
select results_eq($$select currency, currency_symbol, symbol_position, symbol_space, decimal_separator, thousands_separator from public.tenants where id = 'dddddddd-0000-0000-0000-000000000001'$$, $$values ('RON', 'lei', 'suffix', true, ',', '.')$$, 'the money format is restored');
select is((select currency from public.menu_items where tenant_id = 'dddddddd-0000-0000-0000-000000000001'), 'RON', 'the menu items are relabelled to the restored currency');
select is((select count(*)::text from public.payment_lines where tenant_id = 'aaaaaaaa-0000-0000-0000-000000000001'), current_setting('t.pl_a'), 'tenant A''s payment_lines are untouched');
select cmp_ok((select count(*)::int from public.payment_lines where tenant_id in ('aaaaaaaa-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-000000000001', 'cccccccc-0000-0000-0000-000000000001')), '>=', 5, 'other tenants'' payment_lines are untouched');

select * from finish();
rollback;
