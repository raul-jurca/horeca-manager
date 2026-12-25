"use server";

import {
  queueAddResultSchema,
  queueCallInputSchema,
  queueMoveInputSchema,
  queueNoShowInputSchema,
  queueRemoveInputSchema,
  queueSeatInputSchema,
  queueSettingsSchema,
  queueWalkInInputSchema,
  updateQueueSettingsInputSchema,
  type QueueFreeTable,
  type QueueSettings,
} from "@repo/shared";
import {
  QUEUE_SETTINGS_ROLES,
  QUEUE_STAFF_ROLES,
  runGuarded,
  runQueueWrite,
} from "@/lib/queue/run-queue-action";
import { queueError } from "@/lib/queue/errors";
import { getQueueFreeTables, getQueueSettings, getStaffQueue } from "@/lib/queue/staff-loaders";
import type {
  QueueActionResult,
  QueueSeatData,
  QueueWalkInData,
  QueueWriteData,
  StaffQueueSnapshot,
} from "@/lib/queue/types";
import { canonicalUrl } from "@/lib/seo/canonical";

/*
 * Server Actions of /pos/queue (spec 005 AC 7, 9, 10). Each takes the tenant slug of the route and an input
 * object, never a tenant id. Writes call one security definer function with the user's client (RLS and the
 * function's role and plan checks apply), then queue delivery of the push through `after()`. The client reloads
 * its snapshot (`getStaffQueueAction`) rather than patching local state.
 */

type Write = Promise<QueueActionResult<QueueWriteData>>;

const NULL_ID = null as unknown as string;

/** Add a walk-in. Returns the private tracking link for the QR (the UI renders the QR); the token is not stored. */
export async function addWalkIn(
  slug: string,
  input: unknown,
): Promise<QueueActionResult<QueueWalkInData>> {
  const res = await runGuarded({
    slug,
    input,
    schema: queueWalkInInputSchema,
    roles: QUEUE_STAFF_ROLES,
    row: queueAddResultSchema,
    call: ({ supabase, tenantId, input: i }) =>
      supabase.rpc("queue_add_walk_in", {
        p_tenant_id: tenantId,
        p_name: i.name,
        p_party: i.party,
        p_phone: i.phone ?? (null as unknown as string),
        p_area_id: i.area_id ?? NULL_ID,
      }),
  });
  if (!res.ok) return res;
  const { row, gate } = res.data;
  return { ok: true, data: { id: row.id, link: linkFor(gate.tenant.slug, row.token) } };
}

function linkFor(slug: string, token: string): string | null {
  try {
    return canonicalUrl(slug, `/queue/${token}`);
  } catch {
    return null; // NEXT_PUBLIC_SITE_URL missing in production: there is no link to show
  }
}

/** Call a waiting group, with the table the host intends (optional). Queues the push, if the guest allowed it. */
export async function callEntry(slug: string, input: unknown): Write {
  return pick(
    await runQueueWrite({
      slug,
      input,
      schema: queueCallInputSchema,
      call: ({ supabase, tenantId, input: i }) =>
        supabase.rpc("queue_call", {
          p_tenant_id: tenantId,
          p_entry_id: i.id,
          ...(i.table_id ? { p_table_id: i.table_id } : {}),
        }),
    }),
  );
}

/**
 * Seat a group at a free table, in ONE database call (a host seats without an order; waiter, manager and owner
 * also open it with the party size). `table_id` is the table to open on the map; `table_occupied` carries the
 * table label as detail.
 */
export async function seatEntry(
  slug: string,
  input: unknown,
): Promise<QueueActionResult<QueueSeatData>> {
  const res = pick(
    await runQueueWrite({
      slug,
      input,
      schema: queueSeatInputSchema,
      call: ({ supabase, tenantId, input: i }) =>
        supabase.rpc("queue_seat", {
          p_tenant_id: tenantId,
          p_entry_id: i.id,
          p_table_id: i.table_id,
        }),
    }),
  );
  if (!res.ok) return res;
  if (res.data.table_id === null) return { ok: false, error: queueError("internal") };
  return { ok: true, data: { ...res.data, table_id: res.data.table_id } };
}

/** `confirmed: true` records it before the call timeout; without it `too_early` says how to proceed. */
export async function markNoShow(slug: string, input: unknown): Write {
  return pick(
    await runQueueWrite({
      slug,
      input,
      schema: queueNoShowInputSchema,
      call: ({ supabase, tenantId, input: i }) =>
        supabase.rpc("queue_no_show", {
          p_tenant_id: tenantId,
          p_entry_id: i.id,
          p_confirmed: i.confirmed ?? false,
        }),
    }),
  );
}

/** A staff removal (the guest left at the door, for example) with a reason. */
export async function removeEntry(slug: string, input: unknown): Write {
  return pick(
    await runQueueWrite({
      slug,
      input,
      schema: queueRemoveInputSchema,
      call: ({ supabase, tenantId, input: i }) =>
        supabase.rpc("queue_remove", {
          p_tenant_id: tenantId,
          p_entry_id: i.id,
          p_reason: i.reason,
        }),
    }),
  );
}

/** Move a waiting group one place up or down (a staff correction). */
export async function moveEntry(slug: string, input: unknown): Write {
  return pick(
    await runQueueWrite({
      slug,
      input,
      schema: queueMoveInputSchema,
      call: ({ supabase, tenantId, input: i }) =>
        supabase.rpc("queue_move", {
          p_tenant_id: tenantId,
          p_entry_id: i.id,
          p_direction: i.direction,
        }),
    }),
  );
}

/** Owner and manager only. */
export async function updateQueueSettings(
  slug: string,
  input: unknown,
): Promise<QueueActionResult<QueueSettings>> {
  const res = await runGuarded({
    slug,
    input,
    schema: updateQueueSettingsInputSchema,
    roles: QUEUE_SETTINGS_ROLES,
    row: queueSettingsSchema,
    call: ({ supabase, tenantId, input: i }) =>
      supabase.rpc("queue_update_settings", {
        p_tenant_id: tenantId,
        p_accepting: i.accepting,
        p_max_waiting: i.max_waiting,
        p_max_party: i.max_party,
        p_avg_turn_minutes: i.avg_turn_minutes,
        p_call_timeout_minutes: i.call_timeout_minutes,
      }),
  });
  return res.ok ? { ok: true, data: res.data.row } : res;
}

function pick(res: Awaited<ReturnType<typeof runQueueWrite>>): QueueActionResult<QueueWriteData> {
  if (!res.ok) return res;
  const { id, status, table_id } = res.data;
  return { ok: true, data: { id, status, table_id } };
}

// ------------------------------------------------------------------ reads for client refetch
/** The list with one estimate per waiting group, again, after a Realtime signal. */
export async function getStaffQueueAction(slug: string): Promise<StaffQueueSnapshot> {
  return getStaffQueue(slug);
}

export async function getQueueFreeTablesAction(
  slug: string,
  query: unknown,
): Promise<QueueActionResult<QueueFreeTable[]>> {
  return getQueueFreeTables(slug, query);
}

export async function getQueueSettingsAction(
  slug: string,
): Promise<QueueActionResult<QueueSettings>> {
  return getQueueSettings(slug);
}
