"use server";

import {
  assignTableInputSchema,
  cancelReservationInputSchema,
  changeReservationInputSchema,
  confirmReservationInputSchema,
  declineReservationInputSchema,
  reservationIdInputSchema,
  reservationSettingsSchema,
  reservationWriteResultSchema,
  staffBookingInputSchema,
  updateReservationSettingsInputSchema,
  type AvailabilitySlot,
  type FreeTable,
  type ReservationSettings,
} from "@repo/shared";
import {
  RESERVATION_ERASE_ROLES,
  RESERVATION_SETTINGS_ROLES,
  runGuarded,
  runReservationWrite,
} from "@/lib/reservations/run-reservation-action";
import {
  getFreeTables,
  getReservedBadges,
  getStaffAvailability,
  getStaffDay,
} from "@/lib/reservations/staff-loaders";
import type {
  ReservationActionResult,
  ReservedBadge,
  StaffDaySnapshot,
  StaffWriteData,
} from "@/lib/reservations/types";

/*
 * Server Actions of /pos/reservations (spec 004 AC 9-14). Each takes the tenant slug of the route and an
 * input object, never a tenant id. Writes call one security definer function with the user's client (RLS
 * and the function's role and plan checks apply), then queue delivery of the guest message through
 * `after()`. The client reloads its snapshot rather than patching local state.
 */

type Write = Promise<ReservationActionResult<StaffWriteData>>;

/** A booking taken by phone. The same rules as the guest form; staff may exceed `auto_confirm_max`. */
export async function createStaffBooking(slug: string, input: unknown): Write {
  return runReservationWrite({
    slug,
    input,
    schema: staffBookingInputSchema,
    call: ({ supabase, tenantId, input: i }) =>
      supabase.rpc("reservation_create", {
        p_tenant_id: tenantId,
        p_starts_at: i.starts_at,
        p_party: i.party,
        p_name: i.name,
        // the function normalises the phone with the tenant's country
        p_phone: i.phone,
        p_email: i.email ?? (null as unknown as string),
        p_channel: i.channel,
        p_note: i.note || (null as unknown as string),
        ...(i.table_id ? { p_table_id: i.table_id } : {}),
      }),
  });
}

export async function confirmReservation(slug: string, input: unknown): Write {
  return runReservationWrite({
    slug,
    input,
    schema: confirmReservationInputSchema,
    call: ({ supabase, tenantId, input: i }) =>
      supabase.rpc("reservation_confirm", {
        p_tenant_id: tenantId,
        p_id: i.id,
        ...(i.table_id ? { p_table_id: i.table_id } : {}),
      }),
  });
}

export async function declineReservation(slug: string, input: unknown): Write {
  return runReservationWrite({
    slug,
    input,
    schema: declineReservationInputSchema,
    call: ({ supabase, tenantId, input: i }) =>
      supabase.rpc("reservation_decline", {
        p_tenant_id: tenantId,
        p_id: i.id,
        p_reason: i.reason,
      }),
  });
}

export async function assignReservationTable(slug: string, input: unknown): Write {
  return runReservationWrite({
    slug,
    input,
    schema: assignTableInputSchema,
    call: ({ supabase, tenantId, input: i }) =>
      supabase.rpc("reservation_assign_table", {
        p_tenant_id: tenantId,
        p_id: i.id,
        p_table_id: i.table_id,
      }),
  });
}

export async function changeReservation(slug: string, input: unknown): Write {
  return runReservationWrite({
    slug,
    input,
    schema: changeReservationInputSchema,
    call: ({ supabase, tenantId, input: i }) =>
      supabase.rpc("reservation_change", {
        p_tenant_id: tenantId,
        p_id: i.id,
        ...(i.starts_at ? { p_starts_at: i.starts_at } : {}),
        ...(i.party ? { p_party: i.party } : {}),
      }),
  });
}

