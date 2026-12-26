-- Spec 009 amendment 3 (009c1), part A: billing by hand. Migration 20270113000000_billing.sql.
--   AC 1 (columns, constraints, no client grant, defaults), AC 2 (one write path, the plan seam), AC 3 (Mark as paid,
--   month-end rule, stale_billing), AC 4 (the derived state), AC 7 (one audit row per real write, none for a no-op).
--   The month-end and state case table is packages/shared/src/billing-cases.json (billing-cases.test.ts fails when
--   the copy embedded below, between the dollar-quote cases markers, and that file differ).
begin;
select no_plan();

-- ================================================================== fixtures (as postgres)
insert into auth.users (id, instance_id, aud, role, email) values
  ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'owner-a@bill.test'),
  ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'owner-b@bill.test'),
  ('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'admin@bill.test'),
  ('00000000-0000-0000-0000-0000000000f2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'nobody@bill.test');
insert into private.platform_admins (user_id) values ('00000000-0000-0000-0000-0000000000f1');
insert into public.tenants (id, slug, name, plan_code, timezone) values
  ('aaaaaaaa-0000-0000-0026-000000000001', 'bill-a', 'Bill A', 'full', 'Europe/Bucharest'),
  ('bbbbbbbb-0000-0000-0026-000000000001', 'bill-b', 'Bill B', 'full', 'Europe/Bucharest');
insert into public.tenant_members (tenant_id, user_id, role) values
  ('aaaaaaaa-0000-0000-0026-000000000001', '00000000-0000-0000-0000-0000000000c1', 'owner'),
  ('bbbbbbbb-0000-0000-0026-000000000001', '00000000-0000-0000-0000-0000000000b1', 'owner');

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
create function pg_temp.audits(p_tenant uuid, p_action text) returns int language sql security definer as
  $$ select count(*)::int from private.admin_audit where tenant_id = p_tenant and action = p_action $$;
create function pg_temp.msgs(p_topic text) returns int language sql security definer as
  $$ select count(*)::int from realtime.messages where topic = p_topic and event = 'plan' $$;
-- the billing of a tenant as text, "period|date|anchor|complimentary"
create function pg_temp.bill(p_tenant uuid) returns text language sql security definer as
  $$ select concat_ws('|', coalesce(billing_period, '-'), coalesce(next_billing_on::text, '-'), coalesce(billing_anchor_day::text, '-'), complimentary::text)
     from public.tenants where id = p_tenant $$;
create function pg_temp.ta() returns uuid language sql as $$ select 'aaaaaaaa-0000-0000-0026-000000000001'::uuid $$;
create function pg_temp.tb() returns uuid language sql as $$ select 'bbbbbbbb-0000-0000-0026-000000000001'::uuid $$;
create function pg_temp.err(p_sql text) returns text language plpgsql as $$
declare s text; d text;
begin
  execute p_sql; return 'ok';
exception when others then
  get stacked diagnostics d = pg_exception_detail; get stacked diagnostics s = returned_sqlstate;
  return s || '/' || d;
end $$;

-- ================================================================== defaults (AC 1)
select is(pg_temp.bill(pg_temp.ta()), '-|-|-|false', 'a new restaurant is "Billing not set": no period, date or anchor, not complimentary');
select is((select complimentary from public.tenants where slug = 'bistro'), true, 'the seeded demo tenant is complimentary');
select is((select count(*)::int from public.tenants where is_demo and not complimentary), 0, 'every demo tenant is complimentary');
select is((select count(*)::int from public.tenants where slug like 'e2e-%' and not complimentary), 0, 'the seeded e2e-* restaurants are complimentary');
select is((select count(*)::int from public.tenants where complimentary and (billing_period is not null or next_billing_on is not null or billing_anchor_day is not null)), 0, 'no complimentary row has billing');

-- ================================================================== constraints (AC 1)
select throws_ok($$update public.tenants set complimentary = true, billing_period = 'monthly', next_billing_on = '2027-01-31', billing_anchor_day = 31 where slug = 'bill-a'$$,
  '23514', null, 'complimentary with a period and date is refused');
select throws_ok($$update public.tenants set complimentary = true, next_billing_on = '2027-01-31' where slug = 'bill-a'$$,
  '23514', null, 'complimentary with only a date is refused');
select throws_ok($$update public.tenants set billing_period = 'monthly' where slug = 'bill-a'$$, '23514', null, 'a period alone is refused (partly set)');
select throws_ok($$update public.tenants set next_billing_on = '2027-01-31' where slug = 'bill-a'$$, '23514', null, 'a date alone is refused');
select throws_ok($$update public.tenants set billing_anchor_day = 5 where slug = 'bill-a'$$, '23514', null, 'an anchor alone is refused');
select throws_ok($$update public.tenants set billing_period = 'monthly', next_billing_on = '2027-01-31' where slug = 'bill-a'$$, '23514', null, 'period and date without an anchor are refused');
select throws_ok($$update public.tenants set billing_period = 'weekly', next_billing_on = '2027-01-31', billing_anchor_day = 31 where slug = 'bill-a'$$, '23514', null, 'a period other than monthly or yearly is refused');
select throws_ok($$update public.tenants set billing_period = 'monthly', next_billing_on = '2027-01-31', billing_anchor_day = 0 where slug = 'bill-a'$$, '23514', null, 'anchor 0 is refused');
select throws_ok($$update public.tenants set billing_period = 'monthly', next_billing_on = '2027-01-31', billing_anchor_day = 32 where slug = 'bill-a'$$, '23514', null, 'anchor 32 is refused');
select lives_ok($$update public.tenants set billing_period = 'yearly', next_billing_on = '2028-02-29', billing_anchor_day = 29 where slug = 'bill-a'$$, 'a full billing is accepted');
select lives_ok($$update public.tenants set billing_period = null, next_billing_on = null, billing_anchor_day = null where slug = 'bill-a'$$, 'and so is none');
select is(pg_temp.bill(pg_temp.ta()), '-|-|-|false', 'tenant A is back to "not set"');

-- ================================================================== grants (AC 1, AC 2, AC 18)
select is((select count(*)::int from information_schema.role_column_grants
           where table_schema = 'public' and table_name = 'tenants'
             and column_name in ('billing_period', 'next_billing_on', 'billing_anchor_day', 'complimentary')
             and grantee in ('anon', 'authenticated', 'public', 'PUBLIC')), 0, 'no client role has a column grant on the four billing columns');
select is((select bool_or(has_column_privilege(r, 'public.tenants', c, p))
           from unnest(array['anon', 'authenticated']) r, unnest(array['billing_period', 'next_billing_on', 'billing_anchor_day', 'complimentary']) c,
                unnest(array['select', 'insert', 'update']) p), false, 'anon and authenticated have no select, insert or update on any of them');
select is((select count(*)::int from pg_proc p
           where p.pronamespace = 'public'::regnamespace and p.proname in ('admin_set_tenant_billing', 'admin_mark_tenant_paid', 'admin_get_tenant')
             and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('public', p.oid, 'execute'))),
          0, 'the new billing admin functions are not executable by anon, authenticated or public');
select is((select bool_and(has_function_privilege('service_role', p.oid, 'execute')) from pg_proc p
           where p.pronamespace = 'public'::regnamespace and p.proname in ('admin_set_tenant_billing', 'admin_mark_tenant_paid', 'admin_get_tenant')),
          true, 'and service_role executes them');
select is((select count(*)::int from pg_proc p
           where p.pronamespace = 'private'::regnamespace and p.proname in ('tenant_billing_apply', 'tenant_plan_apply')
             and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute')
                  or has_function_privilege('service_role', p.oid, 'execute') or has_function_privilege('public', p.oid, 'execute'))),
          0, 'tenant_billing_apply and tenant_plan_apply have no client grant (not even service_role)');
