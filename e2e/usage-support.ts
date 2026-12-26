import { execFileSync } from "node:child_process";
import { localSupabaseUrl } from "./pos-support";

/**
 * Snapshot rows of `private.tenant_usage_daily` for the history table (spec 009 amendment 3, AC 17). PostgREST does
 * not expose the `private` schema and the table has no client grant, so the rows go in as the database owner through
 * `psql` inside the local Supabase database container (the same route the phase 11 job will use). Local only.
 *
 * Every row is for a made-up restaurant (`USAGE_HISTORY_TENANT_ID` has no `tenants` row; the table has no foreign
 * key), so no real restaurant's history is touched, and `removeUsageSnapshots` deletes exactly these rows.
 */
export const USAGE_HISTORY_TENANT_ID = "10000000-0000-0000-0000-0000000000a1";
const CONTAINER = process.env.SUPABASE_DB_CONTAINER ?? "supabase_db_horeca-manager";

export function psql(sql: string): void {
  localSupabaseUrl(); // refuses a non-local Supabase
  try {
    execFileSync(
      "docker",
      ["exec", "-i", CONTAINER, "psql", "-U", "postgres", "-v", "ON_ERROR_STOP=1", "-q", "-c", sql],
      { stdio: ["ignore", "pipe", "pipe"] },
    );
  } catch (error) {
    throw new Error(
      `Could not run psql in the container "${CONTAINER}". Is the local Supabase running? ` +
        `Set SUPABASE_DB_CONTAINER if its name differs. ${(error as Error).message}`,
    );
  }
}

/** The first day of the current month in UTC, as `admin_usage_history` groups it. */
export function currentMonthStart(): string {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString().slice(0, 10);
}

/** One non-demo snapshot day in the current month with 7 orders and 1,234.56 CHF of revenue. */
export function insertUsageSnapshot(): void {
  psql(`
    insert into private.tenant_usage_daily
      (tenant_id, day, slug, name, plan_code, active, complimentary, is_demo, orders, revenue, reservations,
       queue_joins, outbox_messages, active_staff, menu_items, tables)
    values ('${USAGE_HISTORY_TENANT_ID}', '${currentMonthStart()}', 'e2e-usage-history', 'E2E usage history', 'full',
            true, false, false, 7, '{"CHF": 123456}'::jsonb, 2, 3, 4, 1, 5, 6)
    on conflict (tenant_id, day) do update set orders = excluded.orders, revenue = excluded.revenue`);
}

export function removeUsageSnapshots(): void {
  psql(`delete from private.tenant_usage_daily where tenant_id = '${USAGE_HISTORY_TENANT_ID}'`);
}
