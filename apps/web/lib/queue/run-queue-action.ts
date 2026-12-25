import "server-only";
import { after } from "next/server";
import type { z } from "zod";
import {
  queueWriteResultSchema,
  tenantSlugSchema,
  type Feature,
  type QueueWriteResult,
  type TenantRole,
} from "@repo/shared";
import { deliver } from "@/lib/notifications/deliver";
import { requireFeatureResult, type FeatureGate } from "@/lib/plans/require-feature";
import { createClient } from "@/lib/supabase/server";
import { mapQueueError, queueError } from "./errors";
import type { QueueActionResult } from "./types";

/** The four staff roles of `/pos/queue`. */
export const QUEUE_STAFF_ROLES = [
  "owner",
  "manager",
  "host",
  "waiter",
] as const satisfies TenantRole[];
/** Who edits the settings. */
export const QUEUE_SETTINGS_ROLES = ["owner", "manager"] as const satisfies TenantRole[];
export const QUEUE_FEATURE: Feature = "queue";

export type QueueSupabase = Awaited<ReturnType<typeof createClient>>;
type RpcResult = PromiseLike<{
  data: unknown;
  error: { message?: string | null; details?: string | null; code?: string | null } | null;
}>;

/**
 * Zod -> requireFeatureResult(slug, "queue", roles) -> one RPC with the tenant id taken from the route -> error
 * mapping. `requireMember` redirects or 403s (a framework error) for a wrong session or role; the database
 * checks both again. Unknown keys in `input` (a `tenant_id`) are dropped by the schema.
 */
export async function runGuarded<S extends z.ZodType, T>(opts: {
  slug: unknown;
  input: unknown;
  schema: S;
  roles: readonly TenantRole[];
  call: (ctx: { supabase: QueueSupabase; tenantId: string; input: z.output<S> }) => RpcResult;
  row: z.ZodType<T>;
}): Promise<QueueActionResult<{ row: T; gate: FeatureGate }>> {
  const slug = tenantSlugSchema.safeParse(opts.slug);
  const input = opts.schema.safeParse(opts.input);
  if (!slug.success || !input.success) return { ok: false, error: queueError("invalid_input") };

  const gate = await requireFeatureResult(slug.data, QUEUE_FEATURE, opts.roles);
  if (!gate.ok) {
    return { ok: false, error: queueError("feature_not_in_plan", gate.denied.feature) };
  }
  const supabase = await createClient();
  const { data, error } = await opts.call({
    supabase,
    tenantId: gate.gate.tenant.id,
    input: input.data,
  });
  if (error) return { ok: false, error: mapQueueError(error) };
  if (data == null) return { ok: false, error: queueError("internal") };
  const row = opts.row.safeParse(data);
  if (!row.success) {
    // the write already happened: report, do not throw
    console.error("Queue function returned an unexpected row", row.error.issues);
    return { ok: false, error: queueError("internal") };
  }
  return { ok: true, data: { row: row.data, gate: gate.gate } };
}

/**
 * A staff writer that returns `queue_write_result`. After the commit it hands the queued outbox ids (a call's
 * push row, at most one) to `deliver` through `after()`: no worker, no delay for the user. The ids stay on the
 * server.
 */
export async function runQueueWrite<S extends z.ZodType>(opts: {
  slug: unknown;
  input: unknown;
  schema: S;
  call: (ctx: { supabase: QueueSupabase; tenantId: string; input: z.output<S> }) => RpcResult;
}): Promise<QueueActionResult<QueueWriteResult>> {
  const res = await runGuarded({ ...opts, roles: QUEUE_STAFF_ROLES, row: queueWriteResultSchema });
  if (!res.ok) return res;
  const { row } = res.data;
  if (row.notification_ids.length > 0) {
    const ids = row.notification_ids;
    after(() => deliver(ids));
  }
  return { ok: true, data: row };
}
