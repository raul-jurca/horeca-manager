"use server";

import {
  clearSplitInputSchema,
  closeOrderInputSchema,
  idSchema,
  menuItemSchema,
  orderSchema,
  paymentSchema,
  recordPaymentInputSchema,
  setMenuItemAvailableInputSchema,
  setSplitInputSchema,
  tenantSlugSchema,
  voidPaymentInputSchema,
  type MenuItem,
  type Order,
  type Payment,
  type TenantRole,
} from "@repo/shared";
import { updateTag } from "next/cache";
import { unstable_rethrow } from "next/navigation";
import { requireFeatureResult } from "@/lib/plans/require-feature";
import { posError } from "@/lib/pos/errors";
import { loadBill } from "@/lib/pos/get-bill";
import { loadClosedToday } from "@/lib/pos/get-closed-today";
import { loadOpenOrders } from "@/lib/pos/get-open-orders";
import {
  POS_AVAILABILITY_ROLES,
  POS_READ_ROLES,
  POS_VOID_ROLES,
  POS_WRITE_ROLES,
  runPosAction,
} from "@/lib/pos/run-pos-action";
import type {
  BillView,
  ClosedTodaySnapshot,
  OpenOrdersSnapshot,
  PosActionResult,
} from "@/lib/pos/types";

/*
 * Server Actions of the bill (spec 003 AC 21-27, amendments 4 and 5) and of the open-orders list
 * (amendment 2). Same shape as actions.ts: the tenant slug of the route and an input without a tenant
 * id, Zod from `packages/shared`, the plan feature `pos` and the role checked fresh on every call, one
 * security definer function, and `PosActionResult`. The server computes every amount: an item payment
 * sends lines and units, an equal part sends the amount the screen showed (the function compares it
 * with its own), and a tip is stored as received. POS data is private and never cached, except the
 * menu (sold-out) whose tag is refreshed.
 *
 * `recordPayment` is safe to repeat with the same `client_key`. A replayed key whose payment was voided
 * later still answers with that payment: its `voided_at` is set, and it counts as not paid.
 */

/** Record a payment of one kind: `items`, `equal_part` or `amount` ("pay the rest"), with a tip. */
export async function recordPayment(
  slug: string,
  input: unknown,
): Promise<PosActionResult<Payment>> {
  return runPosAction({
    slug,
    input,
    schema: recordPaymentInputSchema,
    roles: POS_WRITE_ROLES,
    row: paymentSchema,
    call: ({ supabase, tenantId, input }) =>
      supabase.rpc("pos_record_payment", {
        p_tenant_id: tenantId,
        p_order_id: input.order_id,
        p_kind: input.kind,
        p_method: input.method,
        p_tip_minor: input.tip_minor,
        p_client_key: input.client_key,
        ...(input.kind === "items" ? { p_lines: input.lines } : {}),
        ...(input.kind === "equal_part"
          ? {
              p_split_seq: input.split_seq,
              p_split_part: input.split_part,
              p_amount_minor: input.amount_minor,
            }
          : {}),
        ...(input.kind === "amount" ? { p_amount_minor: input.amount_minor } : {}),
      }),
  });
}

/** Split the remaining balance into equal parts (2-20). Stored on the order, version-checked. */
export async function setSplit(slug: string, input: unknown): Promise<PosActionResult<Order>> {
  return runPosAction({
    slug,
    input,
    schema: setSplitInputSchema,
    roles: POS_WRITE_ROLES,
    row: orderSchema,
    call: ({ supabase, tenantId, input }) =>
      supabase.rpc("pos_set_split", {
        p_tenant_id: tenantId,
        p_order_id: input.order_id,
        p_parts: input.parts,
        p_expected_version: input.expected_version,
      }),
  });
}

/** Remove the split. Allowed only while no part of it is paid. */
export async function clearSplit(slug: string, input: unknown): Promise<PosActionResult<Order>> {
  return runPosAction({
    slug,
    input,
    schema: clearSplitInputSchema,
    roles: POS_WRITE_ROLES,
    row: orderSchema,
    call: ({ supabase, tenantId, input }) =>
      supabase.rpc("pos_clear_split", {
        p_tenant_id: tenantId,
        p_order_id: input.order_id,
        p_expected_version: input.expected_version,
      }),
  });
}