select is((select count(*)::int from pg_proc p where p.pronamespace = 'private'::regnamespace and p.proname in ('tenant_billing_apply', 'tenant_plan_apply')), 2, 'and both exist');
select is((select count(*)::int from pg_proc p
           where p.pronamespace = 'private'::regnamespace and p.proname in ('tenant_billing_apply', 'tenant_plan_apply') and not p.prosecdef), 0, 'both write paths are security definer');
select is((select count(*)::int from pg_proc p
           where p.pronamespace = 'private'::regnamespace and p.proname in ('tenant_billing_apply', 'tenant_plan_apply') and not ('search_path=""' = any (p.proconfig))), 0, 'with an empty search_path');

-- a signed-in owner cannot read, write or fake the billing of their own restaurant, nor of another
select pg_temp.act_auth('00000000-0000-0000-0000-0000000000c1');
select throws_ok($$select billing_period from public.tenants where slug = 'bill-a'$$, '42501', null, 'the owner cannot select billing_period of their own restaurant');
select throws_ok($$select complimentary from public.tenants where slug = 'bill-a'$$, '42501', null, 'nor complimentary');
select throws_ok($$select next_billing_on from public.tenants where slug = 'bill-b'$$, '42501', null, 'nor another restaurant''s next_billing_on');
select throws_ok($$update public.tenants set complimentary = true where slug = 'bill-a'$$, '42501', null, 'the owner cannot make their own restaurant complimentary');
select throws_ok($$update public.tenants set billing_period = 'monthly', next_billing_on = '2099-01-01', billing_anchor_day = 1 where slug = 'bill-a'$$, '42501', null, 'nor set its billing');
select throws_ok($$update public.tenants set deactivated_at = now() where slug = 'bill-a'$$, '42501', null, 'nor deactivate it');
select throws_ok($$select private.tenant_billing_apply(pg_temp.ta(), 'monthly', '2027-01-31', 31, false, pg_temp.who(), 'admin')$$, '42501', null, 'tenant_billing_apply is refused to a signed-in user');
select throws_ok($$select private.tenant_plan_apply(pg_temp.ta(), 'menu', pg_temp.who(), 'admin')$$, '42501', null, 'tenant_plan_apply too');
reset role;
set local role anon;
select throws_ok($$select billing_period from public.tenants$$, '42501', null, 'anon cannot select billing_period');
select throws_ok($$select complimentary from public.tenants$$, '42501', null, 'anon cannot select complimentary');
select throws_ok($$select private.tenant_billing_apply('aaaaaaaa-0000-0000-0026-000000000001', null, null, null, true, '00000000-0000-0000-0000-0000000000f1', 'admin')$$, '42501', null, 'anon cannot run tenant_billing_apply');
reset role;
select pg_temp.act('00000000-0000-0000-0000-0000000000f1');
select throws_ok($$select private.tenant_billing_apply(pg_temp.ta(), null, null, null, true, pg_temp.who(), 'admin')$$, '42501', null, 'not even the service role runs tenant_billing_apply directly');
select throws_ok($$select private.tenant_plan_apply(pg_temp.ta(), 'menu', pg_temp.who(), 'admin')$$, '42501', null, 'nor tenant_plan_apply');
reset role;

