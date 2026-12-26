import { execFileSync } from "node:child_process";
import { localSupabaseUrl } from "./pos-support";

/**
 * Helpers of the guest-erasure e2e (spec 007). Erasure is a database job (`private.erase_guest_data()`), not an API,
 * and `private` is not exposed, so it runs as the database owner through `psql` inside the local Supabase container
 * (the route `usage-support.ts` and the maintenance workflow use). Local only (`localSupabaseUrl()` refuses a hosted
 * project).
 *
 * The job erases every row whose end is 23 hours past, whoever made it. The tests make their own rows old on
 * purpose, on restaurants only they use (`e2e-queue` for bookings, `e2e-menu` for queue entries), and no other spec
 * leaves a row that old. They remove their rows by id: after erasure the name is initials, so the by-name cleanups of
 * the other specs would not find them.
 */
const CONTAINER = process.env.SUPABASE_DB_CONTAINER ?? "supabase_db_horeca-manager";

export function ownerSql(sql: string): string {
  localSupabaseUrl();
  try {
    return execFileSync(
      "docker",
      [
        "exec",
        "-i",
        CONTAINER,
        "psql",
        "-U",
        "postgres",
        "-v",
        "ON_ERROR_STOP=1",
        "-q",
        "-t",
        "-A",
        "-c",
        sql,
      ],
      { stdio: ["ignore", "pipe", "pipe"], encoding: "utf8" },
    ).trim();
  } catch (error) {
    throw new Error(
      `Could not run psql in the container "${CONTAINER}". Is the local Supabase running? ` +
        `Set SUPABASE_DB_CONTAINER if its name differs. ${(error as Error).message}`,
    );
  }
}

const uuid = (id: string) => {
  if (!/^[0-9a-f-]{36}$/.test(id)) throw new Error(`not a uuid: ${id}`);
  return `'${id}'`;
};

/** The settings row of a restaurant, if it has none (the staff reservations screen needs one). Idempotent. */
export function ensureReservationSettings(slug: string): void {
  ownerSql(
    `insert into public.reservation_settings (tenant_id)
     select t.id from public.tenants t where t.slug = '${slug.replace(/[^a-z0-9-]/g, "")}' and not t.is_demo
     on conflict do nothing`,
  );
}

/** Run the hourly job once. Returns its counts, for example `{"reservations": 1, ...}`. */
export function runErasure(): Record<string, number> {
  return JSON.parse(ownerSql("select private.erase_guest_data()"));
}

/** A cancelled booking whose end is long past, so the job takes it whatever its date (spec 007 AC 2). */
export function closeLongAgo(reservationId: string): void {
  ownerSql(
    `update public.reservations set closed_at = now() - interval '25 hours' where id = ${uuid(reservationId)}`,
  );
}

/** A waiting entry whose service end passed 25 hours ago (spec 007 AC 2, the lazily expired entry). */
export function expireLongAgo(entryId: string): void {
  ownerSql(
    `update public.queue_entries set joined_at = now() - interval '26 hours', expires_at = now() - interval '25 hours'
     where id = ${uuid(entryId)}`,
  );
}

/** The row as JSON text, to prove no personal field is left anywhere in it. */
export function reservationJson(id: string): string {
  return ownerSql(
    `select row_to_json(r)::text from public.reservations r where r.id = ${uuid(id)}`,
  );
}

export function queueEntryJson(id: string): string {
  return ownerSql(
    `select row_to_json(q)::text from public.queue_entries q where q.id = ${uuid(id)}`,
  );
}

/** Delete bookings by id (outbox, events, then the rows), erased or not. */
export function removeBookings(ids: readonly string[]): void {
  for (const id of ids) {
    ownerSql(
      `delete from public.notifications where reservation_id = ${uuid(id)};
       delete from public.reservation_events where reservation_id = ${uuid(id)};
       delete from public.reservations where id = ${uuid(id)}`,
    );
  }
}

/** Delete queue entries by id (outbox, events, secrets, then the rows). */
export function removeQueueEntries(ids: readonly string[]): void {
  for (const id of ids) {
    ownerSql(
      `delete from public.notifications where queue_entry_id = ${uuid(id)};
       delete from public.queue_events where entry_id = ${uuid(id)};
       delete from public.queue_entry_secrets where entry_id = ${uuid(id)};
       delete from public.queue_entries where id = ${uuid(id)}`,
    );
  }
}
