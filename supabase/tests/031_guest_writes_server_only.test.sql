-- Issue #255 (spec 004 amendment 1, spec 005 amendment 1) and spec 008 AC 15: the seven guest write functions are server-only.
-- Closes the 007b rate-limit bypass: anon could call them through PostgREST and skip the Server Actions' limiter.
begin;
select no_plan();

create function pg_temp.act(p_role text) returns void language sql as $$
  select set_config('request.jwt.claims', case when p_role = 'service_role' then '{"role":"service_role"}' else '' end, true),
         set_config('role', p_role, true);
$$;
create function pg_temp.err(p_sql text) returns text language plpgsql as $$
declare s text; m text;
begin
  execute p_sql;
  return 'ok';
exception when others then
  get stacked diagnostics s = returned_sqlstate, m = message_text;
  return s;
end $$;

create temp table writes (sig text primary key, call text);
insert into writes values
  ('reservation_create_guest(text,timestamp with time zone,integer,text,text,text,text,text)',
   $$select * from public.reservation_create_guest('no-such-slug', now() + interval '3 days', 2, 'X', '0722000000', null, 'phone', null)$$),
  ('reservation_cancel_guest(text,text)', $$select public.reservation_cancel_guest('no-such-slug', repeat('a', 32))$$),
  ('queue_join(text,text,integer,text,uuid)', $$select * from public.queue_join('no-such-slug', 'X', 2, null, null)$$),
  ('queue_leave(text,text)', $$select public.queue_leave('no-such-slug', repeat('a', 32))$$),
  ('queue_subscribe_push(text,text,text,text,text)', $$select public.queue_subscribe_push('no-such-slug', repeat('a', 32), 'https://fcm.googleapis.com/x', 'x', 'x')$$),
  ('guest_request_create(text,text,text,text[],text,boolean)', $$select * from public.guest_request_create('no-such-slug', repeat('a', 22), 'call')$$),
  ('guest_request_cancel(text,text,uuid,text)', $$select * from public.guest_request_cancel('no-such-slug', repeat('a', 22), gen_random_uuid(), repeat('a', 64))$$);
grant all on writes to public;

-- ================================================================== the catalog guard
-- The public SECURITY DEFINER functions that anon can execute are exactly the ten reads. A later migration that
-- grants anon another definer function (or re-grants one of the seven writes) fails here.
select is((select array_agg(p.proname::text order by p.proname) from pg_proc p
           where p.pronamespace = 'public'::regnamespace and p.prosecdef and has_function_privilege('anon', p.oid, 'execute')),
  array['guest_request_status', 'public_page_menu_section', 'queue_areas', 'queue_eta_inputs', 'queue_live', 'queue_screen', 'queue_status',
        'reservation_availability', 'reservation_lookup', 'reservation_public_config'],
  'anon executes exactly the ten public reads among the SECURITY DEFINER functions of public');
select is((select count(*)::int from pg_proc p
           where p.pronamespace = 'public'::regnamespace and not p.prosecdef and p.prokind = 'f' and has_function_privilege('anon', p.oid, 'execute')),
  0, 'anon executes no function of public that is not SECURITY DEFINER');
-- Among the guest functions (reservation_, queue_ and guest_request_ ones that anon could once call, plus the menu read)
-- authenticated has the same ten and none of the seven writes; the staff functions are not guest functions.
select is((select array_agg(p.proname::text order by p.proname) from pg_proc p
           where p.pronamespace = 'public'::regnamespace and p.prosecdef and has_function_privilege('authenticated', p.oid, 'execute')
             and p.proname in ('public_page_menu_section', 'queue_areas', 'queue_eta_inputs', 'queue_live', 'queue_screen', 'queue_status',
                               'reservation_availability', 'reservation_lookup', 'reservation_public_config',
                               'reservation_create_guest', 'reservation_cancel_guest', 'queue_join', 'queue_leave', 'queue_subscribe_push',
                               'guest_request_status', 'guest_request_create', 'guest_request_cancel')),
  array['guest_request_status', 'public_page_menu_section', 'queue_areas', 'queue_eta_inputs', 'queue_live', 'queue_screen', 'queue_status',
        'reservation_availability', 'reservation_lookup', 'reservation_public_config'],
  'authenticated executes the same ten among the guest functions');
select is((select count(*)::int from pg_proc p, lateral aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
           where p.pronamespace = 'public'::regnamespace and a.grantee = 0 and a.privilege_type = 'EXECUTE'
             and p.proname in ('reservation_create_guest', 'reservation_cancel_guest', 'queue_join', 'queue_leave', 'queue_subscribe_push',
                               'guest_request_create', 'guest_request_cancel')),
  0, 'PUBLIC has no execute on the seven writes');