-- ================================================================== non-admins: 42501 everywhere
create function pg_temp.calls() returns text[] language sql as $$
  select array[
    $q$select public.admin_set_tenant_billing(pg_temp.who(), 'aaaaaaaa-0000-0000-0026-000000000001', 'monthly', '2027-01-31', false)$q$,
    $q$select public.admin_set_tenant_billing(pg_temp.who(), 'aaaaaaaa-0000-0000-0026-000000000001', null, null, true)$q$,
    $q$select public.admin_mark_tenant_paid(pg_temp.who(), 'aaaaaaaa-0000-0000-0026-000000000001', '2027-01-31')$q$,
    $q$select public.admin_get_tenant(pg_temp.who(), 'aaaaaaaa-0000-0000-0026-000000000001')$q$,
    $q$select public.admin_set_tenant_plan(pg_temp.who(), 'aaaaaaaa-0000-0000-0026-000000000001', 'menu')$q$,
    $q$select public.admin_list_tenants(pg_temp.who(), null, 10, 0, 'all', 'all')$q$];
$$;
select pg_temp.act('00000000-0000-0000-0000-0000000000c1');
select throws_ok(c, '42501', null, 'the tenant''s own owner is refused: ' || c) from unnest(pg_temp.calls()) c;
reset role; select pg_temp.act('00000000-0000-0000-0000-0000000000f2');
select throws_ok(c, '42501', null, 'a non-admin is refused: ' || c) from unnest(pg_temp.calls()) c;
reset role; select pg_temp.act('00000000-0000-0000-0000-0000000000b1');
select throws_ok(c, '42501', null, 'another restaurant''s owner is refused: ' || c) from unnest(pg_temp.calls()) c;
reset role; set local role anon;
select throws_ok(c, '42501', null, 'anon is refused (no execute grant): ' || c) from unnest(pg_temp.calls()) c;
reset role;
select pg_temp.act_auth('00000000-0000-0000-0000-0000000000f1');  -- a real admin session, not the service role
select throws_ok(c, '42501', null, 'an admin''s own session is refused (service role only): ' || c) from unnest(pg_temp.calls()) c;
reset role;
select is(pg_temp.bill(pg_temp.ta()), '-|-|-|false', 'refused calls changed nothing');
select is((select count(*)::int from private.admin_audit where tenant_id in (pg_temp.ta(), pg_temp.tb())), 0, 'and wrote no audit row');

