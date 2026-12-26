#!/usr/bin/env bash
# The scheduled database jobs of spec 007 (AC 15, 16). One `psql "$SUPABASE_DB_URL"` call per job, as the database
# owner, so nothing new is reachable through the API. The same script runs in `.github/workflows/maintenance.yml`
# (against the hosted project) and in the `db` job of `.github/workflows/ci.yml` (against the local stack).
#
#   scripts/maintenance.sh hourly
#   scripts/maintenance.sh nightly
#   scripts/maintenance.sh erase_guest_data | snapshot_tenant_usage | prune_tenant_activity | prune_expired_data | reset_demo
#
# A failing job does not stop the next one; the script exits 1 at the end if any job failed. It prints job names and
# counts only. It never echoes the connection string, and a failed call prints SQL error lines only (a connection
# error names the host, so it is not printed).
set -u

JOB_ERASE='select private.erase_guest_data();'
JOB_SNAPSHOT='select private.snapshot_tenant_usage();'
JOB_PRUNE_ACTIVITY='select private.prune_tenant_activity();'
JOB_PRUNE_EXPIRED='select private.prune_expired_data();'
JOB_RESET_DEMO='select count(private.reset_demo_tenant(t.id)) from public.tenants t where t.is_demo;'

failed=0

run_job() {
  local name="$1" sql="$2" out status
  out="$(psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -q -t -A -c "$sql" 2>&1)"
  status=$?
  if [ "$status" -eq 0 ]; then
    echo "$name: ok ${out:+($out)}"
  else
    echo "::error::$name failed (psql exit code $status)"
    printf '%s\n' "$out" | grep -E '^ERROR:' || true
    failed=1
  fi
}

case "${1:-}" in
  hourly | nightly | erase_guest_data | snapshot_tenant_usage | prune_tenant_activity | prune_expired_data | reset_demo) ;;
  *)
    echo "usage: $0 hourly|nightly|erase_guest_data|snapshot_tenant_usage|prune_tenant_activity|prune_expired_data|reset_demo" >&2
    exit 2
    ;;
esac

if [ -z "${SUPABASE_DB_URL:-}" ]; then
  echo "::notice::SUPABASE_DB_URL is not set: skipped"
  exit 0
fi

case "${1:-}" in
  hourly)
    run_job erase_guest_data "$JOB_ERASE"
    ;;
  nightly)
    # in this order: the snapshot reads yesterday's rows, then the pruning, then the demo reset
    run_job snapshot_tenant_usage "$JOB_SNAPSHOT"
    run_job prune_tenant_activity "$JOB_PRUNE_ACTIVITY"
    run_job prune_expired_data "$JOB_PRUNE_EXPIRED"
    run_job reset_demo "$JOB_RESET_DEMO"
    ;;
  erase_guest_data) run_job erase_guest_data "$JOB_ERASE" ;;
  snapshot_tenant_usage) run_job snapshot_tenant_usage "$JOB_SNAPSHOT" ;;
  prune_tenant_activity) run_job prune_tenant_activity "$JOB_PRUNE_ACTIVITY" ;;
  prune_expired_data) run_job prune_expired_data "$JOB_PRUNE_EXPIRED" ;;
  reset_demo) run_job reset_demo "$JOB_RESET_DEMO" ;;
esac

exit "$failed"