/** Void a payment, with a reason, before Close. Owner and manager only. Its tip is voided with it. */
export async function voidPayment(slug: string, input: unknown): Promise<PosActionResult<Payment>> {
  return runPosAction({
    slug,
    input,
    schema: voidPaymentInputSchema,
    roles: POS_VOID_ROLES,
    row: paymentSchema,
    call: ({ supabase, tenantId, input }) =>
      supabase.rpc("pos_void_payment", {
        p_tenant_id: tenantId,
        p_payment_id: input.payment_id,
        p_reason: input.reason,
      }),
  });
}

/** Close the order once nothing is draft or unserved and the balance is 0. Idempotent when closed. */
export async function closeOrder(slug: string, input: unknown): Promise<PosActionResult<Order>> {
  return runPosAction({
    slug,
    input,
    schema: closeOrderInputSchema,
    roles: POS_WRITE_ROLES,
    row: orderSchema,
    call: ({ supabase, tenantId, input }) =>
      supabase.rpc("pos_close_order", {
        p_tenant_id: tenantId,
        p_order_id: input.order_id,
        p_expected_version: input.expected_version,
      }),
  });
}

/**
 * Mark a menu item sold out or available again (spec 003 AC 27), then refresh the menu cache so the
 * public menu shows it. The function checks the role on the item's tenant; this action also requires the
 * item to belong to the route's tenant, so a member of two tenants cannot change one through the
 * other's URL.
 */
export async function setMenuItemAvailable(
  slug: string,
  input: unknown,
): Promise<PosActionResult<MenuItem>> {
  const result = await runPosAction({
    slug,
    input,
    schema: setMenuItemAvailableInputSchema,
    roles: POS_AVAILABILITY_ROLES,
    row: menuItemSchema,
    call: async ({ supabase, tenantId, input }) => {
      const own = await supabase
        .from("menu_items")
        .select("id")
        .eq("tenant_id", tenantId)
        .eq("id", input.item_id)
        .maybeSingle();
      if (own.error) return { data: null, error: { message: "internal" } };
      if (!own.data) return { data: null, error: { message: "not_found" } };
      return supabase.rpc("set_menu_item_available", {
        p_item_id: input.item_id,
        p_available: input.available,
      });
    },
  });
  if (result.ok) updateTag(`tenant:${result.data.tenant_id}:menu`);
  return result;
}

// ---------------------------------------------------------------- reloads
// Every member but kitchen (host included) reads the bill and the open orders; "Closed today" is owner and manager only.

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

// The gate runs once, here: the loaders it calls (`loadBill`, ...) never gate again, because a second plan read
// can see a plan that changed in between and its `forbidden()` would replace the whole page with the 403 view.
async function gateRead(slug: string, roles: readonly TenantRole[] = POS_READ_ROLES) {
  const parsed = tenantSlugSchema.safeParse(slug);
  if (!parsed.success) return { ok: false as const, error: posError("invalid_input") };
  const gate = await requireFeatureResult(parsed.data, "pos", roles);
  if (!gate.ok) {
    return { ok: false as const, error: posError("feature_not_in_plan", gate.denied.feature) };
  }
  return { ok: true as const, tenant: gate.gate.tenant };
}

/** `data` is null when the table is unknown, another tenant's, or has no open order. */
export async function getBillAction(
  slug: string,
  tableId: string,
): Promise<PosActionResult<BillView | null>> {
  const gate = await gateRead(slug);
  const id = idSchema.safeParse(tableId);
  if (!gate.ok) return gate;
  if (!id.success) return { ok: false, error: posError("invalid_input") };
  return readAction(() => loadBill(gate.tenant, id.data));
}

export async function getOpenOrdersAction(
  slug: string,
): Promise<PosActionResult<OpenOrdersSnapshot>> {
  const gate = await gateRead(slug);
  if (!gate.ok) return gate;
  return readAction(() => loadOpenOrders(gate.tenant));
}

/** Owners and managers only: anyone else gets the 403 from `requireMember`, never closed data. */
export async function getClosedTodayAction(
  slug: string,
): Promise<PosActionResult<ClosedTodaySnapshot>> {
  const gate = await gateRead(slug, ["owner", "manager"]);
  if (!gate.ok) return gate;
  return readAction(() => loadClosedToday(gate.tenant));
}