-- ================================================================== the case table (AC 3, AC 4)
-- the table is packages/shared/src/billing-cases.json
create temp table billing_cases as select $cases${"nextBillingDate":[{"name":"monthly, anchor 31: 31 Jan goes to 28 Feb","from":"2027-01-31","period":"monthly","anchor":31,"expected":"2027-02-28"},{"name":"monthly, anchor 31: 28 Feb goes back to 31 Mar","from":"2027-02-28","period":"monthly","anchor":31,"expected":"2027-03-31"},{"name":"monthly, anchor 31: 31 Mar goes to 30 Apr","from":"2027-03-31","period":"monthly","anchor":31,"expected":"2027-04-30"},{"name":"monthly, anchor 31: 30 Apr goes to 31 May","from":"2027-04-30","period":"monthly","anchor":31,"expected":"2027-05-31"},{"name":"monthly, anchor 31: 31 Jan in a leap year goes to 29 Feb","from":"2028-01-31","period":"monthly","anchor":31,"expected":"2028-02-29"},{"name":"monthly, anchor 31: 29 Feb goes to 31 Mar","from":"2028-02-29","period":"monthly","anchor":31,"expected":"2028-03-31"},{"name":"monthly, anchor 31: 31 Dec rolls into January","from":"2027-12-31","period":"monthly","anchor":31,"expected":"2028-01-31"},{"name":"monthly, anchor 30: 30 Jan goes to 28 Feb","from":"2027-01-30","period":"monthly","anchor":30,"expected":"2027-02-28"},{"name":"monthly, anchor 30: 28 Feb goes to 30 Mar","from":"2027-02-28","period":"monthly","anchor":30,"expected":"2027-03-30"},{"name":"monthly, anchor 29: 29 Jan goes to 28 Feb","from":"2027-01-29","period":"monthly","anchor":29,"expected":"2027-02-28"},{"name":"monthly, anchor 29: 29 Jan in a leap year goes to 29 Feb","from":"2028-01-29","period":"monthly","anchor":29,"expected":"2028-02-29"},{"name":"monthly, anchor 15: no clamping","from":"2027-01-15","period":"monthly","anchor":15,"expected":"2027-02-15"},{"name":"monthly, anchor 1: first of the month","from":"2027-03-01","period":"monthly","anchor":1,"expected":"2027-04-01"},{"name":"monthly, anchor 28: 28 Feb goes to 28 Mar","from":"2027-02-28","period":"monthly","anchor":28,"expected":"2027-03-28"},{"name":"yearly, anchor 29 Feb: 2028 goes to 28 Feb 2029","from":"2028-02-29","period":"yearly","anchor":29,"expected":"2029-02-28"},{"name":"yearly, anchor 29 Feb: 2029 goes to 28 Feb 2030","from":"2029-02-28","period":"yearly","anchor":29,"expected":"2030-02-28"},{"name":"yearly, anchor 29 Feb: 2030 goes to 28 Feb 2031","from":"2030-02-28","period":"yearly","anchor":29,"expected":"2031-02-28"},{"name":"yearly, anchor 29 Feb: 2031 goes to 29 Feb 2032","from":"2031-02-28","period":"yearly","anchor":29,"expected":"2032-02-29"},{"name":"yearly, anchor 31: 31 May keeps the day","from":"2027-05-31","period":"yearly","anchor":31,"expected":"2028-05-31"},{"name":"yearly, anchor 15: 15 Dec rolls over the year","from":"2027-12-15","period":"yearly","anchor":15,"expected":"2028-12-15"}],"billingState":[{"name":"complimentary, no date","today":"2027-03-10","complimentary":true,"next_billing_on":null,"state":"complimentary","days":null},{"name":"billing not set","today":"2027-03-10","complimentary":false,"next_billing_on":null,"state":"not_set","days":null},{"name":"due today (0 days)","today":"2027-03-10","complimentary":false,"next_billing_on":"2027-03-10","state":"due_soon","days":0},{"name":"due tomorrow (1 day)","today":"2027-03-10","complimentary":false,"next_billing_on":"2027-03-11","state":"due_soon","days":1},{"name":"due in 2 days","today":"2027-03-10","complimentary":false,"next_billing_on":"2027-03-12","state":"due_soon","days":2},{"name":"due in 7 days is still due soon","today":"2027-03-10","complimentary":false,"next_billing_on":"2027-03-17","state":"due_soon","days":7},{"name":"due in 8 days is ok","today":"2027-03-10","complimentary":false,"next_billing_on":"2027-03-18","state":"ok","days":8},{"name":"due in a month is ok","today":"2027-03-10","complimentary":false,"next_billing_on":"2027-04-10","state":"ok","days":31},{"name":"overdue by 1 day","today":"2027-03-10","complimentary":false,"next_billing_on":"2027-03-09","state":"overdue","days":1},{"name":"overdue by 9 days","today":"2027-03-10","complimentary":false,"next_billing_on":"2027-03-01","state":"overdue","days":9},{"name":"overdue across the year end","today":"2027-01-01","complimentary":false,"next_billing_on":"2026-12-31","state":"overdue","days":1},{"name":"due soon across the year end","today":"2026-12-30","complimentary":false,"next_billing_on":"2027-01-02","state":"due_soon","days":3}]}$cases$::jsonb as j;
grant select on billing_cases to public;
select is(private.billing_next_date((x.j ->> 'from')::date, x.j ->> 'period', (x.j ->> 'anchor')::int)::text, x.j ->> 'expected', 'nextBillingDate: ' || (x.j ->> 'name'))
from billing_cases c0 cross join lateral jsonb_array_elements(c0.j -> 'nextBillingDate') as x(j);
select is(
  (select concat_ws('|', s.state, coalesce(s.days::text, 'null')) from private.billing_state((x.j ->> 'today')::date, (x.j ->> 'complimentary')::boolean, (x.j ->> 'next_billing_on')::date) s),
  concat_ws('|', x.j ->> 'state', coalesce(x.j ->> 'days', 'null')), 'billingState: ' || (x.j ->> 'name'))
from billing_cases c0 cross join lateral jsonb_array_elements(c0.j -> 'billingState') as x(j);
select is((select jsonb_array_length(j -> 'nextBillingDate') >= 15 from billing_cases), true, 'the table has the month-end cases');
select is((select jsonb_array_length(j -> 'billingState') >= 10 from billing_cases), true, 'and the state cases (0, 1, 7, 8 days ahead, overdue)');
select throws_ok($$select private.billing_next_date('2027-01-31', 'weekly', 31)$$, '22023', null, 'billing_next_date refuses an unknown period');
select throws_ok($$select private.billing_next_date('2027-01-31', 'monthly', 32)$$, '22023', null, 'and an anchor over 31');

