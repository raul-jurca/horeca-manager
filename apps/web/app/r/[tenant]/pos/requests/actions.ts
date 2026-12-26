"use server";

import { unstable_rethrow } from "next/navigation";
import { z } from "zod";
import {
  guestRequestRowSchema,
  requestAssignInputSchema,
  requestDoneInputSchema,
  requestServeReadyInputSchema,
  requestTakeInputSchema,
  tenantSlugSchema,
} from "@repo/shared";
import { requestsError } from "@/lib/requests/errors";
import {
  REQUESTS_FEATURE,
  REQUESTS_ROLES,
  loadRequestsSnapshot,
  loadRequestsSummary,
  runRequestsAction,
} from "@/lib/requests/run-requests-action";
import { requireFeatureResult } from "@/lib/plans/require-feature";
import type { RequestsActionResult, RequestsSnapshot, RequestsSummary } from "@/lib/requests/types";

/*
 * Server Actions of /pos/requests (spec 008 AC 19, 24, 27, 28). Each takes the tenant slug of the route and an input
 * object, never a tenant id. A write calls one `requests_*` security definer function with the user's client (RLS
 * and the function's role and plan checks apply); the screen reloads its snapshot after it rather than patching.
 * `requests_take` checks no version (the first writer wins); assign and done carry the version the row was shown at.
 */

type Row = z.output<typeof guestRequestRowSchema>;

/** "I'll take it" and "Open the bill" on an open request. A loser gets `already_taken` with the taker's name. */
export async function takeRequest(
  slug: string,
  input: unknown,
): Promise<RequestsActionResult<Row>> {
  return runRequestsAction({
    slug,
    input,
    schema: requestTakeInputSchema,
    row: guestRequestRowSchema,
    call: ({ supabase, tenantId, input: i }) =>
      supabase.rpc("requests_take", { p_tenant_id: tenantId, p_request_id: i.id }),
  });
}

/** Hand a request to a colleague. The database refuses an inactive member, another tenant's and other roles (GR007). */
export async function assignRequest(
  slug: string,
  input: unknown,
): Promise<RequestsActionResult<Row>> {
  return runRequestsAction({
    slug,
    input,
    schema: requestAssignInputSchema,
    row: guestRequestRowSchema,
    call: ({ supabase, tenantId, input: i }) =>
      supabase.rpc("requests_assign", {
        p_tenant_id: tenantId,
        p_request_id: i.id,
        p_assignee: i.assignee,
        p_expected_version: i.version,
      }),
  });
}

/** Done: any of the three roles may finish a request; the row records who. */
export async function finishRequest(
  slug: string,
  input: unknown,
): Promise<RequestsActionResult<Row>> {
  return runRequestsAction({
    slug,
    input,
    schema: requestDoneInputSchema,
    row: guestRequestRowSchema,
    call: ({ supabase, tenantId, input: i }) =>
      supabase.rpc("requests_done", {
        p_tenant_id: tenantId,
        p_request_id: i.id,
        p_expected_version: i.version,
      }),
  });
}

/** Served: every ready line of the order becomes served in one statement. `data` is the number of lines (0: a colleague was first). */
export async function serveReadyOrder(
  slug: string,
  input: unknown,
): Promise<RequestsActionResult<number>> {
  return runRequestsAction({
    slug,
    input,
    schema: requestServeReadyInputSchema,
    row: z.number().int().min(0),
    call: ({ supabase, tenantId, input: i }) =>
      supabase.rpc("requests_serve_ready", { p_tenant_id: tenantId, p_order_id: i.order_id }),
  });
}

// ------------------------------------------------------------------ reads for client refetch
async function gated<T>(
  slug: string,
  load: (g: {
    tenant: Parameters<typeof loadRequestsSnapshot>[0];
    userId: string;
    role: RequestsSnapshot["role"];
  }) => Promise<T>,
): Promise<RequestsActionResult<T>> {
  const parsed = tenantSlugSchema.safeParse(slug);
  if (!parsed.success) return { ok: false, error: requestsError("invalid_input") };
  const gate = await requireFeatureResult(parsed.data, REQUESTS_FEATURE, REQUESTS_ROLES);
  if (!gate.ok) {
    return { ok: false, error: requestsError("feature_not_in_plan", gate.denied.feature) };
  }
  const { tenant, user, role } = gate.gate;
  try {
    return { ok: true, data: await load({ tenant, userId: user.id, role }) };
  } catch (e) {
    // Auth control flow (redirect, 403, 404) must reach Next.
    unstable_rethrow(e);
    console.error("Requests read failed", e);
    return { ok: false, error: requestsError("internal") };
  }
}

/** The inbox again, after a Realtime signal or a write. One gate: the loader does not check the plan a second time. */
export async function getRequestsSnapshotAction(
  slug: string,
): Promise<RequestsActionResult<RequestsSnapshot>> {
  return gated(slug, ({ tenant, userId, role }) => loadRequestsSnapshot(tenant, { userId, role }));
}

/** The count and the calling tables, for the nav badge and the table map. */
export async function getRequestsSummaryAction(
  slug: string,
): Promise<RequestsActionResult<RequestsSummary>> {
  return gated(slug, ({ tenant, userId, role }) => loadRequestsSummary(tenant, { userId, role }));
}
