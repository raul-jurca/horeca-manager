import "server-only";
import type { z } from "zod";
import { tenantSlugSchema, type Feature, type TenantRole } from "@repo/shared";
import { requireFeatureResult } from "@/lib/plans/require-feature";
import { createClient } from "@/lib/supabase/server";
import { mapPosError, posError } from "./errors";
import type { PosActionResult } from "./types";

/** Roles that may write orders and lines. The host role is read-only (spec AC 2). */
export const POS_WRITE_ROLES = ["owner", "manager", "waiter"] as const satisfies TenantRole[];
/**
 * Roles that may move tickets and lines through the station states (start, ready, bump, recall): the writers plus
 * `kitchen` (spec 006 AC 28). Mirrors the role lists of `pos_set_ticket_status`, `pos_bump_ticket`,
 * `pos_unbump_ticket` and, for preparing and ready, `pos_set_line_status`. Nothing else accepts kitchen.
 */
export const POS_STATION_ROLES = [
  "owner",
  "manager",
  "waiter",
  "kitchen",
] as const satisfies TenantRole[];
/** Roles that may read the table map, orders and bills: every member but kitchen (spec 006 AC 28). */
export const POS_READ_ROLES = [
  "owner",
  "manager",
  "host",
  "waiter",
] as const satisfies TenantRole[];
/** Roles that may switch a dish sold out (`set_menu_item_available`, spec 006 Q-X): the host too, never kitchen. */
export const POS_AVAILABILITY_ROLES = [
  "owner",
  "manager",
  "host",
  "waiter",
] as const satisfies TenantRole[];
/** Roles that may void a line or a payment. */
export const POS_VOID_ROLES = ["owner", "manager"] as const satisfies TenantRole[];

type Supabase = Awaited<ReturnType<typeof createClient>>;
type RpcResult = PromiseLike<{
  data: unknown;
  error: { message?: string | null; details?: string | null } | null;
}>;

/**
 * The shared shape of every POS write: Zod -> requireMember(slug, roles) -> one RPC with the
 * tenant id taken from the route -> error mapping. `requireMember` redirects or 403s (it
 * throws a framework error) when the session or role is wrong; the database checks the role
 * again. Unknown keys in `input` (for example a `tenant_id`) are dropped by the schema.
 */
export async function runPosAction<S extends z.ZodType, T>(opts: {
  slug: unknown;
  input: unknown;
  schema: S;
  roles: readonly TenantRole[] | ((input: z.output<S>) => readonly TenantRole[]);
  /** Plan feature the action needs. Default `pos`; station actions pass `kds`. */
  feature?: Feature | ((input: z.output<S>) => Feature);
  call: (ctx: { supabase: Supabase; tenantId: string; input: z.output<S> }) => RpcResult;
  /** Schema of the row the function returns. */
  row: z.ZodType<T>;
}): Promise<PosActionResult<T>> {
  const slug = tenantSlugSchema.safeParse(opts.slug);
  const input = opts.schema.safeParse(opts.input);
  if (!slug.success || !input.success) return { ok: false, error: posError("invalid_input") };

  // Role and plan in one fresh read; a plan that changed under an in-flight action is a value.
  const feature =
    typeof opts.feature === "function" ? opts.feature(input.data) : (opts.feature ?? "pos");
  const gate = await requireFeatureResult(
    slug.data,
    feature,
    typeof opts.roles === "function" ? opts.roles(input.data) : opts.roles,
  );
  if (!gate.ok) return { ok: false, error: posError("feature_not_in_plan", gate.denied.feature) };
  const { tenant } = gate.gate;
  const supabase = await createClient();
  const { data, error } = await opts.call({ supabase, tenantId: tenant.id, input: input.data });
  if (error) return { ok: false, error: mapPosError(error) };
  if (data == null) return { ok: false, error: posError("internal") };
  // The write already happened: a row that does not match its schema is reported, not thrown.
  const row = opts.row.safeParse(data);
  if (!row.success) {
    console.error("POS function returned an unexpected row", row.error.issues);
    return { ok: false, error: posError("internal") };
  }
  return { ok: true, data: row.data };
}
