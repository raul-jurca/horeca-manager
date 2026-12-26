import "server-only";
import { z } from "zod";
import {
  availabilitySlotSchema,
  dayInputSchema,
  freeTableSchema,
  freeTablesQuerySchema,
  idSchema,
  notificationSchema,
  notificationTemplateSchema,
  notifyChannelSchema,
  reservationSchema,
  reservationSettingsSchema,
  staffAvailabilityQuerySchema,
  type AvailabilitySlot,
  type FreeTable,
} from "@repo/shared";
import { localDayBounds, localDayString } from "@/lib/domain/reservations/day";
import { displayOutboxStatus, reservedBadges } from "@/lib/domain/reservations/outbox";
import { requireFeature } from "@/lib/plans/require-feature";
import { createClient } from "@/lib/supabase/server";
import { getMembership } from "@/lib/tenant/get-membership";
import { getTenantBySlug } from "@/lib/tenant/get-tenant";
import { reservationError, mapReservationError } from "./errors";
import { RESERVATION_FEATURE, RESERVATION_STAFF_ROLES } from "./run-reservation-action";
import type {
  MessageRow,
  ReservationActionResult,
  ReservedBadge,
  StaffDaySnapshot,
  StaffReservationRow,
  TableOption,
} from "./types";

/*
 * Staff reads for /pos/reservations (owner, manager, host, waiter; feature `reservations`). Request-time,
 * with the signed-in user's client, so RLS applies; never cached. The tenant comes from the route slug.
 * `requireFeature` throws a 403 for a wrong role or plan. Every select lists its columns (the table's
 * `manage_token_hash` is not granted).
 */

const RES_COLUMNS =
  "id,starts_at,ends_at,party,name,phone,email,notify_channel,note,status,table_id,source,erased_at";
const resRow = reservationSchema.pick({
  id: true,
  starts_at: true,
  ends_at: true,
  party: true,
  name: true,
  phone: true,
  email: true,
  notify_channel: true,
  note: true,
  status: true,
  table_id: true,
  source: true,
  erased_at: true,
});
const tableRow = z.object({
  id: idSchema,
  label: z.string(),
  seats: z.number().int(),
  archived_at: z.string().nullable(),
});
// Reservation messages only: the queue's push rows (spec 005) have no reservation and are not listed here.
const messageRow = notificationSchema
  .pick({
    id: true,
    status: true,
    attempts: true,
    last_error: true,
    created_at: true,
    updated_at: true,
    redacted_at: true,
  })
  .extend({
    reservation_id: idSchema,
    channel: notifyChannelSchema,
    template: notificationTemplateSchema,
  });
const MESSAGE_LIMIT = 100;

function fail(what: string, message: string): never {
  throw new Error(`Failed to load ${what}: ${message}`);
}

/**
 * One day of the reservations screen: the day's bookings (the tenant's local day, today by default),
 * every request still to confirm, the unsent messages oldest first (queued or sending for over 5
 * minutes shown as failed), the settings and the tables.
 */
export async function getStaffDay(slug: string, day?: string): Promise<StaffDaySnapshot> {
  const { tenant, role } = await requireFeature(slug, RESERVATION_FEATURE, RESERVATION_STAFF_ROLES);
  const supabase = await createClient();
  const now = new Date();
  const wanted = day === undefined ? undefined : dayInputSchema.safeParse(day);
  let localDay = localDayString(now.getTime(), tenant.timezone);
  let bounds: { from: string; to: string };
  try {
    bounds = localDayBounds(wanted?.success ? wanted.data : localDay, tenant.timezone);
    if (wanted?.success) localDay = wanted.data;
  } catch {
    bounds = localDayBounds(localDay, tenant.timezone); // an invalid day falls back to today
  }

  const [dayRows, requests, outbox, settings, tables] = await Promise.all([
    supabase
      .from("reservations")
      .select(RES_COLUMNS)
      .eq("tenant_id", tenant.id)
      .gte("starts_at", bounds.from)
      .lt("starts_at", bounds.to)
      .order("starts_at")
      .order("created_at"),
    supabase
      .from("reservations")
      .select(RES_COLUMNS)
      .eq("tenant_id", tenant.id)
      .eq("status", "requested")
      .gte("starts_at", now.toISOString()) // after its start a request leaves "To confirm" (spec AC 6)
      .order("starts_at"),
    supabase
      .from("notifications")
      .select(
        "id,reservation_id,channel,template,status,attempts,last_error,created_at,updated_at,redacted_at",
      )
      .eq("tenant_id", tenant.id)
      .not("reservation_id", "is", null)
      .in("status", ["queued", "sending", "held", "failed"])
      .order("created_at")
      .limit(MESSAGE_LIMIT),
    supabase.rpc("reservation_get_settings", { p_tenant_id: tenant.id }),
    supabase
      .from("dining_tables")
      .select("id,label,seats,archived_at")
      .eq("tenant_id", tenant.id)
      .order("seats")
      .order("label"),
  ]);
  if (dayRows.error) fail("reservations", dayRows.error.message);
  if (requests.error) fail("requests", requests.error.message);
  if (outbox.error) fail("messages", outbox.error.message);
  if (settings.error) fail("settings", settings.error.message);
  if (tables.error) fail("tables", tables.error.message);

  const tableRows = tableRow.array().parse(tables.data);
  const messages = messageRow.array().parse(outbox.data);
  const ids = [...new Set(messages.map((m) => m.reservation_id))];
  const related = new Map<string, MessageRow["reservation"]>();
  if (ids.length > 0) {
    const r = await supabase
      .from("reservations")
      .select("id,name,starts_at,phone")
      .eq("tenant_id", tenant.id)
      .in("id", ids);
    if (r.error) fail("message bookings", r.error.message);
    for (const x of resRow
      .pick({ id: true, name: true, starts_at: true, phone: true })
      .array()
      .parse(r.data)) {
      related.set(x.id, { name: x.name, starts_at: x.starts_at, phone: x.phone });
    }
  }
  const nowMs = now.getTime();
  const messageRows: MessageRow[] = messages.map((m) => ({
    ...m,
    status: displayOutboxStatus(
      { status: m.status, created_at: m.created_at, updated_at: m.updated_at },
      nowMs,
    ),
    reservation: related.get(m.reservation_id) ?? null,
  }));

  return {
    tenantId: tenant.id,
    timezone: tenant.timezone,
    role,
    day: localDay,
    serverTime: now.toISOString(),
    reservations: resRow.array().parse(dayRows.data) satisfies StaffReservationRow[],
    toConfirm: resRow.array().parse(requests.data),
    messages: messageRows,
    settings: reservationSettingsSchema.parse(settings.data),
    // spec 006 AC 17: an archived table is on no picker, but its label stays readable on past bookings
    tables: tableRows
      .filter((t) => t.archived_at === null)
      .map(({ id, label, seats }) => ({ id, label, seats })) satisfies TableOption[],
    archivedTables: tableRows
      .filter((t) => t.archived_at !== null)
      .map(({ id, label }) => ({ id, label })),
  };
}

