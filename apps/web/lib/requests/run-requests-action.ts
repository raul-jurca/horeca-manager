import "server-only";
import type { z } from "zod";
import { requestsInboxSchema, tenantSlugSchema, type Feature, type TenantRole } from "@repo/shared";
import { callingTables } from "@/lib/domain/requests/inbox";
import { requireFeature, requireFeatureResult } from "@/lib/plans/require-feature";
import { createClient } from "@/lib/supabase/server";
import { mapRequestsError, requestsError } from "./errors";
import type { TenantWithFormat } from "@/lib/tenant/get-tenant";
import type { RequestsActionResult, RequestsSnapshot, RequestsSummary } from "./types";

/** Who sees and works the inbox (spec 008 AC 17, 27): never the host, never kitchen. */
export const REQUESTS_ROLES = ["owner", "manager", "waiter"] as const satisfies TenantRole[];
export const REQUESTS_FEATURE: Feature = "guest_requests";

type Supabase = Awaited<ReturnType<typeof createClient>>;
type RpcResult = PromiseLike<{
  data: unknown;
  error: { message?: string | null; details?: string | null } | null;
}>;

/**
 * The shape of every inbox write: Zod -> role and plan (`requireFeatureResult`) -> one `requests_*` function with the
 * user's client and the tenant id taken from the route -> error mapping. A wrong session or role throws a framework
 * error (redirect or 403); the database checks role, plan and tenant again. Never the service role. Unknown keys in
 * `input` (a `tenant_id`) are dropped by the schema.
 */
export async function runRequestsAction<S extends z.ZodType, T>(opts: {
  slug: unknown;
  input: unknown;
  schema: S;
  call: (ctx: { supabase: Supabase; tenantId: string; input: z.output<S> }) => RpcResult;
  row: z.ZodType<T>;
}): Promise<RequestsActionResult<T>> {
  const slug = tenantSlugSchema.safeParse(opts.slug);
  const input = opts.schema.safeParse(opts.input);
  if (!slug.success || !input.success) return { ok: false, error: requestsError("invalid_input") };

  const gate = await requireFeatureResult(slug.data, REQUESTS_FEATURE, REQUESTS_ROLES);
  if (!gate.ok) {
    return { ok: false, error: requestsError("feature_not_in_plan", gate.denied.feature) };
  }
  const supabase = await createClient();
  const { data, error } = await opts.call({
    supabase,
    tenantId: gate.gate.tenant.id,
    input: input.data,
  });
  if (error) return { ok: false, error: mapRequestsError(error) };
  if (data == null) return { ok: false, error: requestsError("internal") };
  const row = opts.row.safeParse(data);
  if (!row.success) {
    // the write already happened: report, do not throw
    console.error("Requests function returned an unexpected row", row.error.issues);
    return { ok: false, error: requestsError("internal") };
  }
  return { ok: true, data: row.data };
}

/*
 * Reads for /pos/requests (owner, manager, waiter; feature `guest_requests`). Request time, with the signed-in user's
 * client, so `requests_inbox`'s own role and plan checks apply; never cached. The tenant comes from the route slug.
 */

/** The inbox for a caller that has already passed the gate (the reload action): it must not gate a second time. */
export async function loadRequestsSnapshot(
  tenant: Pick<TenantWithFormat, "id" | "timezone" | "format">,
  who: { userId: string; role: RequestsSnapshot["role"] },
): Promise<RequestsSnapshot> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("requests_inbox", { p_tenant_id: tenant.id });
  if (error) throw new Error(`Failed to load the inbox: ${error.message}`);
  return {
    tenantId: tenant.id,
    userId: who.userId,
    role: who.role,
    timezone: tenant.timezone,
    format: tenant.format,
    inbox: requestsInboxSchema.parse(data),
  };
}

/** The page's read. `requireFeature` is a 403 for a wrong role or plan. */
export async function getRequestsSnapshot(slug: string): Promise<RequestsSnapshot> {
  const { tenant, user, role } = await requireFeature(slug, REQUESTS_FEATURE, REQUESTS_ROLES, {
    next: "/pos/requests",
  });
  return loadRequestsSnapshot(tenant, { userId: user.id, role });
}

/** The nav badge's count and the map's "Calling" tables, from the same read as the inbox (gated by the caller). */
export async function loadRequestsSummary(
  tenant: Pick<TenantWithFormat, "id" | "timezone" | "format">,
  who: { userId: string; role: RequestsSnapshot["role"] },
): Promise<RequestsSummary> {
  const { inbox } = await loadRequestsSnapshot(tenant, who);
  return {
    open: inbox.requests.length + inbox.ready_orders.length,
    calling: callingTables(inbox.requests, Date.parse(inbox.now)),
    serverTime: inbox.now,
  };
}