select is((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prosecdef
           and p.proname in ('reservation_availability', 'reservation_lookup', 'reservation_public_config', 'queue_areas', 'queue_eta_inputs',
                             'queue_live', 'queue_screen', 'queue_status', 'public_page_menu_section', 'guest_request_status') and p.provolatile <> 's'),
  0, 'the ten public reads are declared stable (the database refuses a write in a stable function)');

-- ================================================================== the seven writes
select is((select count(*)::int from writes w where has_function_privilege('anon', ('public.' || w.sig)::regprocedure, 'execute')), 0, 'anon has execute on none of the seven writes');
select is((select count(*)::int from writes w where has_function_privilege('authenticated', ('public.' || w.sig)::regprocedure, 'execute')), 0, 'authenticated has execute on none of the seven writes');
select is((select count(*)::int from writes w where has_function_privilege('service_role', ('public.' || w.sig)::regprocedure, 'execute')), 7, 'service_role has execute on all seven writes');

select pg_temp.act('anon');
select is((select pg_temp.err(w.call) from writes w where w.sig like 'reservation_create_guest%'), '42501', 'anon: reservation_create_guest is refused (42501)');
select is((select pg_temp.err(w.call) from writes w where w.sig like 'reservation_cancel_guest%'), '42501', 'anon: reservation_cancel_guest is refused (42501)');
select is((select pg_temp.err(w.call) from writes w where w.sig like 'queue_join%'), '42501', 'anon: queue_join is refused (42501)');
select is((select pg_temp.err(w.call) from writes w where w.sig like 'queue_leave%'), '42501', 'anon: queue_leave is refused (42501)');
select is((select pg_temp.err(w.call) from writes w where w.sig like 'queue_subscribe_push%'), '42501', 'anon: queue_subscribe_push is refused (42501)');
select is((select pg_temp.err(w.call) from writes w where w.sig like 'guest_request_create%'), '42501', 'anon: guest_request_create is refused (42501)');
select is((select pg_temp.err(w.call) from writes w where w.sig like 'guest_request_cancel%'), '42501', 'anon: guest_request_cancel is refused (42501)');

select pg_temp.act('authenticated');
select is((select pg_temp.err(w.call) from writes w where w.sig like 'reservation_create_guest%'), '42501', 'authenticated: reservation_create_guest is refused (42501)');
select is((select pg_temp.err(w.call) from writes w where w.sig like 'reservation_cancel_guest%'), '42501', 'authenticated: reservation_cancel_guest is refused (42501)');
select is((select pg_temp.err(w.call) from writes w where w.sig like 'queue_join%'), '42501', 'authenticated: queue_join is refused (42501)');
select is((select pg_temp.err(w.call) from writes w where w.sig like 'queue_leave%'), '42501', 'authenticated: queue_leave is refused (42501)');
select is((select pg_temp.err(w.call) from writes w where w.sig like 'queue_subscribe_push%'), '42501', 'authenticated: queue_subscribe_push is refused (42501)');
select is((select pg_temp.err(w.call) from writes w where w.sig like 'guest_request_create%'), '42501', 'authenticated: guest_request_create is refused (42501)');
select is((select pg_temp.err(w.call) from writes w where w.sig like 'guest_request_cancel%'), '42501', 'authenticated: guest_request_cancel is refused (42501)');

-- service_role gets past the grant: an unknown slug is the function's own not_found, never 42501
select pg_temp.act('service_role');
select is((select pg_temp.err(w.call) from writes w where w.sig like 'reservation_create_guest%'), 'RS001', 'service_role: reservation_create_guest runs (unknown slug is RS001)');
select is((select pg_temp.err(w.call) from writes w where w.sig like 'reservation_cancel_guest%'), 'RS001', 'service_role: reservation_cancel_guest runs (unknown slug is RS001)');
select is((select pg_temp.err(w.call) from writes w where w.sig like 'queue_join%'), 'QU001', 'service_role: queue_join runs (unknown slug is QU001)');
select is((select pg_temp.err(w.call) from writes w where w.sig like 'queue_leave%'), 'QU001', 'service_role: queue_leave runs (unknown slug is QU001)');
select is((select pg_temp.err(w.call) from writes w where w.sig like 'queue_subscribe_push%'), 'QU009', 'service_role: queue_subscribe_push runs (it validates the subscription keys first: QU009)');
select is((select pg_temp.err(w.call) from writes w where w.sig like 'guest_request_create%'), 'GR001', 'service_role: guest_request_create runs (an unknown slug is GR001)');
select is((select pg_temp.err(w.call) from writes w where w.sig like 'guest_request_cancel%'), 'GR001', 'service_role: guest_request_cancel runs (an unknown slug is GR001)');

reset role;
select * from finish();
rollback;
