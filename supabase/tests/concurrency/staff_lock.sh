#!/usr/bin/env bash
# Spec 006 AC 24 / plan U5: the per-tenant staff advisory lock.
#
# pgTAP runs in one transaction, so it cannot hold two sessions; this script does. It commits a throwaway Menu
# restaurant (max_staff 3) with an owner and a manager, then:
#   1. two owners-of-the-moment invite different people at once: session 1 invites and holds its transaction open
#      for 2 seconds, session 2 must WAIT for it and then be refused with PL002 (without the lock both would pass
#      the count and the restaurant would hold 4);
#   2. two owners remove each other at once: the second one must be refused, never leave no owner. It waits for the
#      first, then its gate runs again, finds its own membership gone and gets 42501 (MG007 is covered in pgTAP).
# Run by hand against the local stack:   supabase/tests/concurrency/staff_lock.sh
# (PSQL can be set to another psql command line, for example in CI.)
set -euo pipefail
PSQL=${PSQL:-"docker exec -i supabase_db_horeca-manager psql -U postgres -v ON_ERROR_STOP=1 -X -q -t -A"}
T=c0c0c0c0-0000-0000-0006-000000000001
O1=c0c0c0c0-0000-0000-0006-0000000000a1
O2=c0c0c0c0-0000-0000-0006-0000000000a2
M1=c0c0c0c0-0000-0000-0006-0000000000a3

cleanup() {
  $PSQL <<SQL
delete from private.admin_audit where tenant_id = '$T';
delete from public.tenant_invites where tenant_id = '$T';
delete from public.tenant_members where tenant_id = '$T';
delete from public.tenants where id = '$T';
delete from auth.users where id in ('$O1', '$O2', '$M1');
SQL
}
cleanup
trap cleanup EXIT

$PSQL <<SQL
insert into auth.users (id, instance_id, aud, role, email) values
  ('$O1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'o1@staff-conc.local'),
  ('$O2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'o2@staff-conc.local'),
  ('$M1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'm1@staff-conc.local');
insert into public.tenants (id, slug, name, plan_code) values ('$T', 'staff-conc', 'Staff Conc', 'menu');
insert into public.tenant_members (tenant_id, user_id, role, display_name) values
  ('$T', '$O1', 'owner', 'Owner One'), ('$T', '$M1', 'manager', 'Manager One');
SQL

as_user() { echo "set local role authenticated; select set_config('request.jwt.claims', '{\"sub\":\"$1\",\"role\":\"authenticated\"}', true);"; }
OUT=$(mktemp -d)

# ---- 1. max_staff: invite vs invite
( $PSQL <<SQL > "$OUT/s1" 2>&1
begin; $(as_user $O1)
select 's1 invited ' || (select count(*) from public.manage_invite_staff('$T', 'first@staff-conc.local', 'manager'));
select pg_sleep(2);
commit;
select 's1 end ' || clock_timestamp();
SQL
) &
sleep 1
START=$(python3 -c "import time; print(int(time.time()*1000))")
$PSQL <<SQL > "$OUT/s2" 2>&1 || true
begin; $(as_user $O1)
select public.manage_invite_staff('$T', 'second@staff-conc.local', 'manager');
commit;
SQL
END=$(python3 -c "import time; print(int(time.time()*1000))")
wait

grep -q "s1 invited 1" "$OUT/s1" || { echo "FAIL: session 1 did not invite"; cat "$OUT/s1"; exit 1; }
grep -q "PL002\|limit_reached" "$OUT/s2" || { echo "FAIL: session 2 was not refused with PL002"; cat "$OUT/s2"; exit 1; }
[ $((END - START)) -ge 700 ] || { echo "FAIL: session 2 did not wait for session 1 (took $((END - START)) ms)"; exit 1; }
N=$($PSQL -c "select (select count(*) from public.tenant_members where tenant_id = '$T' and active) + (select count(*) from public.tenant_invites where tenant_id = '$T' and accepted_at is null and revoked_at is null)")
[ "$N" = "3" ] || { echo "FAIL: the restaurant holds $N staff seats, expected 3"; exit 1; }
echo "ok 1: the second invite waited and was refused (PL002); 3 seats"

# ---- 2. two owners remove each other
$PSQL <<SQL
insert into public.tenant_members (tenant_id, user_id, role, display_name) values ('$T', '$O2', 'owner', 'Owner Two');
update public.tenant_invites set revoked_at = now() where tenant_id = '$T';
SQL
M_O1=$($PSQL -c "select id from public.tenant_members where tenant_id = '$T' and user_id = '$O1'")
M_O2=$($PSQL -c "select id from public.tenant_members where tenant_id = '$T' and user_id = '$O2'")
( $PSQL <<SQL > "$OUT/r1" 2>&1 || true
begin; $(as_user $O1)
select public.manage_remove_member('$T', '$M_O2');
select pg_sleep(2);
commit;
SQL
) &
sleep 1
$PSQL <<SQL > "$OUT/r2" 2>&1 || true
begin; $(as_user $O2)
select public.manage_remove_member('$T', '$M_O1');
commit;
SQL
wait
OWNERS=$($PSQL -c "select count(*) from public.tenant_members where tenant_id = '$T' and role = 'owner' and active")
[ "$OWNERS" = "1" ] || { echo "FAIL: $OWNERS active owners left, expected exactly 1"; cat "$OUT/r1" "$OUT/r2"; exit 1; }
grep -q "forbidden" "$OUT/r2" || { echo "FAIL: the second removal was not refused"; cat "$OUT/r2"; exit 1; }
echo "ok 2: the second removal was refused; one active owner is left"
rm -rf "$OUT"
