import { z } from "zod";
import {
  ALL_NOTIFICATION_TEMPLATES,
  MANAGE_TOKEN_PATTERN,
  NOTIFICATION_CHANNELS,
  NOTIFICATION_STATUSES,
  NOTIFICATION_TEMPLATES,
  NOTIFY_CHANNELS,
  RESERVATION_AUTO_CONFIRM_MAX_MAX,
  RESERVATION_DURATION_MAX,
  RESERVATION_DURATION_MIN,
  RESERVATION_EVENT_ACTIONS,
  RESERVATION_LOOKUP_STATUSES,
  RESERVATION_HORIZON_DAYS_MAX,
  RESERVATION_MAX_PARTY_MAX,
  RESERVATION_MIN_LEAD_MAX,
  RESERVATION_NAME_MAX,
  RESERVATION_NOTE_MAX,
  RESERVATION_PARTY_MAX,
  RESERVATION_REASON_MAX,
  RESERVATION_SOURCES,
  RESERVATION_STATUSES,
  SLOT_REASONS,
} from "../constants";
import type { Database } from "../db.types";
import { idSchema, timestampSchema } from "./common";
import { tenantCountrySchema } from "./tenant";

type Tables = Database["public"]["Tables"];
type Functions = Database["public"]["Functions"];
/** Set-returning functions: the generated types mark every column non-null, even where the SQL returns null. */
type NullableRow<T> = { [K in keyof T]: T[K] | null };

export const reservationStatusSchema = z.enum(RESERVATION_STATUSES);
/** `reservation_lookup.status`: a booking status, or `ended` for an erased booking. */
export const reservationLookupStatusSchema = z.enum(RESERVATION_LOOKUP_STATUSES);
export const reservationSourceSchema = z.enum(RESERVATION_SOURCES);
export const notifyChannelSchema = z.enum(NOTIFY_CHANNELS);
export const notificationStatusSchema = z.enum(NOTIFICATION_STATUSES);
export const notificationTemplateSchema = z.enum(NOTIFICATION_TEMPLATES);
export const reservationEventActionSchema = z.enum(RESERVATION_EVENT_ACTIONS);
export const slotReasonSchema = z.enum(SLOT_REASONS);

/** `check (party between 1 and 99)`. The guest form limits it further to the tenant's `max_party`. */
export const partySchema = z.number().int().min(1).max(RESERVATION_PARTY_MAX);
/** The guest's name, trimmed by the function: 1 to 60 characters. */
export const guestNameSchema = z
  .string()
  .trim()
  .min(1)
  .max(RESERVATION_NAME_MAX)
  .refine((v) => !/\p{Cc}/u.test(v), "No control characters");
/** An optional note, at most 300 characters; blank becomes null. */
export const guestNoteSchema = z
  .string()
  .trim()
  .max(RESERVATION_NOTE_MAX)
  .refine((v) => !/[^\P{Cc}\n\r\t]/u.test(v), "No control characters");
/** A decline or cancel reason: 1 to 200 characters, trimmed. */
export const reservationReasonSchema = z.string().trim().min(1).max(RESERVATION_REASON_MAX);
/** A phone as the guest types it: digits, spaces and a leading `+` (normalised to E.164 by the function). */
export const phoneInputSchema = z
  .string()
  .trim()
  .min(1)
  .max(40)
  .regex(/^\+?[0-9 ]+$/, "Use digits, spaces and a leading +");
export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(254)
  .regex(/^[^\s@]+@[^\s@]+\.[^\s@]+$/, "Enter a valid email address");
/** The private link token (the `<token>` of `/r/[tenant]/book/<token>`). */
export const manageTokenSchema = z.string().regex(MANAGE_TOKEN_PATTERN);
/** A calendar day, `YYYY-MM-DD`. */
export const dayInputSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

