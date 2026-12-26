-- Spec 007 (phase 11), part 007a: guest-data erasure. Timing boundaries (22 hours after the end is kept, 24 hours
-- is erased), closed_at in the five definers and its backfill, initials, nothing personal left (reasons, outbox,
-- push subscription), the outbox rules and the race with `deliver`, the guard triggers, the guest lookups, "Erase now",
-- tenant isolation and grants.
begin;
select no_plan();

-- ================================================================== fixtures (as postgres)
-- A: Full plan, owner, manager, host, waiter. B: another Full tenant with an owner. Every date below is relative
-- to now(), which is fixed inside the transaction.
insert into auth.users (id, instance_id, aud, role, email) values
  ('00000000-0000-0000-0029-0000000000a1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'owner-a@er.local'),
  ('00000000-0000-0000-0029-0000000000a2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'manager-a@er.local'),
  ('00000000-0000-0000-0029-0000000000a3', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'host-a@er.local'),
  ('00000000-0000-0000-0029-0000000000a4', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'waiter-a@er.local'),
  ('00000000-0000-0000-0029-0000000000b1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'owner-b@er.local');
insert into public.tenants (id, slug, name, plan_code, phone, is_demo) values
  ('a0000000-0000-0000-0029-000000000001', 'er-a', 'Erase A', 'full', '+40 21 555 0029', false),
  ('b0000000-0000-0000-0029-000000000002', 'er-b', 'Erase B', 'full', null, false);
insert into public.tenant_members (tenant_id, user_id, role) values
  ('a0000000-0000-0000-0029-000000000001', '00000000-0000-0000-0029-0000000000a1', 'owner'),
  ('a0000000-0000-0000-0029-000000000001', '00000000-0000-0000-0029-0000000000a2', 'manager'),
  ('a0000000-0000-0000-0029-000000000001', '00000000-0000-0000-0029-0000000000a3', 'host'),
  ('a0000000-0000-0000-0029-000000000001', '00000000-0000-0000-0029-0000000000a4', 'waiter'),
  ('b0000000-0000-0000-0029-000000000002', '00000000-0000-0000-0029-0000000000b1', 'owner');
insert into public.areas (id, tenant_id, name) values
  ('a0000000-0000-0000-0029-0000000000a1', 'a0000000-0000-0000-0029-000000000001', 'Hall A'),
  ('b0000000-0000-0000-0029-0000000000a1', 'b0000000-0000-0000-0029-000000000002', 'Hall B');

-- helpers --------------------------------------------------------------------------------------------
create function pg_temp.act_auth(p_uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true),
         set_config('role', 'authenticated', true);
$$;
create function pg_temp.act_anon() returns void language sql as $$
  select set_config('request.jwt.claims', '', true), set_config('role', 'anon', true);
$$;
create function pg_temp.act_service() returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true), set_config('role', 'service_role', true);
$$;
create function pg_temp.act_pg() returns void language sql as $$
  select set_config('role', 'postgres', true), set_config('request.jwt.claims', '', true);
$$;
create temp table ctx (k text primary key, v text);
grant all on ctx to public;
-- the outcome of a statement: 'sqlstate|message|detail', or 'ok'
create function pg_temp.err(p_sql text) returns text language plpgsql as $$
declare s text; m text; d text;
begin
  execute p_sql;
  return 'ok';
exception when others then
  get stacked diagnostics s = returned_sqlstate, m = message_text, d = pg_exception_detail;
  return s || '|' || m || '|' || d;
end $$;
create function pg_temp.k(p_key text) returns uuid language sql as $$ select v::uuid from ctx where k = p_key; $$;
-- a table of A, new each time (the exclusion constraint forbids two live bookings on one table and time)
create function pg_temp.tbl() returns uuid language sql as $$
  insert into public.dining_tables (tenant_id, area_id, label, seats)
  values ('a0000000-0000-0000-0029-000000000001', 'a0000000-0000-0000-0029-0000000000a1', 'T' || (select count(*) + 1 from public.dining_tables where tenant_id = 'a0000000-0000-0000-0029-000000000001'), 4)
  returning id;
$$;
-- A booking inserted directly (as postgres): it ends p_ends_ago ago (negative: in the future), lasts two hours.
-- booked and seated get a table, requested none. The name, phone, email and note are recognisable.
create function pg_temp.res(p_key text, p_status text, p_ends interval, p_closed timestamptz default null,
                            p_name text default 'Zorica Vasilescu', p_token text default null) returns uuid language plpgsql as $$
declare v uuid;
begin
  insert into public.reservations (tenant_id, starts_at, ends_at, party, name, phone, email, notify_channel, note, status, table_id,
                                   source, manage_token_hash, closed_at)
  values ('a0000000-0000-0000-0029-000000000001', now() - p_ends - interval '2 hours', now() - p_ends, 2, p_name, '+40722123456',
          'zorica.vasilescu@example.com', 'email', 'allergic to nuts Vasilescu', p_status,
          case when p_status in ('booked', 'seated') then pg_temp.tbl() end, 'staff',
          extensions.digest(coalesce(p_token, gen_random_uuid()::text), 'sha256'), p_closed)
  returning id into v;
  insert into ctx values (p_key, v::text);
  return v;
end $$;
-- A queue entry inserted directly, with a subscription and a token. closed statuses get closed_at, others expires_at.
create function pg_temp.qe(p_key text, p_status text, p_closed timestamptz, p_expires timestamptz, p_name text default 'Ion Popescu',
                           p_token text default null) returns uuid language plpgsql as $$
declare v uuid;
begin
  insert into public.queue_entries (tenant_id, name, party, phone, source, status, position, joined_at, called_at, closed_at, expires_at, table_id)
  values ('a0000000-0000-0000-0029-000000000001', p_name, 3, '+40721' || lpad((select count(*) + 1 from public.queue_entries)::text, 5, '0'), 'online', p_status, (select count(*) + 1 from public.queue_entries),
          least(p_expires, coalesce(p_closed, p_expires)) - interval '3 hours',
          case when p_status in ('called', 'no_show') then least(p_expires, coalesce(p_closed, p_expires)) - interval '2 hours' end,
          p_closed, p_expires, case when p_status = 'seated' then pg_temp.tbl() end)
  returning id into v;
  insert into public.queue_entry_secrets (entry_id, tenant_id, access_token_hash, push_subscription)
  values (v, 'a0000000-0000-0000-0029-000000000001', extensions.digest(coalesce(p_token, gen_random_uuid()::text), 'sha256'),
          '{"endpoint": "https://push.example/ion", "p256dh": "x", "auth": "y"}');
  insert into ctx values (p_key, v::text);
  return v;
end $$;
create function pg_temp.ntf(p_key text, p_res uuid, p_status text, p_age interval, p_params jsonb default '{"reason": "x"}') returns uuid language plpgsql as $$
declare v uuid;
begin
  insert into public.notifications (tenant_id, reservation_id, channel, recipient, template, params, status, sent_at, created_at)
  values ('a0000000-0000-0000-0029-000000000001', p_res, 'email', 'zorica.vasilescu@example.com', 'reservation_cancelled', p_params, p_status,
          case when p_status = 'sent' then now() - p_age end, now() - p_age)
  returning id into v;
  insert into ctx values (p_key, v::text);
  return v;
end $$;
create function pg_temp.erased(p_key text) returns boolean language sql as $$
  select erased_at is not null from public.reservations where id = pg_temp.k(p_key);
$$;
create function pg_temp.qerased(p_key text) returns boolean language sql as $$
  select erased_at is not null from public.queue_entries where id = pg_temp.k(p_key);
$$;
create function pg_temp.redacted(p_key text) returns boolean language sql as $$
  select redacted_at is not null from public.notifications where id = pg_temp.k(p_key);
$$;

-- ================================================================== grants
select is((select count(*)::int from (values ('private.erase_guest_data()'), ('private.prune_expired_data()'), ('private.initials(text)'),
  ('private.erase_reservations(uuid[], timestamptz)'), ('private.redact_notifications(timestamptz, timestamptz, uuid)')) f(sig)
  where has_function_privilege('anon', f.sig, 'execute') or has_function_privilege('authenticated', f.sig, 'execute')
     or has_function_privilege('service_role', f.sig, 'execute')), 0, 'grants: no client role or service_role can execute the jobs or their helpers');
select is(has_function_privilege('public', 'private.erase_guest_data()', 'execute'), false, 'grants: public cannot execute erase_guest_data');
select is(has_function_privilege('anon', 'public.reservation_erase_guest(uuid,uuid)', 'execute'), false, 'grants: anon cannot erase a guest');
select is(has_function_privilege('authenticated', 'public.reservation_erase_guest(uuid,uuid)', 'execute'), true, 'grants: authenticated can call reservation_erase_guest (the role check is inside)');
select is(has_function_privilege('service_role', 'public.reservation_erase_guest(uuid,uuid)', 'execute'), false, 'grants: service_role cannot');
select is(has_function_privilege('anon', 'private.notifications_guard()', 'execute') or has_function_privilege('authenticated', 'private.reservations_erased_guard()', 'execute')
  or has_function_privilege('authenticated', 'private.queue_entries_erased_guard()', 'execute'), false, 'grants: the guard triggers are not executable by clients');

-- ================================================================== initials (AC 3)
select is(private.initials('Ana Maria Pop'), 'A. M.', 'initials: three words keep two');
select is(private.initials('ion'), 'I.', 'initials: one lower-case word');
select is(private.initials('Élodie'), 'É.', 'initials: a character, not a byte (É)');
select is(private.initials('élodie dupont'), 'É. D.', 'initials: a lower-case é is upper-cased');
select is(private.initials('2 friends'), '2. F.', 'initials: a non-letter first character is kept');
select is(private.initials('  Ana   Pop  '), 'A. P.', 'initials: extra spaces and tabs are ignored');
select is(private.initials(E'Ana\tPop'), 'A. P.', 'initials: a tab separates words');
select is(private.initials('Ana'), 'A.', 'initials: one word');
select is(private.initials('李 雷'), '李. 雷.', 'initials: a multi-byte character is one character');
select is(private.initials(''), '?', 'initials: an empty name still gives a valid value');
select is(private.initials(null), '?', 'initials: null too');
select ok(length(private.initials(repeat('Abcdefghij ', 6))) between 1 and 30 and private.initials(repeat('Abcdefghij ', 6)) = 'A. A.', 'initials: a 60-character name meets both name checks (1-60 and 1-30)');

-- ================================================================== closed_at: the five definers (AC 2)
-- A staff-created booking to cancel, a request to decline, a past booking for the no-show, one to seat, one for the guest.
select pg_temp.res('d_cancel', 'booked', interval '-3 days');
select pg_temp.res('d_decline', 'requested', interval '-3 days');
select pg_temp.res('d_noshow', 'booked', interval '1 hour');
select pg_temp.res('d_arrived', 'booked', interval '-1 day');
select pg_temp.res('d_guest', 'booked', interval '-2 days', null, 'Guest Canceller', 'aaaaaaaa00000000aaaaaaaa00000029');
select is((select count(*)::int from public.reservations where closed_at is not null and id in (select pg_temp.k(k) from (values ('d_cancel'), ('d_decline'), ('d_noshow'), ('d_arrived'), ('d_guest')) x(k))), 0, 'closed_at: open bookings have none');

select pg_temp.act_auth('00000000-0000-0000-0029-0000000000a2');
select is(pg_temp.err(format($$select public.reservation_cancel('a0000000-0000-0000-0029-000000000001', %L, 'Ana Pop called, can''t come')$$, pg_temp.k('d_cancel'))), 'ok', 'cancel: a manager cancels with a reason');
select is(pg_temp.err(format($$select public.reservation_decline('a0000000-0000-0000-0029-000000000001', %L, 'Zorica Vasilescu has a bad history')$$, pg_temp.k('d_decline'))), 'ok', 'decline: a manager declines');
select is(pg_temp.err(format($$select public.reservation_no_show('a0000000-0000-0000-0029-000000000001', %L)$$, pg_temp.k('d_noshow'))), 'ok', 'no-show: from 15 minutes after the start');
select is(pg_temp.err(format($$select public.reservation_arrived('a0000000-0000-0000-0029-000000000001', %L)$$, pg_temp.k('d_arrived'))), 'ok', 'arrived: seats the party');
select pg_temp.act_service();
select is(public.reservation_cancel_guest('er-a', 'aaaaaaaa00000000aaaaaaaa00000029'), 'cancelled', 'cancel by the guest from the link');
select pg_temp.act_pg();
select is((select count(*)::int from public.reservations where closed_at = now() and id in (select pg_temp.k(k) from (values ('d_cancel'), ('d_decline'), ('d_noshow'), ('d_arrived'), ('d_guest')) x(k))), 5,
  'closed_at: each of the five definers set it (reservation_cancel, _decline, _no_show, _arrived, _cancel_guest)');
select is((select status from public.reservations where id = pg_temp.k('d_arrived')), 'seated', 'closed_at: arrived is seated');
-- a repeated call does not move it (the second cancel returns before the update)
select pg_temp.act_auth('00000000-0000-0000-0029-0000000000a2');
select is(pg_temp.err(format($$select public.reservation_cancel('a0000000-0000-0000-0029-000000000001', %L, 'again')$$, pg_temp.k('d_cancel'))), 'ok', 'cancel again: idempotent');
select pg_temp.act_pg();
select is((select count(*)::int from public.reservation_events where reservation_id = pg_temp.k('d_cancel') and action = 'cancelled'), 1, 'cancel again: no second event');

-- backfill: a COPY of the statement of migration 20270114000000 (keep the two in sync) on rows with events (and one without)
select pg_temp.res('bf_two', 'cancelled', interval '0 hours');
select pg_temp.res('bf_none', 'declined', interval '0 hours');
insert into public.reservation_events (tenant_id, reservation_id, actor, action, at) values
  ('a0000000-0000-0000-0029-000000000001', pg_temp.k('bf_two'), 'guest', 'created', now() - interval '10 days'),
  ('a0000000-0000-0000-0029-000000000001', pg_temp.k('bf_two'), 'guest', 'cancelled', now() - interval '5 days'),
  ('a0000000-0000-0000-0029-000000000001', pg_temp.k('bf_two'), '00000000-0000-0000-0029-0000000000a2', 'cancelled', now() - interval '4 days');
update public.reservations r
set closed_at = coalesce(
  (select max(e.at) from public.reservation_events e
   where e.tenant_id = r.tenant_id and e.reservation_id = r.id and e.action in ('cancelled', 'declined', 'no_show', 'arrived')),
  r.updated_at)
where r.id in (pg_temp.k('bf_two'), pg_temp.k('bf_none'));
select is((select closed_at from public.reservations where id = pg_temp.k('bf_two')), now() - interval '4 days', 'backfill: the last final event');
select is((select closed_at is not null from public.reservations where id = pg_temp.k('bf_none')), true, 'backfill: a row with no event falls back to updated_at');
select throws_ok($$update public.reservations set closed_at = now() where status = 'booked' and id = (select id from public.reservations where status = 'booked' limit 1)$$, '23514', null, 'closed_at needs a final status');

-- ================================================================== timing (AC 2)
-- Bookings: the end is closed_at when set, else ends_at. 24 hours old: erased; 22 hours: kept; 23 hours: erased (at least 23).
select pg_temp.res('seat24', 'seated', interval '1 hour', now() - interval '24 hours');
select pg_temp.res('seat22', 'seated', interval '1 hour', now() - interval '22 hours');
select pg_temp.res('seat23', 'seated', interval '1 hour', now() - interval '23 hours');
select pg_temp.res('seat23m', 'seated', interval '1 hour', now() - interval '22 hours 59 minutes');
select pg_temp.res('can24', 'cancelled', interval '-30 days', now() - interval '24 hours');
select pg_temp.res('can22', 'cancelled', interval '-30 days', now() - interval '22 hours');
select pg_temp.res('can_upd', 'cancelled', interval '-30 days', now() - interval '24 hours');
select pg_temp.res('can_upd22', 'cancelled', interval '-30 days', now() - interval '22 hours');
select pg_temp.res('nos24', 'no_show', interval '30 hours', now() - interval '24 hours');
select pg_temp.res('dec24', 'declined', interval '-5 days', now() - interval '24 hours');
select pg_temp.res('bk24', 'booked', interval '24 hours');
select pg_temp.res('bk22', 'booked', interval '22 hours');
select pg_temp.res('rq24', 'requested', interval '24 hours');
select pg_temp.res('rq22', 'requested', interval '22 hours');
select pg_temp.res('bk_future', 'booked', interval '-2 days');
select pg_temp.res('rq_future', 'requested', interval '-2 days');
-- a later write moves updated_at to now(): the erasure never reads it
update public.reservations set party = 3 where id in (pg_temp.k('can_upd'), pg_temp.k('can_upd22'));
select is((select updated_at from public.reservations where id = pg_temp.k('can_upd')), now(), 'setup: updated_at moved by a later write');
-- queue entries
select pg_temp.qe('qs24', 'seated', now() - interval '24 hours', now() + interval '1 hour');
select pg_temp.qe('qs22', 'seated', now() - interval '22 hours', now() + interval '1 hour');
select pg_temp.qe('ql24', 'left', now() - interval '24 hours', now() + interval '1 hour');
select pg_temp.qe('qn24', 'no_show', now() - interval '24 hours', now() + interval '1 hour');
select pg_temp.qe('qx24', 'expired', now() - interval '24 hours', now() - interval '24 hours');
select pg_temp.qe('qw24', 'waiting', null, now() - interval '24 hours');
select pg_temp.qe('qw22', 'waiting', null, now() - interval '22 hours');
select pg_temp.qe('qc24', 'called', null, now() - interval '24 hours');
select pg_temp.qe('qw_live', 'waiting', null, now() + interval '2 hours');
-- another tenant's rows are erased too (the job runs for every tenant)
insert into public.queue_entries (id, tenant_id, name, party, phone, source, status, position, joined_at, closed_at, expires_at)
values ('b0000000-0000-0000-0029-0000000000e1', 'b0000000-0000-0000-0029-000000000002', 'Bea Bogdan', 2, '+40721000888', 'online', 'left', 1,
        now() - interval '30 hours', now() - interval '25 hours', now() - interval '20 hours');
-- a demo-style entry: expires_at already the earlier of the service end and joined_at + 30 minutes
insert into public.queue_entries (id, tenant_id, name, party, phone, source, status, position, joined_at, expires_at)
values ('b0000000-0000-0000-0029-0000000000e2', 'b0000000-0000-0000-0029-000000000002', 'Demo Dan', 2, null, 'online', 'waiting', 2,
        now() - interval '25 hours', now() - interval '24 hours 30 minutes');

select is(private.erase_guest_data(), '{"reservations": 9, "queue_entries": 8, "notifications": 0}'::jsonb, 'the run: counts of what was erased');
select is((select array_agg(k order by k) from (values ('seat24'), ('seat23'), ('can24'), ('can_upd'), ('nos24'), ('dec24'), ('bk24'), ('rq24')) x(k) where pg_temp.erased(k)),
  (select array_agg(k order by k) from (values ('seat24'), ('seat23'), ('can24'), ('can_upd'), ('nos24'), ('dec24'), ('bk24'), ('rq24')) x(k)), 'timing: bookings 23 hours old or more are erased');
select ok(pg_temp.erased('seat24'), 'timing: a seated booking 24 hours after closed_at is erased');
select ok(not pg_temp.erased('seat22'), 'timing: a seated booking 22 hours after closed_at is kept');
select ok(pg_temp.erased('seat23'), 'timing: exactly 23 hours is erased');
select ok(not pg_temp.erased('seat23m'), 'timing: 22 hours 59 minutes is kept');
select ok(pg_temp.erased('seat24') and (select ends_at > now() - interval '2 hours' from public.reservations where id = pg_temp.k('seat24')), 'timing: closed_at governs, not ends_at (the booking ended 1 hour ago)');
select ok(pg_temp.erased('can24'), 'timing: a cancelled booking for next month is erased 24 hours after the cancel');
select ok(not pg_temp.erased('can22'), 'timing: and kept at 22 hours');
select ok(pg_temp.erased('can_upd') and not pg_temp.erased('can_upd22'), 'timing: a later write (updated_at = now) changes nothing: closed_at decides');
select ok(pg_temp.erased('nos24'), 'timing: a no-show is erased');
select ok(pg_temp.erased('dec24'), 'timing: a declined booking is erased');
select ok(pg_temp.erased('bk24') and pg_temp.erased('rq24'), 'timing: an unclosed booked or requested booking is erased 24 hours after ends_at');
select ok(not pg_temp.erased('bk22') and not pg_temp.erased('rq22'), 'timing: and kept at 22 hours');
select ok(not pg_temp.erased('bk_future') and not pg_temp.erased('rq_future'), 'timing: a future booking is untouched');
select ok(not exists (select 1 from public.reservations where id in (pg_temp.k('d_cancel'), pg_temp.k('d_decline'), pg_temp.k('d_noshow'), pg_temp.k('d_arrived')) and erased_at is not null),
  'timing: bookings the definers closed just now are untouched');
select ok(pg_temp.qerased('qs24') and pg_temp.qerased('ql24') and pg_temp.qerased('qn24') and pg_temp.qerased('qx24'), 'timing: a closed entry 24 hours after closed_at is erased (seated, left, no_show, expired)');
select ok(not pg_temp.qerased('qs22'), 'timing: a closed entry at 22 hours is kept');
select ok(pg_temp.qerased('qw24') and pg_temp.qerased('qc24'), 'timing: a lazily expired waiting or called entry 24 hours after expires_at is erased');
select ok(not pg_temp.qerased('qw22'), 'timing: and kept at 22 hours');
select ok(not pg_temp.qerased('qw_live'), 'timing: a waiting entry is untouched');
select ok((select erased_at is not null from public.queue_entries where id = 'b0000000-0000-0000-0029-0000000000e1'), 'timing: another tenant''s closed entry is erased (every tenant)');
select ok((select erased_at is not null from public.queue_entries where id = 'b0000000-0000-0000-0029-0000000000e2'), 'timing: a demo-style entry (30-minute rule) is erased 23 hours after its expires_at');

-- ================================================================== no personal data left (AC 1)
select is((select (name, phone, email, note, erased_at is not null)::text from public.reservations where id = pg_temp.k('seat24')), '("Z. V.",,,,t)', 'erased booking: initials, no phone, email or note');
select is((select (name, phone, erased_at is not null)::text from public.queue_entries where id = pg_temp.k('qs24')), '("I. P.",,t)', 'erased entry: initials, no phone');
select is((select count(*)::int from public.queue_entry_secrets where entry_id in (pg_temp.k('qs24'), pg_temp.k('qw24'), pg_temp.k('qc24'), pg_temp.k('ql24')) and push_subscription is not null), 0, 'erased entry: the push subscription is null');
select is((select count(*)::int from public.queue_entry_secrets where entry_id in (pg_temp.k('qs24'), pg_temp.k('qw24')) and octet_length(access_token_hash) = 32), 2, 'erased entry: the token hash stays (the link can say the visit ended)');
select is((select push_subscription is not null from public.queue_entry_secrets where entry_id = pg_temp.k('qs22')), true, 'a kept entry keeps its subscription');
select is((select count(*)::int from public.reservations r where erased_at is not null and tenant_id = 'a0000000-0000-0000-0029-000000000001'
  and (row_to_json(r)::text ~* '(zorica|vasilescu|722123456|example\.com|nuts)')), 0, 'no personal data: nothing of the booking is left in the erased row''s JSON');
select is((select count(*)::int from public.queue_entries q where erased_at is not null and (row_to_json(q)::text ~* '(popescu|\+40721|"ion")')), 0, 'no personal data: nothing of the entry is left in the erased row''s JSON');
select is((select (time_ok, party, status, source, tbl)::text from (select (starts_at is not null) as time_ok, party, status, source, (table_id is not null) as tbl from public.reservations where id = pg_temp.k('seat24')) x), '(t,2,seated,staff,t)', 'what stays: time, party, status, source and table');

-- ================================================================== a reason that names the guest, and the outbox of an erased booking
select pg_temp.res('reason', 'booked', interval '-3 days', null, 'Ana Pop');
select pg_temp.act_auth('00000000-0000-0000-0029-0000000000a2');
select public.reservation_cancel('a0000000-0000-0000-0029-000000000001', pg_temp.k('reason'), 'Ana Pop called, can''t come');
select pg_temp.act_pg();
-- a changed event with only times, and one with a time and a reason, to show that only the reason goes
insert into public.reservation_events (tenant_id, reservation_id, actor, action, details) values
  ('a0000000-0000-0000-0029-000000000001', pg_temp.k('reason'), '00000000-0000-0000-0029-0000000000a2', 'changed',
   jsonb_build_object('from_starts_at', now(), 'to_starts_at', now() + interval '1 hour', 'reason', 'Ana asked'));
select is((select details from public.reservation_events where reservation_id = pg_temp.k('reason') and action = 'cancelled'), '{"reason": "Ana Pop called, can''t come"}'::jsonb, 'reason: the cancel event holds the staff''s text before erasure');
select is((select count(*)::int from public.notifications where reservation_id = pg_temp.k('reason') and params::text like '%Ana Pop%'), 1, 'reason: and so does the queued message');
update public.reservations set closed_at = now() - interval '24 hours' where id = pg_temp.k('reason');
-- the outbox of that booking: queued (the cancel message above), sent, sending
select pg_temp.ntf('n_sent', pg_temp.k('reason'), 'sent', interval '1 hour');
select pg_temp.ntf('n_sending', pg_temp.k('reason'), 'sending', interval '1 hour');
-- outbox rows of bookings that are NOT erased: by age and state
select pg_temp.ntf('o_sent24', pg_temp.k('bk_future'), 'sent', interval '24 hours');
select pg_temp.ntf('o_sent22', pg_temp.k('bk_future'), 'sent', interval '22 hours');
select pg_temp.ntf('o_fail24', pg_temp.k('bk_future'), 'failed', interval '24 hours');
select pg_temp.ntf('o_held24', pg_temp.k('bk_future'), 'held', interval '24 hours');
select pg_temp.ntf('o_held22', pg_temp.k('bk_future'), 'held', interval '22 hours');
select pg_temp.ntf('o_queued24', pg_temp.k('bk_future'), 'queued', interval '24 hours');
select pg_temp.ntf('o_sending24', pg_temp.k('bk_future'), 'sending', interval '24 hours');
select pg_temp.ntf('o_sent24b', pg_temp.k('rq_future'), 'sent', interval '23 hours');
-- a push row of an erased queue entry
insert into public.notifications (id, tenant_id, queue_entry_id, channel, recipient, template, status)
values ('a0000000-0000-0000-0029-0000000000f1', 'a0000000-0000-0000-0029-000000000001', pg_temp.k('qs24'), 'push', 'push', 'queue_called', 'queued');
-- and one of the entry that is kept
insert into public.notifications (id, tenant_id, queue_entry_id, channel, recipient, template, status)
values ('a0000000-0000-0000-0029-0000000000f2', 'a0000000-0000-0000-0029-000000000001', pg_temp.k('qs22'), 'push', 'push', 'queue_called', 'queued');

select is(private.erase_guest_data(), '{"reservations": 1, "queue_entries": 0, "notifications": 8}'::jsonb, 'the next run: the booking with the reason, and the outbox rows');
select is((select details from public.reservation_events where reservation_id = pg_temp.k('reason') and action = 'cancelled'), '{"reason_erased": true}'::jsonb, 'reason: the cancel event''s details are {"reason_erased": true}');
select is((select details from public.reservation_events where reservation_id = pg_temp.k('reason') and action = 'changed'), (select jsonb_build_object('from_starts_at', d -> 'from_starts_at', 'to_starts_at', d -> 'to_starts_at', 'reason_erased', true) from (select details d from public.reservation_events where reservation_id = pg_temp.k('reason') and action = 'changed') x),
  'reason: the other details of an event stay');
select is((select count(*)::int from public.reservation_events e where e.reservation_id = pg_temp.k('reason') and e.details::text ~* 'ana'), 0, 'reason: the guest''s name is in no event');
select is((select count(*)::int from public.notifications n where n.reservation_id = pg_temp.k('reason') and n.redacted_at is not null and row_to_json(n)::text ~* '(ana|pop|example\.com|vasilescu)'), 0, 'reason: nor in any redacted notification');
select is((select (n.status, n.last_error, n.recipient is null, n.params, n.redacted_at is not null)::text
           from public.notifications n where n.reservation_id = pg_temp.k('reason') and n.template = 'reservation_cancelled' and n.status = 'failed'), '(failed,erased,t,{},t)',
  'outbox: a queued message of an erased booking ends failed with last_error erased, and cleared');
select ok(pg_temp.redacted('n_sent'), 'outbox: a sent message of an erased booking is redacted in the same run');
select ok(not pg_temp.redacted('n_sending'), 'outbox: a sending message is left alone');
select is((select status from public.notifications where id = pg_temp.k('n_sending')), 'sending', 'outbox: and still sending');
select ok(pg_temp.redacted('o_sent24') and pg_temp.redacted('o_fail24') and pg_temp.redacted('o_held24') and pg_temp.redacted('o_sent24b'), 'outbox: sent, failed and held messages 23+ hours old are redacted, even when their booking has not ended');
select ok(not pg_temp.redacted('o_sent22') and not pg_temp.redacted('o_held22'), 'outbox: at 22 hours they are kept');
select ok(not pg_temp.redacted('o_queued24'), 'outbox: a queued message of a booking that has not ended is not redacted');
select ok(pg_temp.redacted('o_sending24') and (select status from public.notifications where id = pg_temp.k('o_sending24')) = 'failed', 'outbox: a sending message 24 hours old is abandoned (deliver died): failed and redacted, whatever its booking');
select is((select status from public.notifications where id = pg_temp.k('o_queued24')), 'queued', 'outbox: the queued one is still queued');
select is((select (status, last_error, recipient is null, redacted_at is not null)::text from public.notifications where id = 'a0000000-0000-0000-0029-0000000000f1'), '(failed,erased,t,t)', 'outbox: a queued push row of an erased entry is failed and redacted');
select is((select redacted_at is null from public.notifications where id = 'a0000000-0000-0000-0029-0000000000f2'), true, 'outbox: a push row of a kept entry is not');
-- deliver finishes the sending row; the next run redacts it
update public.notifications set status = 'sent', sent_at = now() where id = pg_temp.k('n_sending');
select is(private.erase_guest_data(), '{"reservations": 0, "queue_entries": 0, "notifications": 1}'::jsonb, 'outbox: a sending message is redacted by the next run');
select is(private.erase_guest_data(), '{"reservations": 0, "queue_entries": 0, "notifications": 0}'::jsonb, 'runs: the second run erases nothing (count 0)');
select is((select count(*)::int from public.notifications n where n.reservation_id = pg_temp.k('reason') and row_to_json(n)::text ~* '(ana|pop|example\.com|vasilescu)'), 0, 'reason: once the sending one is done, the guest''s name is in no notification at all');

-- a sending row 24 hours old is abandoned (deliver died after its claim): failed, erased, redacted
select pg_temp.res('ab', 'cancelled', interval '-1 day', now() - interval '25 hours');
select pg_temp.ntf('ab_n', pg_temp.k('ab'), 'sending', interval '24 hours');
select pg_temp.ntf('ab_fresh', pg_temp.k('bk_future'), 'sending', interval '1 hour');
select private.erase_guest_data();
select is((select (status, last_error, recipient is null, redacted_at is not null)::text from public.notifications where id = pg_temp.k('ab_n')), '(failed,erased,t,t)', 'outbox: a sending row 24 hours old is abandoned, failed with erased and redacted');
select ok(not pg_temp.redacted('ab_fresh'), 'outbox: a fresh sending row is still left alone');
-- a queue removal reason that names the guest (queue_remove free text), and a queue message carrying it
select pg_temp.qe('qrem', 'removed', now() - interval '24 hours', now() + interval '1 hour', 'Dorin Marinescu');
insert into public.queue_events (tenant_id, entry_id, actor, action, details) values
  ('a0000000-0000-0000-0029-000000000001', pg_temp.k('qrem'), '00000000-0000-0000-0029-0000000000a2', 'removed', '{"reason": "Dorin Marinescu was rude"}'),
  ('a0000000-0000-0000-0029-000000000001', pg_temp.k('qrem'), '00000000-0000-0000-0029-0000000000a2', 'moved', '{"direction": "up", "reason": "Dorin asked"}');
insert into public.notifications (tenant_id, queue_entry_id, channel, recipient, template, params, status, sent_at)
values ('a0000000-0000-0000-0029-000000000001', pg_temp.k('qrem'), 'push', 'push', 'queue_called', '{"reason": "Dorin Marinescu"}', 'sent', now());
select private.erase_guest_data();
select is((select details from public.queue_events where entry_id = pg_temp.k('qrem') and action = 'removed'), '{"reason_erased": true}'::jsonb, 'queue reason: the removal reason naming the guest is replaced by {"reason_erased": true}');
select is((select details from public.queue_events where entry_id = pg_temp.k('qrem') and action = 'moved'), '{"direction": "up", "reason_erased": true}'::jsonb, 'queue reason: the other details of an event stay');
select is((select count(*)::int from public.queue_events e where e.entry_id = pg_temp.k('qrem') and e.details::text ~* '(dorin|marinescu)'), 0, 'queue reason: the guest''s name is in no queue event');
select is((select count(*)::int from public.notifications n where n.queue_entry_id = pg_temp.k('qrem') and (row_to_json(n)::text ~* '(dorin|marinescu)' or n.redacted_at is null or n.params <> '{}')), 0, 'queue reason: the queue message is redacted, its params (and any reason) cleared');
select is((select count(*)::int from public.queue_events e where e.entry_id = pg_temp.k('qs22') and e.details ? 'reason_erased'), 0, 'queue reason: a kept entry''s events are untouched');
-- skip locked: pgTAP has one session, so this only proves the clause is present; the behaviour is the Postgres contract of the clause
select ok((select pg_get_functiondef('private.redact_notifications(timestamptz,timestamptz,uuid)'::regprocedure) ~ 'for update skip locked'), 'outbox: the job takes its rows for update skip locked');
select ok((select pg_get_functiondef('private.erase_guest_data()'::regprocedure) ~ 'for update skip locked'), 'runs: and the bookings and entries too');

-- ================================================================== maintenance_runs
select is((select count(*)::int from private.maintenance_runs where job = 'erase_guest_data'), 6, 'runs: each run wrote one maintenance_runs row');
select is((select count(*)::int from private.maintenance_runs, jsonb_each(counts) e where job = 'erase_guest_data' and jsonb_typeof(e.value) <> 'number'), 0, 'runs: the counts hold numbers only');
select is((select array_agg(distinct e.key order by e.key) from private.maintenance_runs, jsonb_each(counts) e where job = 'erase_guest_data'), array['notifications', 'queue_entries', 'reservations'], 'runs: and only those three keys (no ids, names or tenants)');
select is((select count(*)::int from private.maintenance_runs where finished_at < started_at), 0, 'runs: finished_at is not before started_at');

-- ================================================================== guard triggers (AC 7)
select is(split_part(pg_temp.err(format($$update public.reservations set erased_at = null where id = %L$$, pg_temp.k('seat24'))), '|', 1), '23514', 'guard: erased_at cannot be cleared on a booking');
select is(split_part(pg_temp.err(format($$update public.reservations set name = 'Zorica Vasilescu' where id = %L$$, pg_temp.k('seat24'))), '|', 1), '23514', 'guard: nor the name changed');
select is(split_part(pg_temp.err(format($$update public.reservations set phone = '+40722123456' where id = %L$$, pg_temp.k('seat24'))), '|', 1), '23514', 'guard: nor the phone');
select is(split_part(pg_temp.err(format($$update public.reservations set email = 'a@b.co' where id = %L$$, pg_temp.k('seat24'))), '|', 1), '23514', 'guard: nor the email');
select is(split_part(pg_temp.err(format($$update public.reservations set note = 'hi' where id = %L$$, pg_temp.k('seat24'))), '|', 1), '23514', 'guard: nor the note');
select is(pg_temp.err(format($$update public.reservations set party = 4 where id = %L$$, pg_temp.k('seat24'))), 'ok', 'guard: another field of an erased booking can change');
select is(split_part(pg_temp.err(format($$update public.queue_entries set erased_at = null where id = %L$$, pg_temp.k('qs24'))), '|', 1), '23514', 'guard: erased_at cannot be cleared on a queue entry');
select is(split_part(pg_temp.err(format($$update public.queue_entries set name = 'Ion Popescu' where id = %L$$, pg_temp.k('qs24'))), '|', 1), '23514', 'guard: nor the entry name changed');
select is(split_part(pg_temp.err(format($$update public.queue_entries set phone = '+40721000999' where id = %L$$, pg_temp.k('qs24'))), '|', 1), '23514', 'guard: nor the phone');
select is(pg_temp.err(format($$update public.queue_entries set party = 4 where id = %L$$, pg_temp.k('qs24'))), 'ok', 'guard: another field of an erased entry can change');
select is(split_part(pg_temp.err(format($$update public.notifications set redacted_at = null where id = %L$$, pg_temp.k('n_sent'))), '|', 1), '23514', 'guard: redacted_at cannot be cleared');
select is(split_part(pg_temp.err(format($$update public.notifications set recipient = 'zorica.vasilescu@example.com' where id = %L$$, pg_temp.k('n_sent'))), '|', 1), '23514', 'guard: nor the recipient written back');
select is(split_part(pg_temp.err(format($$update public.notifications set params = '{"reason": "x"}' where id = %L$$, pg_temp.k('n_sent'))), '|', 1), '23514', 'guard: nor the params');
select is(split_part(pg_temp.err(format($$update public.notifications set status = 'queued' where id = (select id from public.notifications where status = 'failed' and last_error = 'erased' limit 1)$$)), '|', 1), '23514', 'guard: a redacted message never goes back to queued');
select is(split_part(pg_temp.err(format($$update public.notifications set status = 'sending' where id = (select id from public.notifications where status = 'failed' and last_error = 'erased' limit 1)$$)), '|', 1), '23514', 'guard: nor is claimed');
-- the relaxed checks hold only for erased rows
select is(split_part(pg_temp.err($$insert into public.reservations (tenant_id, starts_at, ends_at, party, name, phone, email, status, source, manage_token_hash)
  values ('a0000000-0000-0000-0029-000000000001', now(), now() + interval '2 hours', 2, 'No Phone', null, 'x@y.co', 'requested', 'staff', extensions.digest('t1', 'sha256'))$$), '|', 1), '23514', 'checks: a live booking still needs a phone');
select is(split_part(pg_temp.err($$insert into public.reservations (tenant_id, starts_at, ends_at, party, name, phone, email, notify_channel, status, source, manage_token_hash)
  values ('a0000000-0000-0000-0029-000000000001', now(), now() + interval '2 hours', 2, 'No Mail', '+40722123450', null, 'email', 'requested', 'staff', extensions.digest('t2', 'sha256'))$$), '|', 1), '23514', 'checks: a live email-channel booking still needs an email');
select is(split_part(pg_temp.err($$insert into public.notifications (tenant_id, reservation_id, channel, recipient, template) values ('a0000000-0000-0000-0029-000000000001', (select id from public.reservations limit 1), 'email', null, 'reservation_confirmed')$$), '|', 1), '23514', 'checks: a live notification still needs a recipient');
select is(split_part(pg_temp.err($$update public.reservations set erased_at = now() where id = (select id from public.reservations where erased_at is null and status = 'requested' limit 1)$$), '|', 1), '23514', 'checks: an erased row must be clear (erased_at without clearing the fields is refused)');

-- ================================================================== guest lookups (AC 5)
select pg_temp.res('lk_live', 'booked', interval '-1 day', null, 'Live Guest', 'bbbbbbbb00000000bbbbbbbb00000029');
select pg_temp.res('lk_old', 'booked', interval '26 hours', null, 'Old Guest', 'cccccccc00000000cccccccc00000029');
select pg_temp.qe('lq_live', 'waiting', null, now() + interval '2 hours', 'Liv Guest', 'dddddddd00000000dddddddd00000029');
select pg_temp.qe('lq_old', 'left', now() - interval '25 hours', now() + interval '1 hour', 'Old Q', 'eeeeeeee00000000eeeeeeee00000029');
select private.erase_guest_data();
select pg_temp.act_anon();
select is((select (first_name, status, restaurant_name, restaurant_phone)::text from public.reservation_lookup('er-a', 'bbbbbbbb00000000bbbbbbbb00000029')), '(Live,booked,"Erase A","+40 21 555 0029")', 'lookup: a live booking shows its first name and status');
select is((select (first_name, status, restaurant_name, restaurant_phone)::text from public.reservation_lookup('er-a', 'cccccccc00000000cccccccc00000029')), '(,ended,"Erase A","+40 21 555 0029")', 'lookup: an erased booking is ended, with no name, and the restaurant''s name and phone');
select is((select (status, name, party)::text from public.queue_live('er-a', 'dddddddd00000000dddddddd00000029')), '(waiting,"Liv Guest",3)', 'queue_live: a live entry is as before');
select is((select (status, queue_position, groups_ahead, name, table_label, restaurant_name)::text from public.queue_live('er-a', 'eeeeeeee00000000eeeeeeee00000029')), '(ended,,,,,"Erase A")', 'queue_live: an erased entry is ended, with no name, position or table');
select pg_temp.act_pg();

-- ================================================================== Erase now (AC 6)
select pg_temp.res('en_can', 'booked', interval '-5 days', null, 'Mara Ionescu');
select pg_temp.res('en_can2', 'requested', interval '-5 days', null, 'Mara Ionescu');
select pg_temp.res('en_past', 'booked', interval '3 hours', null, 'Past Guest');
select pg_temp.res('en_seat', 'seated', interval '-1 hour', now() - interval '1 hour', 'Seated Guest');
select pg_temp.res('en_fut', 'booked', interval '-5 days', null, 'Future Guest');
select pg_temp.act_auth('00000000-0000-0000-0029-0000000000a1');
select public.reservation_cancel('a0000000-0000-0000-0029-000000000001', pg_temp.k('en_can'), 'Mara Ionescu is ill');
select pg_temp.act_pg();
select pg_temp.ntf('en_n1', pg_temp.k('en_can'), 'sent', interval '1 hour');
select pg_temp.ntf('en_n2', pg_temp.k('en_can'), 'sending', interval '1 hour');
select pg_temp.ntf('en_n3', pg_temp.k('en_fut'), 'sent', interval '1 hour');

select pg_temp.act_auth('00000000-0000-0000-0029-0000000000a4');
select is(split_part(pg_temp.err(format($$select public.reservation_erase_guest('a0000000-0000-0000-0029-000000000001', %L)$$, pg_temp.k('en_can'))), '|', 1), '42501', 'erase now: a waiter is refused (42501)');
select pg_temp.act_auth('00000000-0000-0000-0029-0000000000a3');
select is(split_part(pg_temp.err(format($$select public.reservation_erase_guest('a0000000-0000-0000-0029-000000000001', %L)$$, pg_temp.k('en_can'))), '|', 1), '42501', 'erase now: a host is refused (42501)');
select pg_temp.act_auth('00000000-0000-0000-0029-0000000000b1');
select is(split_part(pg_temp.err(format($$select public.reservation_erase_guest('a0000000-0000-0000-0029-000000000001', %L)$$, pg_temp.k('en_can'))), '|', 1), '42501', 'erase now: tenant B''s owner on tenant A''s tenant id is refused (42501)');
select is(split_part(pg_temp.err(format($$select public.reservation_erase_guest('b0000000-0000-0000-0029-000000000002', %L)$$, pg_temp.k('en_can'))), '|', 1), 'RS001', 'erase now: tenant B''s own id with A''s booking is not found (RS001)');
select pg_temp.act_anon();
select is(split_part(pg_temp.err(format($$select public.reservation_erase_guest('a0000000-0000-0000-0029-000000000001', %L)$$, pg_temp.k('en_can'))), '|', 1), '42501', 'erase now: anon cannot call it');
select pg_temp.act_pg();
select is((select erased_at is null from public.reservations where id = pg_temp.k('en_can')), true, 'erase now: the refused calls erased nothing');

select pg_temp.act_auth('00000000-0000-0000-0029-0000000000a1');
select is(split_part(pg_temp.err(format($$select public.reservation_erase_guest('a0000000-0000-0000-0029-000000000001', %L)$$, pg_temp.k('en_fut'))), '|', 1), 'RS012', 'erase now: a booking that has not ended is refused (RS012)');
select is((split_part(pg_temp.err(format($$select public.reservation_erase_guest('a0000000-0000-0000-0029-000000000001', %L)$$, pg_temp.k('en_fut'))), '|', 3)), '', 'erase now: RS012 carries no detail');
select is(split_part(pg_temp.err(format($$select public.reservation_erase_guest('a0000000-0000-0000-0029-000000000001', %L)$$, pg_temp.k('en_seat'))), '|', 1), 'RS012', 'erase now: a seated booking still in progress is refused');
select is(pg_temp.err(format($$select public.reservation_erase_guest('a0000000-0000-0000-0029-000000000001', %L)$$, pg_temp.k('en_can'))), 'ok', 'erase now: an owner erases a cancelled booking');
select pg_temp.act_auth('00000000-0000-0000-0029-0000000000a2');
select is(pg_temp.err(format($$select public.reservation_erase_guest('a0000000-0000-0000-0029-000000000001', %L)$$, pg_temp.k('en_past'))), 'ok', 'erase now: a manager erases a booking whose end has passed');
select is(split_part(pg_temp.err(format($$select public.reservation_erase_guest('a0000000-0000-0000-0029-000000000001', %L)$$, pg_temp.k('en_can2'))), '|', 1), 'RS012', 'erase now: a pending request that has not ended is refused');
select pg_temp.act_pg();
select is((select (name, phone, email, note)::text from public.reservations where id = pg_temp.k('en_can')), '("M. I.",,,)', 'erase now: the booking is erased as by the job');
select is((select count(*)::int from public.reservation_events where reservation_id = pg_temp.k('en_can') and action = 'erased' and actor = '00000000-0000-0000-0029-0000000000a1' and details = '{}'), 1, 'erase now: one erased event, the member as actor, no details');
select is((select details from public.reservation_events where reservation_id = pg_temp.k('en_can') and action = 'cancelled'), '{"reason_erased": true}'::jsonb, 'erase now: the cancel reason is erased');
select is((select count(*)::int from public.notifications n where n.reservation_id = pg_temp.k('en_can') and n.redacted_at is not null), 2, 'erase now: the queued cancel message and the sent one are redacted (the sending one is not)');
select ok(not pg_temp.redacted('en_n2'), 'erase now: a sending message is left for the job');
select ok(not pg_temp.redacted('en_n3'), 'erase now: another booking''s messages are untouched');
select is((select (n.status, n.last_error)::text from public.notifications n where n.reservation_id = pg_temp.k('en_can') and n.template = 'reservation_cancelled' and n.redacted_at is not null and n.status = 'failed'), '(failed,erased)', 'erase now: the queued message is failed with erased first');
select is((select count(*)::int from realtime.messages where topic = 'tenant:a0000000-0000-0000-0029-000000000001:reservations' and payload ->> 'action' = 'erased' and payload ->> 'id' = pg_temp.k('en_can')::text), 1, 'erase now: one res_notify(erased) for the booking');
select is((select count(*)::int from realtime.messages where topic = 'tenant:a0000000-0000-0000-0029-000000000001:reservations' and payload ->> 'action' = 'erased' and (payload ?| array['name', 'phone', 'email', 'note', 'reason'])), 0, 'erase now: and the payload has no guest field');
select pg_temp.act_auth('00000000-0000-0000-0029-0000000000a1');
select is(pg_temp.err(format($$select public.reservation_erase_guest('a0000000-0000-0000-0029-000000000001', %L)$$, pg_temp.k('en_can'))), 'ok', 'erase now: a second call is idempotent');
select pg_temp.act_pg();
select is((select count(*)::int from public.reservation_events where reservation_id = pg_temp.k('en_can') and action = 'erased'), 1, 'erase now: and writes no second event');
-- the job leaves what Erase now did
select is((select (private.erase_guest_data() ->> 'reservations')::int), 0, 'erase now: the next job run finds nothing more to erase for it');

-- ================================================================== tenant isolation (RLS) on the new columns
select pg_temp.act_auth('00000000-0000-0000-0029-0000000000b1');
select is((select count(*)::int from public.reservations), 0, 'isolation: tenant B''s owner sees no booking of A (erased or not)');
select is((select count(*)::int from public.notifications where tenant_id = 'a0000000-0000-0000-0029-000000000001'), 0, 'isolation: nor any outbox row');
select is((select count(*)::int from public.queue_entries where tenant_id = 'a0000000-0000-0000-0029-000000000001'), 0, 'isolation: nor any queue entry');
select is((select count(*)::int from public.reservation_events where tenant_id = 'a0000000-0000-0000-0029-000000000001'), 0, 'isolation: nor any event');
select is(split_part(pg_temp.err($$update public.reservations set erased_at = null$$), '|', 1), '42501', 'isolation: a client cannot write erased_at (no update grant)');
select is(split_part(pg_temp.err($$update public.notifications set redacted_at = null$$), '|', 1), '42501', 'isolation: nor redacted_at');
select pg_temp.act_auth('00000000-0000-0000-0029-0000000000a2');
select cmp_ok((select count(*)::int from public.reservations where tenant_id = 'a0000000-0000-0000-0029-000000000001' and erased_at is not null), '>', 0, 'members: A''s manager reads erased_at of A''s bookings');
select cmp_ok((select count(*)::int from public.reservations where closed_at is not null), '>', 0, 'members: and closed_at');
select is((select count(*)::int from public.reservations where tenant_id = 'b0000000-0000-0000-0029-000000000002'), 0, 'members: and none of B''s');
select pg_temp.act_anon();
select is(split_part(pg_temp.err($$select erased_at from public.reservations$$), '|', 1), '42501', 'isolation: anon cannot read bookings');
select is(split_part(pg_temp.err($$select redacted_at from public.notifications$$), '|', 1), '42501', 'isolation: nor the outbox');
select is(split_part(pg_temp.err($$select private.erase_guest_data()$$), '|', 1), '42501', 'isolation: nor run the job (no schema usage)');
select pg_temp.act_pg();

select * from finish();
rollback;
