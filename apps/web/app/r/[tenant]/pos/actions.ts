"use server";

import {
  addLineInputSchema,
  cancelOrderInputSchema,
  editLineInputSchema,
  idSchema,
  openOrderInputSchema,
  orderLineSchema,
  orderSchema,
  removeLineInputSchema,
  sendOrderInputSchema,
  setBillRequestedInputSchema,
  setGuestCountInputSchema,
  setLineStatusInputSchema,
  tenantSlugSchema,
  voidLineInputSchema,
  type Order,
  type OrderLine,
} from "@repo/shared";
import { unstable_rethrow } from "next/navigation";
import { requireFeatureResult } from "@/lib/plans/require-feature";
import { loadOrderDetail } from "@/lib/pos/get-order-detail";
import { loadPosSnapshot } from "@/lib/pos/get-pos-snapshot";
import { posError } from "@/lib/pos/errors";
import {
  POS_READ_ROLES,
  POS_STATION_ROLES,
  POS_VOID_ROLES,
  POS_WRITE_ROLES,
  runPosAction,
} from "@/lib/pos/run-pos-action";
import type { PosActionResult, PosOrderDetail, PosSnapshot } from "@/lib/pos/types";

/*
 * Server Actions of the POS (spec 003, 003a writes). Each takes the tenant slug of the route and
 * an input object, never a tenant id. Writes call one security definer function and return the
 * changed row; the client reloads its snapshot rather than patching local state. POS data is not
 * cached, so there is nothing to revalidate.
 */

export async function openOrder(slug: string, input: unknown): Promise<PosActionResult<Order>> {
  return runPosAction({
    slug,
    input,
    schema: openOrderInputSchema,
    roles: POS_WRITE_ROLES,
    row: orderSchema,
    call: ({ supabase, tenantId, input }) =>
      supabase.rpc("pos_open_order", {
        p_tenant_id: tenantId,
        p_table_id: input.table_id,
        ...(input.guest_count === undefined ? {} : { p_guest_count: input.guest_count }),
        // The key of a retry or of the offline queue (spec 007 AC 34): the same key returns the same order, another open
        // order on the table is POS17. Without a key the table's open order is returned, as before.
        ...(input.client_key === undefined ? {} : { p_client_key: input.client_key }),
      }),
  });
}

export async function setGuestCount(slug: string, input: unknown): Promise<PosActionResult<Order>> {
  return runPosAction({
    slug,
    input,
    schema: setGuestCountInputSchema,
    roles: POS_WRITE_ROLES,
    row: orderSchema,
    call: ({ supabase, tenantId, input }) =>
      supabase.rpc("pos_set_guest_count", {
        p_tenant_id: tenantId,
        p_order_id: input.order_id,
        p_guest_count: input.guest_count,
        p_expected_version: input.expected_version,
      }),
  });
}

/** Set (`requested: true`) or undo (`false`) "bill requested". */
export async function setBillRequested(
  slug: string,
  input: unknown,
): Promise<PosActionResult<Order>> {
  return runPosAction({
    slug,
    input,
    schema: setBillRequestedInputSchema,
    roles: POS_WRITE_ROLES,
    row: orderSchema,
    call: ({ supabase, tenantId, input }) =>
      supabase.rpc("pos_set_bill_requested", {
        p_tenant_id: tenantId,
        p_order_id: input.order_id,
        p_requested: input.requested,
        p_expected_version: input.expected_version,
      }),
  });
}

export async function cancelOrder(slug: string, input: unknown): Promise<PosActionResult<Order>> {
  return runPosAction({
    slug,
    input,
    schema: cancelOrderInputSchema,
    roles: POS_WRITE_ROLES,
    row: orderSchema,
    call: ({ supabase, tenantId, input }) =>
      supabase.rpc("pos_cancel_order", {
        p_tenant_id: tenantId,
        p_order_id: input.order_id,
        p_expected_version: input.expected_version,
      }),
  });
}

/** Add a draft line. Safe to repeat with the same `client_key` (double submit, retry). */
export async function addLine(slug: string, input: unknown): Promise<PosActionResult<OrderLine>> {
  return runPosAction({
    slug,
    input,
    schema: addLineInputSchema,
    roles: POS_WRITE_ROLES,
    row: orderLineSchema,
    call: ({ supabase, tenantId, input }) =>
      supabase.rpc("pos_add_line", {
        p_tenant_id: tenantId,
        p_order_id: input.order_id,
        p_menu_item_id: input.menu_item_id,
        p_quantity: input.quantity,
        p_note: input.note ?? "", // the function stores a blank note as null
        p_client_key: input.client_key,
      }),
  });
}

