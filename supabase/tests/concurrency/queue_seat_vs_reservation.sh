#!/usr/bin/env bash
# Spec 005 AC 11 / plan U2: Seat (queue lock -> reservations lock -> order counter) against a concurrent
# reservation writer (reservations lock -> order counter) must serialise and never deadlock.
#
# pgTAP runs in one transaction, so it cannot hold two sessions; this script does. It commits a throwaway tenant,
# holds queue_seat open for 3 seconds in session 1, starts reservation_create and reservation_arrived in sessions
# 2 and 3, checks that they waited for session 1 and that all three finished, then deletes the tenant.
# Run by hand against the local stack:   supabase/tests/concurrency/queue_seat_vs_reservation.sh
# (PSQL can be set to another psql command line, for example in CI.)
set -euo pipefail
PSQL=${PSQL:-"docker exec -i supabase_db_horeca-manager psql -U postgres -v ON_ERROR_STOP=1 -X -q -t -A"}
T=c0c0c0c0-0000-0000-0016-000000000001
U=c0c0c0c0-0000-0000-0016-0000000000a1

$PSQL <<SQL
delete from public.queue_events where tenant_id = '$T';
delete from public.queue_entry_secrets where tenant_id = '$T';
delete from public.queue_entries where tenant_id = '$T';
delete from public.reservation_events where tenant_id = '$T';
delete from public.notifications where tenant_id = '$T';
delete from public.reservations where tenant_id = '$T';
delete from public.order_lines where tenant_id = '$T';
delete from public.orders where tenant_id = '$T';
delete from private.order_counters where tenant_id = '$T';
delete from public.tenants where id = '$T';
delete from auth.users where id = '$U';
insert into auth.users (id, instance_id, aud, role, email) values ('$U', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'conc@q.local');
insert into public.tenants (id, slug, name, plan_code, timezone) values ('$T', 'q-conc', 'Queue Conc', 'full', 'Europe/Bucharest');
insert into public.tenant_members (tenant_id, user_id, role) values ('$T', '$U', 'waiter');
insert into public.areas (id, tenant_id, name) values ('c0c0c0c0-0000-0000-0016-0000000000b1', '$T', 'Hall');
insert into public.dining_tables (id, tenant_id, area_id, label, seats) values
  ('c0c0c0c0-0000-0000-0016-0000000000d1', '$T', 'c0c0c0c0-0000-0000-0016-0000000000b1', 'C1', 4),
  ('c0c0c0c0-0000-0000-0016-0000000000d2', '$T', 'c0c0c0c0-0000-0000-0016-0000000000b1', 'C2', 4),
  ('c0c0c0c0-0000-0000-0016-0000000000d3', '$T', 'c0c0c0c0-0000-0000-0016-0000000000b1', 'C3', 4);
insert into public.opening_hours (tenant_id, weekday, opens_at, closes_at)
  select '$T', w, h.o, h.c from generate_series(0, 6) w, (values ('06:00'::time, '05:59'::time), ('05:00'::time, '06:30'::time)) h(o, c);
-- a booked reservation on C2 starting in the past, to be marked arrived (it takes the reservations lock then the counter)
insert into public.reservations (id, tenant_id, starts_at, ends_at, party, name, phone, email, notify_channel, status, table_id, source, manage_token_hash)
  values ('c0c0c0c0-0000-0000-0016-0000000000e1', '$T', now() + interval '10 minutes', now() + interval '130 minutes', 2, 'Conc', '+40722000077', 'c@example.com', 'email', 'booked',
          'c0c0c0c0-0000-0000-0016-0000000000d2', 'staff', extensions.digest('conc', 'sha256'));
-- queue_join is executable by the service role only (#255): join as the role the Server Action uses
set role service_role;
select 'queue entry ' || (select count(*) from public.queue_join('q-conc', 'Conc Guest', 2, null, null));
reset role;
SQL

AS_WAITER="set local role authenticated; select set_config('request.jwt.claims', '{\"sub\":\"$U\",\"role\":\"authenticated\"}', true);"
ENTRY=$($PSQL -c "select id from public.queue_entries where tenant_id = '$T' limit 1")
OUT=$(mktemp -d)

# session 1: Seat, then hold the transaction open
( $PSQL <<SQL > "$OUT/s1" 2>&1
begin; $AS_WAITER
select 's1 start ' || clock_timestamp();
select (public.queue_seat('$T', '$ENTRY', 'c0c0c0c0-0000-0000-0016-0000000000d1')).status;
select pg_sleep(3);
commit;
select 's1 end ' || clock_timestamp();
SQL
) &
sleep 1
# session 2: a reservation write (reservations lock)
( $PSQL <<SQL > "$OUT/s2" 2>&1
begin; $AS_WAITER
select 's2 start ' || clock_timestamp();
select (public.reservation_create('$T', (select s.starts_at from public.reservation_staff_availability('$T', (now() at time zone 'Europe/Bucharest')::date + 2, 2) s where s.available order by s.starts_at limit 1), 2, 'Conc Two', '0722 000 078', null, 'phone', null)).status;
commit;
select 's2 end ' || clock_timestamp();
SQL
) &
# session 3: Arrived (reservations lock, then the order counter)
( $PSQL <<SQL > "$OUT/s3" 2>&1
begin; $AS_WAITER
select 's3 start ' || clock_timestamp();
select (public.reservation_arrived('$T', 'c0c0c0c0-0000-0000-0016-0000000000e1')).status;
commit;
select 's3 end ' || clock_timestamp();
SQL
) &
wait
cat "$OUT"/s1 "$OUT"/s2 "$OUT"/s3

fail=0
grep -q "ERROR" "$OUT"/s1 "$OUT"/s2 "$OUT"/s3 && { echo "FAIL: an error (a deadlock would show here)"; fail=1; }
for s in s1 s2 s3; do grep -q "$s end" "$OUT/$s" || { echo "FAIL: $s did not finish"; fail=1; }; done
# s2 and s3 must have waited for s1's commit: they end after s1 ends (within the same second)
e1=$(grep 's1 end' "$OUT/s1" | sed 's/s1 end //'); e2=$(grep 's2 end' "$OUT/s2" | sed 's/s2 end //'); e3=$(grep 's3 end' "$OUT/s3" | sed 's/s3 end //')
$PSQL -c "select ('$e2'::timestamptz >= '$e1'::timestamptz - interval '10 milliseconds') and ('$e3'::timestamptz >= '$e1'::timestamptz - interval '10 milliseconds')" | grep -q t \
  || { echo "FAIL: the reservation writers did not wait for Seat"; fail=1; }

$PSQL <<SQL
delete from public.queue_events where tenant_id = '$T';
delete from public.queue_entry_secrets where tenant_id = '$T';
delete from public.queue_entries where tenant_id = '$T';
delete from public.reservation_events where tenant_id = '$T';
delete from public.notifications where tenant_id = '$T';
delete from public.reservations where tenant_id = '$T';
delete from public.order_lines where tenant_id = '$T';
delete from public.orders where tenant_id = '$T';
delete from private.order_counters where tenant_id = '$T';
delete from public.tenant_members where tenant_id = '$T';
delete from public.opening_hours where tenant_id = '$T';
delete from public.dining_tables where tenant_id = '$T';
delete from public.areas where tenant_id = '$T';
delete from public.tenants where id = '$T';
delete from auth.users where id = '$U';
SQL
rm -rf "$OUT"
[ "$fail" = 0 ] && echo "OK: Seat and the reservation writers serialised without a deadlock"
exit "$fail"
