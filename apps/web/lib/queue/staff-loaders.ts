import "server-only";
import {
  queueEtaInputsSchema,
  queueFreeTableSchema,
  queueFreeTablesQuerySchema,
  queueSettingsSchema,
  queueStaffRowSchema,
  type QueueFreeTable,
  type QueueSettings,
} from "@repo/shared";
import { requireFeature } from "@/lib/plans/require-feature";
import { createClient } from "@/lib/supabase/server";
import { mapQueueError, queueError } from "./errors";
import { safeEstimatesFor } from "./estimates";
import { QUEUE_FEATURE, QUEUE_STAFF_ROLES } from "./run-queue-action";
import type { QueueActionResult, StaffQueueSnapshot } from "./types";

/*
 * Staff reads for /pos/queue (owner, manager, host, waiter; feature `queue`). Request-time, with the signed-in
 * user's client, so the functions' role and plan checks apply; never cached. The tenant comes from the route
 * slug. `requireFeature` throws a 403 for a wrong role or plan.
 */

function fail(what: string, message: string): never {
  throw new Error(`Failed to load ${what}: ${message}`);
}

/**
 * The staff list with one estimate per waiting entry, computed on the server by the same function the guests use
 * (`estimateQueue` over `queue_eta_inputs`). Waiting entries come with their rank; called entries have none.
 * Throws on a database error, like `getStaffDay`.
 */
export async function getStaffQueue(slug: string): Promise<StaffQueueSnapshot> {
  const { tenant, role } = await requireFeature(slug, QUEUE_FEATURE, QUEUE_STAFF_ROLES);
  const supabase = await createClient();
  const [list, eta] = await Promise.all([
    supabase.rpc("queue_staff_list", { p_tenant_id: tenant.id }),
    supabase.rpc("queue_eta_inputs", { p_slug: tenant.slug }),
  ]);
  if (list.error) fail("the queue", list.error.message);
  if (eta.error) fail("the queue estimate", eta.error.message);
  const rows = queueStaffRowSchema.array().parse(list.data);
  const inputs = queueEtaInputsSchema.parse(eta.data?.[0]);
  const estimates = safeEstimatesFor(inputs) ?? [];
  const byPosition = new Map(estimates.map((e) => [e.position, e.eta_minutes]));
  const entries = rows.map((r) => ({
    ...r,
    eta_minutes: r.rank === null ? null : (byPosition.get(r.rank) ?? null),
  }));
  return {
    tenantId: tenant.id,
    role,
    timezone: tenant.timezone,
    serverNow: inputs.server_now,
    etaInputs: inputs,
    entries,
    groups: entries.length,
    people: entries.reduce((sum, e) => sum + e.party, 0),
    nextWaitMinutes: byPosition.get(1) ?? null,
  };
}

/** Free tables that fit a party, smallest first, with `reserved_at` for "Reserved 20:30". */
export async function getQueueFreeTables(
  slug: string,
  query: unknown,
): Promise<QueueActionResult<QueueFreeTable[]>> {
  const { tenant } = await requireFeature(slug, QUEUE_FEATURE, QUEUE_STAFF_ROLES);
  const q = queueFreeTablesQuerySchema.safeParse(query);
  if (!q.success) return { ok: false, error: queueError("invalid_input", "party") };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("queue_free_tables", {
    p_tenant_id: tenant.id,
    p_party: q.data.party,
  });
  if (error) return { ok: false, error: mapQueueError(error) };
  const rows = queueFreeTableSchema.array().safeParse(data ?? []);
  return rows.success
    ? { ok: true, data: rows.data }
    : { ok: false, error: queueError("internal") };
}

/** The queue settings (defaults when no row). Staff read; only owner and manager edit them. */
export async function getQueueSettings(slug: string): Promise<QueueActionResult<QueueSettings>> {
  const { tenant } = await requireFeature(slug, QUEUE_FEATURE, QUEUE_STAFF_ROLES);
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("queue_get_settings", { p_tenant_id: tenant.id });
  if (error) return { ok: false, error: mapQueueError(error) };
  const row = queueSettingsSchema.safeParse(data);
  return row.success ? { ok: true, data: row.data } : { ok: false, error: queueError("internal") };
}