-- ================================================================== admin_set_tenant_billing and the audit (AC 2, AC 7)
select pg_temp.act('00000000-0000-0000-0000-0000000000f1');
select is((select concat_ws('|', billing_period, next_billing_on, billing_anchor_day, complimentary::text) from public.admin_set_tenant_billing(pg_temp.who(), pg_temp.ta(), 'monthly', '2027-01-31', false)),
  'monthly|2027-01-31|31|false', 'set billing: the anchor is the day of the typed date');
reset role;
select is(pg_temp.audits(pg_temp.ta(), 'set_tenant_billing'), 1, 'one set_tenant_billing audit row');
select is((select details from private.admin_audit where tenant_id = pg_temp.ta() and action = 'set_tenant_billing'),
  jsonb_build_object(
    'from', jsonb_build_object('billing_period', null, 'next_billing_on', null, 'billing_anchor_day', null, 'complimentary', false),
    'to', jsonb_build_object('billing_period', 'monthly', 'next_billing_on', '2027-01-31', 'billing_anchor_day', 31, 'complimentary', false),
    'source', 'admin'), 'its details hold from, to and source = admin');
select is((select admin_user_id from private.admin_audit where tenant_id = pg_temp.ta() and action = 'set_tenant_billing'), '00000000-0000-0000-0000-0000000000f1'::uuid, 'the actor is the admin');
select pg_temp.act('00000000-0000-0000-0000-0000000000f1');
select lives_ok($$select public.admin_set_tenant_billing(pg_temp.who(), pg_temp.ta(), 'monthly', '2027-01-31', false)$$, 'setting the same values again works');
reset role;
select is(pg_temp.audits(pg_temp.ta(), 'set_tenant_billing'), 1, 'and writes no second audit row (no-op)');

-- validation
select pg_temp.act('00000000-0000-0000-0000-0000000000f1');
select throws_ok($$select public.admin_set_tenant_billing(pg_temp.who(), pg_temp.ta(), 'monthly', null, false)$$, '22023', null, 'a period without a date is refused');
select is(pg_temp.err($$select public.admin_set_tenant_billing(pg_temp.who(), pg_temp.ta(), 'monthly', '9999-12-31', false)$$), '22023/next_billing_on', 'a date beyond 2100 is refused (detail next_billing_on)');
select is(pg_temp.err($$select public.admin_set_tenant_billing(pg_temp.who(), pg_temp.ta(), 'monthly', '1999-12-31', false)$$), '22023/next_billing_on', 'and one before 2000');
select is(pg_temp.err($$select public.admin_set_tenant_billing(pg_temp.who(), pg_temp.ta(), 'monthly', '2101-01-01', false)$$), '22023/next_billing_on', 'the first day of 2101 is refused too');
select throws_ok($$update public.tenants set next_billing_on = '2201-01-01' where slug = 'bill-a'$$, '23514', null, 'the column itself refuses a date beyond 2200');
select throws_ok($$select public.admin_set_tenant_billing(pg_temp.who(), pg_temp.ta(), null, '2027-02-01', false)$$, '22023', null, 'a date without a period is refused');
select throws_ok($$select public.admin_set_tenant_billing(pg_temp.who(), pg_temp.ta(), 'weekly', '2027-02-01', false)$$, '22023', null, 'an unknown period is refused');
select throws_ok($$select public.admin_set_tenant_billing(pg_temp.who(), pg_temp.ta(), 'monthly', '2027-02-01', true)$$, '22023', null, 'complimentary with a period and date is refused');
select throws_ok($$select public.admin_set_tenant_billing(pg_temp.who(), pg_temp.ta(), null, '2027-02-01', true)$$, '22023', null, 'complimentary with only a date is refused');
select throws_ok($$select public.admin_set_tenant_billing(pg_temp.who(), pg_temp.ta(), 'monthly', '2027-02-01', null)$$, '22023', null, 'a null complimentary flag is refused');
select throws_ok($$select public.admin_set_tenant_billing(pg_temp.who(), null, 'monthly', '2027-02-01', false)$$, '22023', null, 'a null tenant is refused');
select throws_ok($$select public.admin_set_tenant_billing(pg_temp.who(), '99999999-9999-9999-9999-999999999999', 'monthly', '2027-02-01', false)$$, 'AD001', null, 'an unknown tenant is not_found');
reset role;
select is(pg_temp.bill(pg_temp.ta()), 'monthly|2027-01-31|31|false', 'refused writes changed nothing');
select is(pg_temp.audits(pg_temp.ta(), 'set_tenant_billing'), 1, 'and wrote no audit row');