// ------------------------------------------------------------------ rows (what staff may read)
/** `reservations` as staff read it: every column except `manage_token_hash`. */
export const reservationSchema = z.object({
  id: idSchema,
  tenant_id: idSchema,
  starts_at: timestampSchema,
  ends_at: timestampSchema,
  party: partySchema,
  name: z.string().min(1).max(RESERVATION_NAME_MAX),
  /** E.164. Null only once the booking is erased (`erased_at`): the name is then the initials. */
  phone: z
    .string()
    .regex(/^\+[1-9][0-9]{7,14}$/)
    .nullable(),
  email: z.string().nullable(),
  notify_channel: notifyChannelSchema,
  note: z.string().min(1).max(RESERVATION_NOTE_MAX).nullable(),
  status: reservationStatusSchema,
  /** Required for booked and seated, null for a request. */
  table_id: idSchema.nullable(),
  source: reservationSourceSchema,
  created_by: idSchema.nullable(),
  /** When a definer moved the booking to a final state (cancelled, declined, no_show, seated); null while open. */
  closed_at: timestampSchema.nullable(),
  /** Set when the guest's details were erased (spec 007 AC 1): phone, email and note are null, the name is the initials. */
  erased_at: timestampSchema.nullable(),
  created_at: timestampSchema,
  updated_at: timestampSchema,
}) satisfies z.ZodType<Omit<Tables["reservations"]["Row"], "manage_token_hash">>;
export type Reservation = z.infer<typeof reservationSchema>;

export const reservationEventSchema = z.object({
  id: idSchema,
  tenant_id: idSchema,
  reservation_id: idSchema,
  /** The staff member's user id, or `guest`. */
  actor: z.string(),
  action: reservationEventActionSchema,
  details: z.record(z.string(), z.unknown()),
  at: timestampSchema,
}) satisfies z.ZodType<Omit<Tables["reservation_events"]["Row"], "details"> & { details: unknown }>;
export type ReservationEvent = z.infer<typeof reservationEventSchema>;

export const reservationSettingsSchema = z.object({
  tenant_id: idSchema,
  duration: z.number().int().min(RESERVATION_DURATION_MIN).max(RESERVATION_DURATION_MAX),
  min_lead: z.number().int().min(0).max(RESERVATION_MIN_LEAD_MAX),
  horizon_days: z.number().int().min(1).max(RESERVATION_HORIZON_DAYS_MAX),
  max_party: z.number().int().min(1).max(RESERVATION_MAX_PARTY_MAX),
  auto_confirm_max: z.number().int().min(0).max(RESERVATION_AUTO_CONFIRM_MAX_MAX),
  accepting: z.boolean(),
  created_at: timestampSchema,
  updated_at: timestampSchema,
}) satisfies z.ZodType<Tables["reservation_settings"]["Row"]>;
export type ReservationSettings = z.infer<typeof reservationSettingsSchema>;

/**
 * `notifications` (the outbox). There is no rendered body: render the text in the app from `template`,
 * `params` and the reservation row.
 */
export const notificationSchema = z.object({
  id: idSchema,
  tenant_id: idSchema,
  /** Exactly one of `reservation_id` and `queue_entry_id` is set. */
  reservation_id: idSchema.nullable(),
  queue_entry_id: idSchema.nullable(),
  /** `push` rows (the queue) have the recipient `push`: the endpoint is never in this table. */
  channel: z.enum(NOTIFICATION_CHANNELS),
  /** Null once the row is redacted (`redacted_at`): the staff's Messages view shows "Address erased". */
  recipient: z.string().min(3).max(254).nullable(),
  template: z.enum(ALL_NOTIFICATION_TEMPLATES),
  params: z.record(z.string(), z.unknown()),
  status: notificationStatusSchema,
  attempts: z.number().int().min(0),
  last_error: z.string().max(500).nullable(),
  sent_at: timestampSchema.nullable(),
  /** Set when `recipient` and `params` were cleared (spec 007 AC 4). */
  redacted_at: timestampSchema.nullable(),
  created_at: timestampSchema,
  updated_at: timestampSchema,
}) satisfies z.ZodType<Omit<Tables["notifications"]["Row"], "params"> & { params: unknown }>;
export type Notification = z.infer<typeof notificationSchema>;

