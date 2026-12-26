"use server";

import {
  bumpTicketInputSchema,
  orderLineSchema,
  setTicketStatusInputSchema,
  stationSchema,
  tenantSlugSchema,
  unbumpTicketInputSchema,
} from "@repo/shared";
import { z } from "zod";
import { unstable_rethrow } from "next/navigation";
import { requireFeatureResult } from "@/lib/plans/require-feature";
import { loadStationSnapshot, type StationSnapshot } from "@/lib/pos/get-station-snapshot";
import { posError } from "@/lib/pos/errors";
import { POS_STATION_ROLES, runPosAction } from "@/lib/pos/run-pos-action";
import type { PosActionResult } from "@/lib/pos/types";

/*
 * Server Actions of the station displays (spec 003 AC 16-20, amendment 1 S2). Same shape as
 * actions.ts: tenant slug from the route, Zod input without a tenant id, owner/manager/waiter/kitchen only
 * (the host is read-only, AC 11), one security definer function, error mapping per plan L6.
 *
 * Station transitions and bump check only the lines' own statuses (AC 13): they take neither an
 * order version nor a client key, and they are idempotent (bump and un-bump repeat safely; a
 * repeated "Start" fails with invalid_transition, which the display treats as "already done").
 * A single line is moved with `setLineStatus` in actions.ts. POS data is private and never cached,
 * so there is no cache tag to update.
 */

// The functions return whole rows; keep only what a display needs (no prices, no user ids). Zod
// strips the other keys.
const ticketLine = orderLineSchema.pick({
  id: true,
  order_id: true,
  send_batch: true,
  station: true,
  name: true,
  quantity: true,
  note: true,
  status: true,
  sent_at: true,
  ready_at: true,
  bumped_at: true,
  void_reason: true,
});
export type TicketLineResult = z.infer<typeof ticketLine>;
const ticketLines = z.array(ticketLine);

/** "Start" (`preparing`: every sent line) and "Ready" (`ready`: every sent or preparing line). */
export async function setTicketStatus(
  slug: string,
  input: unknown,
): Promise<PosActionResult<TicketLineResult[]>> {
  return runPosAction({
    slug,
    input,
    schema: setTicketStatusInputSchema,
    roles: POS_STATION_ROLES,
    feature: "kds",
    row: ticketLines,
    call: ({ supabase, tenantId, input }) =>
      supabase.rpc("pos_set_ticket_status", {
        p_tenant_id: tenantId,
        p_order_id: input.order_id,
        p_send_batch: input.send_batch,
        p_station: input.station,
        p_status: input.status,
      }),
  });
}

/** "Handed over": bump. Allowed once every line is ready, served or voided; works on closed orders. */
export async function bumpTicket(
  slug: string,
  input: unknown,
): Promise<PosActionResult<TicketLineResult[]>> {
  return runPosAction({
    slug,
    input,
    schema: bumpTicketInputSchema,
    roles: POS_STATION_ROLES,
    feature: "kds",
    row: ticketLines,
    call: ({ supabase, tenantId, input }) =>
      supabase.rpc("pos_bump_ticket", {
        p_tenant_id: tenantId,
        p_order_id: input.order_id,
        p_send_batch: input.send_batch,
        p_station: input.station,
      }),
  });
}

/** Recall: put a bumped ticket back on the display. */
export async function unbumpTicket(
  slug: string,
  input: unknown,
): Promise<PosActionResult<TicketLineResult[]>> {
  return runPosAction({
    slug,
    input,
    schema: unbumpTicketInputSchema,
    roles: POS_STATION_ROLES,
    feature: "kds",
    row: ticketLines,
    call: ({ supabase, tenantId, input }) =>
      supabase.rpc("pos_unbump_ticket", {
        p_tenant_id: tenantId,
        p_order_id: input.order_id,
        p_send_batch: input.send_batch,
        p_station: input.station,
      }),
  });
}

/** Reload for the display after a reconnect or the hourly session refresh (AC 20). Any member. */
export async function getStationSnapshotAction(
  slug: string,
  station: string,
): Promise<PosActionResult<StationSnapshot>> {
  const parsedSlug = tenantSlugSchema.safeParse(slug);
  const parsedStation = stationSchema.safeParse(station);
  if (!parsedSlug.success || !parsedStation.success) {
    return { ok: false, error: posError("invalid_input") };
  }
  const gate = await requireFeatureResult(parsedSlug.data, "kds");
  if (!gate.ok) return { ok: false, error: posError("feature_not_in_plan", gate.denied.feature) };
  // One gate: the loader must not check the plan again (see `loadStationSnapshot`).
  try {
    return { ok: true, data: await loadStationSnapshot(gate.gate.tenant, parsedStation.data) };
  } catch (e) {
    unstable_rethrow(e); // auth control flow (redirect, 403, 404) must reach Next
    console.error("Station read failed", e);
    return { ok: false, error: posError("internal") };
  }
}