-- ================================================================== Mark as paid (AC 3)
select pg_temp.act('00000000-0000-0000-0000-0000000000f1');
select is((select next_billing_on::text from public.admin_mark_tenant_paid(pg_temp.who(), pg_temp.ta(), '2027-01-31')), '2027-02-28', 'press 1: 31 Jan goes to 28 Feb');
select is((select billing_anchor_day from public.tenants where id = pg_temp.ta()), 31, 'anchor drift: after 31 Jan -> 28 Feb the stored anchor is still 31, not 28');
select throws_ok($$select public.admin_mark_tenant_paid(pg_temp.who(), pg_temp.ta(), '2027-01-31')$$, 'AD012', null, 'a second click with the old date is stale_billing (AD012)');
-- (without the anchor, plain date + one month twice from 31 Jan would give 28 Mar: the cases below pin 31 Mar)
select is((select next_billing_on::text from public.admin_mark_tenant_paid(pg_temp.who(), pg_temp.ta(), '2027-02-28')), '2027-03-31', 'press 2: 28 Feb goes to 31 Mar');
select is((select next_billing_on::text from public.admin_mark_tenant_paid(pg_temp.who(), pg_temp.ta(), '2027-03-31')), '2027-04-30', 'press 3: 31 Mar goes to 30 Apr');
select throws_ok($$select public.admin_mark_tenant_paid(pg_temp.who(), pg_temp.ta(), null)$$, '22023', null, 'a null expected date is refused');
reset role;
select is(pg_temp.bill(pg_temp.ta()), 'monthly|2027-04-30|31|false', 'three presses: 30 Apr, and the anchor is still 31');
select is(pg_temp.audits(pg_temp.ta(), 'mark_tenant_paid'), 3, 'exactly one mark_tenant_paid audit row per real press (three)');
select is((select max(details -> 'to' ->> 'next_billing_on') from private.admin_audit where tenant_id = pg_temp.ta() and action = 'mark_tenant_paid'), '2027-04-30', 'the audit rows hold the new dates (the last is 30 Apr)');
select is((select details ->> 'source' from private.admin_audit where tenant_id = pg_temp.ta() and action = 'mark_tenant_paid' limit 1), 'admin', 'with source = admin');
-- a leap year
select pg_temp.act('00000000-0000-0000-0000-0000000000f1');
select lives_ok($$select public.admin_set_tenant_billing(pg_temp.who(), pg_temp.tb(), 'monthly', '2028-01-31', false)$$, 'tenant B: 31 Jan 2028');
select is((select next_billing_on::text from public.admin_mark_tenant_paid(pg_temp.who(), pg_temp.tb(), '2028-01-31')), '2028-02-29', 'in a leap year the first press gives 29 Feb');
select is((select next_billing_on::text from public.admin_mark_tenant_paid(pg_temp.who(), pg_temp.tb(), '2028-02-29')), '2028-03-31', 'and then 31 Mar');
-- yearly, anchor 29 Feb
select lives_ok($$select public.admin_set_tenant_billing(pg_temp.who(), pg_temp.tb(), 'yearly', '2028-02-29', false)$$, 'tenant B: yearly from 29 Feb 2028');
select is((select next_billing_on::text from public.admin_mark_tenant_paid(pg_temp.who(), pg_temp.tb(), '2028-02-29')), '2029-02-28', 'yearly: 28 Feb 2029');
select is((select billing_anchor_day from public.admin_mark_tenant_paid(pg_temp.who(), pg_temp.tb(), '2029-02-28')), 29, 'the anchor stays 29');
-- an overdue restaurant that pays one period still shows overdue when two were missed
select lives_ok($$select public.admin_set_tenant_billing(pg_temp.who(), pg_temp.tb(), 'monthly', (now() at time zone 'Europe/Bucharest')::date - 70, false)$$, 'tenant B: a date 70 days ago');
select is((select billing_state from public.admin_get_tenant(pg_temp.who(), pg_temp.tb())), 'overdue', 'it is overdue');
select lives_ok(format($$select public.admin_mark_tenant_paid(pg_temp.who(), pg_temp.tb(), %L)$$, (select next_billing_on from public.admin_get_tenant(pg_temp.who(), pg_temp.tb()))), 'one press');
select is((select billing_state from public.admin_get_tenant(pg_temp.who(), pg_temp.tb())), 'overdue', 'the new date is one period after the old date, not after today: still overdue');
reset role;

-- not allowed when there is nothing to advance
select pg_temp.act('00000000-0000-0000-0000-0000000000f1');
select lives_ok($$select public.admin_set_tenant_billing(pg_temp.who(), pg_temp.tb(), null, null, true)$$, 'tenant B becomes complimentary');
select throws_ok($$select public.admin_mark_tenant_paid(pg_temp.who(), pg_temp.tb(), '2027-01-31')$$, '22023', null, 'Mark as paid on a complimentary restaurant is invalid_input');
select lives_ok($$select public.admin_set_tenant_billing(pg_temp.who(), pg_temp.tb(), null, null, false)$$, 'tenant B back to "not set"');
select throws_ok($$select public.admin_mark_tenant_paid(pg_temp.who(), pg_temp.tb(), '2027-01-31')$$, '22023', null, 'Mark as paid on "not set" is invalid_input');
reset role;
select is(pg_temp.bill(pg_temp.tb()), '-|-|-|false', 'tenant B is "not set"');
select is(pg_temp.bill(pg_temp.ta()), 'monthly|2027-04-30|31|false', 'and nothing of this touched tenant A (isolation)');
select pg_temp.act('00000000-0000-0000-0000-0000000000f1');
select lives_ok($$select public.admin_set_tenant_billing(pg_temp.who(), pg_temp.tb(), null, null, true)$$, 'tenant B complimentary again');
select lives_ok($$select public.admin_set_tenant_billing(pg_temp.who(), pg_temp.tb(), null, null, true)$$, 'twice');
reset role;
select is(pg_temp.audits(pg_temp.tb(), 'set_tenant_billing'), 6, 'tenant B: every real write is one audit row and the repeated one is none');