// ------------------------------------------------------------------ public function results
/** One row of `reservation_availability` and `reservation_staff_availability`. */
export const availabilitySlotSchema = z.object({
  starts_at: timestampSchema,
  /** The local wall-clock time in the tenant's zone, `HH:MM`. */
  local_time: z.string().regex(/^\d{2}:\d{2}$/),
  available: z.boolean(),
  /** null when available */
  reason: slotReasonSchema.nullable(),
}) satisfies z.ZodType<NullableRow<Functions["reservation_availability"]["Returns"][number]>>;
export type AvailabilitySlot = z.infer<typeof availabilitySlotSchema>;

/** `reservation_public_config(slug)`: what the booking page needs. */
export const publicConfigSchema = z.object({
  accepting: z.boolean(),
  max_party: z.number().int().min(1).max(RESERVATION_MAX_PARTY_MAX),
  /** Seats of the biggest table: "For more than N guests, please call". 0 when the tenant has no table. */
  biggest_table: z.number().int().min(0),
  horizon_days: z.number().int().min(1).max(RESERVATION_HORIZON_DAYS_MAX),
  duration: z.number().int().min(RESERVATION_DURATION_MIN).max(RESERVATION_DURATION_MAX),
  country: tenantCountrySchema,
}) satisfies z.ZodType<NullableRow<Functions["reservation_public_config"]["Returns"][number]>>;
export type PublicConfig = z.infer<typeof publicConfigSchema>;

/** `reservation_create_guest`: the token is returned this once. Never a reservation or table id. */
export const guestCreateResultSchema = z.object({
  token: manageTokenSchema,
  status: z.enum(["booked", "requested"]),
  starts_at: timestampSchema,
  notification_ids: z.array(idSchema),
}) satisfies z.ZodType<NullableRow<Functions["reservation_create_guest"]["Returns"][number]>>;
export type GuestCreateResult = z.infer<typeof guestCreateResultSchema>;

/** `reservation_lookup`: the only fields a guest link may show. */
export const reservationLookupSchema = z.object({
  starts_at: timestampSchema,
  ends_at: timestampSchema,
  party: partySchema,
  /** Null for an erased booking (`status` is then `ended`). */
  first_name: z.string().nullable(),
  status: reservationLookupStatusSchema,
  restaurant_name: z.string(),
  restaurant_phone: z.string().nullable(),
}) satisfies z.ZodType<NullableRow<Functions["reservation_lookup"]["Returns"][number]>>;
export type ReservationLookup = z.infer<typeof reservationLookupSchema>;

/** `reservation_free_tables`: tables that fit and are free for the range, smallest first. */
export const freeTableSchema = z.object({
  table_id: idSchema,
  label: z.string(),
  seats: z.number().int().min(1),
}) satisfies z.ZodType<Functions["reservation_free_tables"]["Returns"][number]>;
export type FreeTable = z.infer<typeof freeTableSchema>;

/** What every staff writer returns (`public.reservation_write_result`). */
export const reservationWriteResultSchema = z.object({
  id: idSchema,
  status: reservationStatusSchema,
  table_id: idSchema.nullable(),
  starts_at: timestampSchema,
  /** The outbox rows the call queued, to hand to `deliver(ids)`. */
  notification_ids: z.array(idSchema),
}) satisfies z.ZodType<
  NullableRow<Database["public"]["CompositeTypes"]["reservation_write_result"]>
>;
export type ReservationWriteResult = z.infer<typeof reservationWriteResultSchema>;

/** The Realtime payload of `tenant:<id>:reservations`: no name, phone, email or note. Clients refetch. */
export const reservationRealtimePayloadSchema = z.object({
  id: idSchema,
  action: reservationEventActionSchema,
  status: reservationStatusSchema,
  starts_at: timestampSchema,
  table_id: idSchema.nullable(),
});
export type ReservationRealtimePayload = z.infer<typeof reservationRealtimePayloadSchema>;