/**
 * Seat the guests. The result's `table_id` is the table to open; `table_occupied` (detail: the table
 * label) when the table still has an open order. The order opens in the same function only for roles
 * that may open orders (waiter, manager, owner).
 */
export async function markArrived(slug: string, input: unknown): Write {
  return runReservationWrite({
    slug,
    input,
    schema: reservationIdInputSchema,
    call: ({ supabase, tenantId, input: i }) =>
      supabase.rpc("reservation_arrived", { p_tenant_id: tenantId, p_id: i.id }),
  });
}

/** Allowed from start time + 15 minutes (`too_early` before). */
export async function markNoShow(slug: string, input: unknown): Write {
  return runReservationWrite({
    slug,
    input,
    schema: reservationIdInputSchema,
    call: ({ supabase, tenantId, input: i }) =>
      supabase.rpc("reservation_no_show", { p_tenant_id: tenantId, p_id: i.id }),
  });
}

export async function cancelReservation(slug: string, input: unknown): Write {
  return runReservationWrite({
    slug,
    input,
    schema: cancelReservationInputSchema,
    call: ({ supabase, tenantId, input: i }) =>
      supabase.rpc("reservation_cancel", { p_tenant_id: tenantId, p_id: i.id, p_reason: i.reason }),
  });
}

/**
 * "Erase guest details" (spec 007 AC 6): owner and manager only, for a booking that has ended or is cancelled,
 * declined or no-show (RS012 otherwise). The function erases the booking's personal fields and redacts its
 * messages; it queues no guest message, so there is no `deliver` and nothing to tell the guest.
 */
export async function eraseReservationGuest(slug: string, input: unknown): Write {
  const res = await runGuarded({
    slug,
    input,
    schema: reservationIdInputSchema,
    roles: RESERVATION_ERASE_ROLES,
    row: reservationWriteResultSchema,
    call: ({ supabase, tenantId, input: i }) =>
      supabase.rpc("reservation_erase_guest", {
        p_tenant_id: tenantId,
        p_reservation_id: i.id,
      }),
  });
  if (!res.ok) return res;
  const { row } = res.data;
  return {
    ok: true,
    data: {
      id: row.id,
      status: row.status,
      table_id: row.table_id,
      starts_at: row.starts_at,
      messageNotSent: null,
    },
  };
}

/** Owner and manager only. */
export async function updateReservationSettings(
  slug: string,
  input: unknown,
): Promise<ReservationActionResult<ReservationSettings>> {
  const res = await runGuarded({
    slug,
    input,
    schema: updateReservationSettingsInputSchema,
    roles: RESERVATION_SETTINGS_ROLES,
    row: reservationSettingsSchema,
    call: ({ supabase, tenantId, input: i }) =>
      supabase.rpc("reservation_update_settings", {
        p_tenant_id: tenantId,
        p_duration: i.duration,
        p_min_lead: i.min_lead,
        p_horizon_days: i.horizon_days,
        p_max_party: i.max_party,
        p_auto_confirm_max: i.auto_confirm_max,
        p_accepting: i.accepting,
      }),
  });
  return res.ok ? { ok: true, data: res.data.row } : res;
}

// ------------------------------------------------------------------ reads for client refetch
export async function getStaffDayAction(slug: string, day?: string): Promise<StaffDaySnapshot> {
  return getStaffDay(slug, day);
}

export async function getStaffAvailabilityAction(
  slug: string,
  query: unknown,
): Promise<ReservationActionResult<AvailabilitySlot[]>> {
  return getStaffAvailability(slug, query);
}

export async function getFreeTablesAction(
  slug: string,
  query: unknown,
): Promise<ReservationActionResult<FreeTable[]>> {
  return getFreeTables(slug, query);
}

/** The map badges again, for the live table map. Empty without the feature, the role or a session. */
export async function getReservedBadgesAction(slug: string): Promise<ReservedBadge[]> {
  return getReservedBadges(slug);
}