-- the error detail
select pg_temp.act('00000000-0000-0000-0000-0000000000f1');
select is(pg_temp.err($$select public.admin_mark_tenant_paid(pg_temp.who(), pg_temp.tb(), '2027-01-31')$$), '22023/billing', 'invalid_input carries the detail billing');
select is(pg_temp.err($$select public.admin_set_tenant_billing(pg_temp.who(), pg_temp.tb(), 'monthly', null, false)$$), '22023/billing', 'a partly set billing: detail billing');
select is(pg_temp.err($$select public.admin_mark_tenant_paid(pg_temp.who(), pg_temp.ta(), '2000-01-01')$$), 'AD012/', 'stale_billing is AD012 with no detail');
reset role;

-- ================================================================== the billing state of the list and the detail reader (AC 4, AC 6)
-- A is overdue by 10 days (a past date, anchor kept); B is due in 3 days
update public.tenants set next_billing_on = (now() at time zone 'Europe/Bucharest')::date - 10 where id = pg_temp.ta();
select pg_temp.act('00000000-0000-0000-0000-0000000000f1');
select lives_ok($$select public.admin_set_tenant_billing(pg_temp.who(), pg_temp.tb(), 'monthly', (now() at time zone 'Europe/Bucharest')::date + 3, false)$$, 'tenant B due in 3 days');
select is((select concat_ws('|', billing_state, billing_days) from public.admin_get_tenant(pg_temp.who(), pg_temp.tb())), 'due_soon|3', 'the detail reader: due_soon, 3 days');
select is((select concat_ws('|', billing_state, billing_days) from public.admin_list_tenants(pg_temp.who()) where slug = 'bill-b'), 'due_soon|3', 'the list: the same');
select is((select count(*)::int from public.admin_list_tenants(pg_temp.who(), null, 50, 0, 'all', 'due_soon') where slug in ('bill-a', 'bill-b')), 1, 'the due_soon filter lists B only');
select is((select count(*)::int from public.admin_list_tenants(pg_temp.who(), null, 50, 0, 'all', 'overdue') where slug in ('bill-a', 'bill-b')), 1, 'the overdue filter lists A');
select is((select count(*)::int from public.admin_list_tenants(pg_temp.who(), null, 50, 0, 'all', 'complimentary') where slug = 'bistro'), 1, 'the complimentary filter lists the demo');
select is((select count(*)::int from public.admin_list_tenants(pg_temp.who(), null, 50, 0, 'all', 'not_set') where slug in ('bill-a', 'bill-b')), 0, 'the not_set filter lists neither');
select throws_ok($$select public.admin_list_tenants(pg_temp.who(), null, 50, 0, 'all', 'nope')$$, '22023', null, 'an unknown billing filter is refused');
select throws_ok($$select public.admin_list_tenants(pg_temp.who(), null, 50, 0, 'nope', 'all')$$, '22023', null, 'an unknown status filter is refused');
select is((select total_count from public.admin_list_tenants(pg_temp.who(), null, 1, 0, 'all', 'complimentary')), (select count(*) from public.tenants where complimentary), 'total_count follows the filter');
select is((select last_paid_by from public.admin_get_tenant(pg_temp.who(), pg_temp.ta())), '00000000-0000-0000-0000-0000000000f1'::uuid, 'the detail reader names the admin of the last mark_tenant_paid');
select isnt((select last_paid_at from public.admin_get_tenant(pg_temp.who(), pg_temp.ta())), null, 'and when');
select is((select last_paid_at from public.admin_get_tenant(pg_temp.who(), (select id from public.tenants where slug = 'bistro'))), null, 'a restaurant never marked paid has no last_paid_at');
select throws_ok($$select public.admin_get_tenant(pg_temp.who(), '99999999-9999-9999-9999-999999999999')$$, 'AD001', null, 'an unknown tenant is not_found');
reset role;
-- the state follows the tenant's own local date
update public.tenants set timezone = 'Pacific/Kiritimati' where id = pg_temp.tb();   -- UTC+14
update public.tenants set next_billing_on = (now() at time zone 'Pacific/Kiritimati')::date - 1 where id = pg_temp.tb();
select pg_temp.act('00000000-0000-0000-0000-0000000000f1');
select is((select concat_ws('|', billing_state, billing_days) from public.admin_get_tenant(pg_temp.who(), pg_temp.tb())), 'overdue|1', 'the state uses the tenant''s local date (UTC+14: yesterday there is overdue by 1)');
reset role;