// ------------------------------------------------------------------ inputs of the Server Actions
// The tenant id or slug comes from the route, never from these objects.

/** Time of the booking: an ISO instant taken from an availability row. */
const startsAtSchema = timestampSchema;

const contactRefinement = (v: { channel: string; email?: string | null }) =>
  v.channel !== "email" || (v.email !== undefined && v.email !== null && v.email !== "");

/** The guest booking form. The email is required when the channel is email. The honeypot is the app's concern. */
export const guestBookingInputSchema = z
  .object({
    starts_at: startsAtSchema,
    party: partySchema,
    name: guestNameSchema,
    phone: phoneInputSchema,
    email: emailSchema.nullable().optional(),
    channel: notifyChannelSchema,
    note: guestNoteSchema.nullable().optional(),
  })
  .refine(contactRefinement, { path: ["email"], message: "Email is required" });
export type GuestBookingInput = z.infer<typeof guestBookingInputSchema>;

/** `reservation_availability(slug, day, party)`. */
export const availabilityQuerySchema = z.object({ day: dayInputSchema, party: partySchema });
export type AvailabilityQuery = z.infer<typeof availabilityQuerySchema>;

/** The guest link actions: lookup and cancel. */
export const guestTokenInputSchema = z.object({ token: manageTokenSchema });

/** A booking made by staff (a phone call): the phone is required. The table is optional. */
export const staffBookingInputSchema = z
  .object({
    starts_at: startsAtSchema,
    party: partySchema,
    name: guestNameSchema,
    phone: phoneInputSchema,
    email: emailSchema.nullable().optional(),
    channel: notifyChannelSchema,
    note: guestNoteSchema.nullable().optional(),
    table_id: idSchema.nullable().optional(),
  })
  .refine(contactRefinement, { path: ["email"], message: "Email is required" });
export type StaffBookingInput = z.infer<typeof staffBookingInputSchema>;

export const confirmReservationInputSchema = z.object({
  id: idSchema,
  table_id: idSchema.nullable().optional(),
});
export const declineReservationInputSchema = z.object({
  id: idSchema,
  reason: reservationReasonSchema,
});
export const assignTableInputSchema = z.object({ id: idSchema, table_id: idSchema });
/** Change the time and/or party: at least one of them. */
export const changeReservationInputSchema = z
  .object({
    id: idSchema,
    starts_at: startsAtSchema.nullable().optional(),
    party: partySchema.nullable().optional(),
  })
  .refine((v) => v.starts_at != null || v.party != null, {
    path: ["starts_at"],
    message: "Change the time or the party",
  });
export const reservationIdInputSchema = z.object({ id: idSchema });
export const cancelReservationInputSchema = z.object({
  id: idSchema,
  reason: reservationReasonSchema,
});

/** Staff availability: the guest query plus a booking to leave out (rescheduling it). */
export const staffAvailabilityQuerySchema = z.object({
  day: dayInputSchema,
  party: partySchema,
  exclude_id: idSchema.nullable().optional(),
});
export const freeTablesQuerySchema = z.object({
  starts_at: startsAtSchema,
  party: partySchema,
  exclude_id: idSchema.nullable().optional(),
});

/** `reservation_update_settings` (owner, manager). The same bounds as the column checks. */
export const updateReservationSettingsInputSchema = z.object({
  duration: reservationSettingsSchema.shape.duration,
  min_lead: reservationSettingsSchema.shape.min_lead,
  horizon_days: reservationSettingsSchema.shape.horizon_days,
  max_party: reservationSettingsSchema.shape.max_party,
  auto_confirm_max: reservationSettingsSchema.shape.auto_confirm_max,
  accepting: z.boolean(),
});
export type UpdateReservationSettingsInput = z.infer<typeof updateReservationSettingsInputSchema>;