/** Times of a day for staff (no min lead, no accepting switch); `exclude_id` leaves one booking out. */
export async function getStaffAvailability(
  slug: string,
  query: unknown,
): Promise<ReservationActionResult<AvailabilitySlot[]>> {
  const { tenant } = await requireFeature(slug, RESERVATION_FEATURE, RESERVATION_STAFF_ROLES);
  const q = staffAvailabilityQuerySchema.safeParse(query);
  if (!q.success) return { ok: false, error: reservationError("invalid_input") };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("reservation_staff_availability", {
    p_tenant_id: tenant.id,
    p_day: q.data.day,
    p_party: q.data.party,
    ...(q.data.exclude_id ? { p_exclude_id: q.data.exclude_id } : {}),
  });
  if (error) return { ok: false, error: mapReservationError(error) };
  const rows = availabilitySlotSchema.array().safeParse(data ?? []);
  return rows.success
    ? { ok: true, data: rows.data }
    : { ok: false, error: reservationError("internal") };
}

/** Tables that fit a party and are free for the range, smallest first. */
export async function getFreeTables(
  slug: string,
  query: unknown,
): Promise<ReservationActionResult<FreeTable[]>> {
  const { tenant } = await requireFeature(slug, RESERVATION_FEATURE, RESERVATION_STAFF_ROLES);
  const q = freeTablesQuerySchema.safeParse(query);
  if (!q.success) return { ok: false, error: reservationError("invalid_input") };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("reservation_free_tables", {
    p_tenant_id: tenant.id,
    p_starts_at: q.data.starts_at,
    p_party: q.data.party,
    ...(q.data.exclude_id ? { p_exclude_id: q.data.exclude_id } : {}),
  });
  if (error) return { ok: false, error: mapReservationError(error) };
  const rows = freeTableSchema.array().safeParse(data ?? []);
  return rows.success
    ? { ok: true, data: rows.data }
    : { ok: false, error: reservationError("internal") };
}

/**
 * "Reserved hh:mm" badges of the table map: a booked booking on a table that starts within the next
 * `duration` minutes. A read under the feature: without the feature, the role or a session it returns
 * an empty list, never an error (a Service-plan /pos shows no badge). Call it behind <Suspense>.
 */
export async function getReservedBadges(slug: string): Promise<ReservedBadge[]> {
  const tenant = await getTenantBySlug(slug);
  const membership = await getMembership(tenant.id);
  if (
    !membership ||
    !membership.features.includes(RESERVATION_FEATURE) ||
    !(RESERVATION_STAFF_ROLES as readonly string[]).includes(membership.role)
  ) {
    return [];
  }
  const supabase = await createClient();
  const settings = await supabase.rpc("reservation_get_settings", { p_tenant_id: tenant.id });
  if (settings.error) {
    console.error("reserved badges: settings read failed");
    return [];
  }
  const parsed = reservationSettingsSchema.safeParse(settings.data);
  if (!parsed.success) return [];
  const now = Date.now();
  const horizon = new Date(now + parsed.data.duration * 60_000).toISOString();
  const { data, error } = await supabase
    .from("reservations")
    .select("table_id,starts_at,ends_at")
    .eq("tenant_id", tenant.id)
    .eq("status", "booked")
    .not("table_id", "is", null)
    .lte("starts_at", horizon)
    .gt("ends_at", new Date(now).toISOString());
  if (error) {
    console.error("reserved badges: read failed");
    return [];
  }
  const rows = z
    .array(z.object({ table_id: idSchema.nullable(), starts_at: z.string(), ends_at: z.string() }))
    .safeParse(data);
  if (!rows.success) return [];
  return [...reservedBadges(rows.data, now, parsed.data.duration)].map(([tableId, startsAt]) => ({
    tableId,
    startsAt,
  }));
}