export async function editLine(slug: string, input: unknown): Promise<PosActionResult<OrderLine>> {
  return runPosAction({
    slug,
    input,
    schema: editLineInputSchema,
    roles: POS_WRITE_ROLES,
    row: orderLineSchema,
    call: ({ supabase, tenantId, input }) =>
      supabase.rpc("pos_edit_line", {
        p_tenant_id: tenantId,
        p_line_id: input.line_id,
        p_quantity: input.quantity,
        p_note: input.note ?? "",
      }),
  });
}

/** Remove a draft line; returns the deleted row. */
export async function removeLine(
  slug: string,
  input: unknown,
): Promise<PosActionResult<OrderLine>> {
  return runPosAction({
    slug,
    input,
    schema: removeLineInputSchema,
    roles: POS_WRITE_ROLES,
    row: orderLineSchema,
    call: ({ supabase, tenantId, input }) =>
      supabase.rpc("pos_remove_line", { p_tenant_id: tenantId, p_line_id: input.line_id }),
  });
}

/** Send every draft line of the order to its station. */
export async function sendOrder(slug: string, input: unknown): Promise<PosActionResult<Order>> {
  return runPosAction({
    slug,
    input,
    schema: sendOrderInputSchema,
    roles: POS_WRITE_ROLES,
    row: orderSchema,
    call: ({ supabase, tenantId, input }) =>
      supabase.rpc("pos_send_order", {
        p_tenant_id: tenantId,
        p_order_id: input.order_id,
        p_expected_version: input.expected_version,
      }),
  });
}

/** preparing / ready (station displays, 003b) and served (waiter). Checks the line's status only. */
export async function setLineStatus(
  slug: string,
  input: unknown,
): Promise<PosActionResult<OrderLine>> {
  return runPosAction({
    slug,
    input,
    schema: setLineStatusInputSchema,
    // served is the waiter's; preparing and ready are station moves that kitchen may make (same split as the database).
    roles: (input) => (input.status === "served" ? POS_WRITE_ROLES : POS_STATION_ROLES),
    // preparing/ready are station moves (kds); served is the waiter's (pos). Same split as the database.
    feature: (input) => (input.status === "served" ? "pos" : "kds"),
    row: orderLineSchema,
    call: ({ supabase, tenantId, input }) =>
      supabase.rpc("pos_set_line_status", {
        p_tenant_id: tenantId,
        p_line_id: input.line_id,
        p_status: input.status,
      }),
  });
}

/** Void a sent, preparing or ready line. Owner and manager only. */
export async function voidLine(slug: string, input: unknown): Promise<PosActionResult<OrderLine>> {
  return runPosAction({
    slug,
    input,
    schema: voidLineInputSchema,
    roles: POS_VOID_ROLES,
    row: orderLineSchema,
    call: ({ supabase, tenantId, input }) =>
      supabase.rpc("pos_void_line", {
        p_tenant_id: tenantId,
        p_line_id: input.line_id,
        p_reason: input.reason,
      }),
  });
}

// ---------------------------------------------------------------- reloads
// Every member but kitchen (host included) may read. A reload has no input to validate beyond the slug and id.

/** Loader failures are logged and returned as `internal`, never thrown with database text. */
async function readAction<T>(load: () => Promise<T>): Promise<PosActionResult<T>> {
  try {
    return { ok: true, data: await load() };
  } catch (e) {
    // Auth control flow (redirect, 403, 404) must reach Next.
    unstable_rethrow(e);
    console.error("POS read failed", e);
    return { ok: false, error: posError("internal") };
  }
}

// These two do not use runPosAction: they read through the user's client and call no function.
export async function getPosSnapshotAction(slug: string): Promise<PosActionResult<PosSnapshot>> {
  const parsed = tenantSlugSchema.safeParse(slug);
  if (!parsed.success) return { ok: false, error: posError("invalid_input") };
  const gate = await requireFeatureResult(parsed.data, "pos", POS_READ_ROLES);
  if (!gate.ok) return { ok: false, error: posError("feature_not_in_plan", gate.denied.feature) };
  // The gate above is the only plan read: the loader must not gate a second time (see `loadPosSnapshot`).
  return readAction(() => loadPosSnapshot(gate.gate.tenant.id));
}

/** `data` is null when the table is unknown or belongs to another tenant. */
export async function getOrderDetailAction(
  slug: string,
  tableId: string,
): Promise<PosActionResult<PosOrderDetail | null>> {
  const parsedSlug = tenantSlugSchema.safeParse(slug);
  const parsedId = idSchema.safeParse(tableId);
  if (!parsedSlug.success || !parsedId.success) {
    return { ok: false, error: posError("invalid_input") };
  }
  const gate = await requireFeatureResult(parsedSlug.data, "pos", POS_READ_ROLES);
  if (!gate.ok) return { ok: false, error: posError("feature_not_in_plan", gate.denied.feature) };
  // One gate: the loader must not check the plan again (see `loadOrderDetail`).
  return readAction(() => loadOrderDetail(gate.gate.tenant, parsedId.data));
}