-- ================================================================== the plan seam (AC 2)
select pg_temp.act('00000000-0000-0000-0000-0000000000f1');
select is(public.admin_set_tenant_plan(pg_temp.who(), pg_temp.ta(), 'menu'), 'menu', 'admin_set_tenant_plan keeps its signature and result');
reset role;
select is((select plan_code from public.tenants where id = pg_temp.ta()), 'menu', 'the plan changed');
select is(pg_temp.audits(pg_temp.ta(), 'set_tenant_plan'), 1, 'one set_tenant_plan audit row');
select is((select details from private.admin_audit where tenant_id = pg_temp.ta() and action = 'set_tenant_plan'), '{"from": "full", "to": "menu", "source": "admin"}'::jsonb, 'with from, to and source = admin');
select is(pg_temp.msgs('tenant:' || pg_temp.ta() || ':plan'), 1, 'and one plan broadcast');
select pg_temp.act('00000000-0000-0000-0000-0000000000f1');
select is(public.admin_set_tenant_plan(pg_temp.who(), pg_temp.ta(), 'menu'), 'menu', 'the same plan again returns it');
reset role;
select is(pg_temp.audits(pg_temp.ta(), 'set_tenant_plan'), 1, 'and writes no audit row');
select is(pg_temp.msgs('tenant:' || pg_temp.ta() || ':plan'), 1, 'and no broadcast');
select pg_temp.act('00000000-0000-0000-0000-0000000000f1');
select throws_ok($$select public.admin_set_tenant_plan(pg_temp.who(), pg_temp.ta(), 'platinum')$$, '22023', null, 'an unknown plan is refused');
select throws_ok($$select public.admin_set_tenant_plan(pg_temp.who(), pg_temp.ta(), null)$$, '22023', null, 'a null plan is refused');
select throws_ok($$select public.admin_set_tenant_plan(pg_temp.who(), '99999999-9999-9999-9999-999999999999', 'menu')$$, 'AD001', null, 'an unknown tenant is not_found');
reset role;
select is((select plan_code from public.tenants where id = pg_temp.tb()), 'full', 'tenant B''s plan is untouched');

-- the audit of the seam: every function that writes tenants.plan_code (an update, or an insert that names it) is on this list
create function pg_temp.writers(p_column_regex text) returns text[] language sql as $$
  select coalesce(array_agg(n.nspname || '.' || p.proname order by n.nspname, p.proname), '{}')
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname in ('public', 'private')
    and (p.prosrc ~* ('update\s+(only\s+)?(public\.)?tenants\s+(as\s+)?\w*\s*set\M(?:(?!\mwhere\M)[^;])*?\m(' || p_column_regex || ')\s*=')
         or p.prosrc ~* ('insert\s+into\s+(public\.)?tenants\s*\([^)]*\m(' || p_column_regex || ')\M')
         or p.prosrc ~* ('insert\s+into\s+(public\.)?tenants\M[^;]*on\s+conflict[^;]*do\s+update\s+set\M(?:(?!\mwhere\M)[^;])*?\m(' || p_column_regex || ')\s*='));
$$;
select is(pg_temp.writers('plan_code'),
  array['private.reset_demo_tenant', 'private.seed_demo_tenant', 'private.tenant_plan_apply', 'public.admin_create_tenant', 'public.e2e_staff_tenant', 'public.set_demo_plan'],
  'plan seam: tenants.plan_code is written only by tenant_plan_apply, the demo dropdown (set_demo_plan), the demo reset and seed, and the creators (admin_create_tenant, the e2e fixture)');
select is(pg_temp.writers('billing_period|next_billing_on|billing_anchor_day|complimentary'),
  array['private.reset_demo_tenant', 'private.tenant_billing_apply'],
  'billing seam: the four billing columns are written only by tenant_billing_apply and the demo reset (which makes the demo complimentary)');
select is((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('admin_set_tenant_plan', 'admin_set_tenant_billing', 'admin_mark_tenant_paid')
           and p.prosrc ~* 'update\s+public\.tenants'), 0, 'the admin functions call the seam and never update tenants themselves');
select is((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'admin_set_tenant_plan' and p.prosrc ~* 'tenant_plan_apply'), 1, 'admin_set_tenant_plan calls tenant_plan_apply');
select is((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('admin_set_tenant_billing', 'admin_mark_tenant_paid') and p.prosrc ~* 'tenant_billing_apply'), 2, 'both billing functions call tenant_billing_apply');

-- ================================================================== the demo reset keeps the demo complimentary (AC 1)
update public.tenants set complimentary = false where is_demo;
select private.reset_demo_tenant((select id from public.tenants where slug = 'bistro'));
select is((select complimentary from public.tenants where slug = 'bistro'), true, 'private.reset_demo_tenant makes the demo complimentary again');
select is((select concat_ws('|', billing_period, next_billing_on, billing_anchor_day) from public.tenants where slug = 'bistro'), '', 'with no period, date or anchor');

select * from finish();
rollback;
