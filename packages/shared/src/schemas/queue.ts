import { z } from "zod";
import {
  NOTIFICATION_CHANNELS,
  ALL_NOTIFICATION_TEMPLATES,
  QUEUE_AVG_TURN_MAX,
  QUEUE_AVG_TURN_MIN,
  QUEUE_CALL_TIMEOUT_MAX,
  QUEUE_EVENT_ACTIONS,
  QUEUE_MAX_PARTY_MAX,
  QUEUE_MAX_WAITING_MAX,
  QUEUE_NAME_MAX,
  QUEUE_PARTY_MAX,
  QUEUE_REASON_MAX,
  QUEUE_SOURCES,
  QUEUE_LIVE_STATUSES,
  QUEUE_STATUSES,
  QUEUE_TOKEN_PATTERN,
} from "../constants";
import type { Database } from "../db.types";
import { idSchema, timestampSchema } from "./common";
import { isAllowedPushEndpoint, isValidAuth, isValidP256dh } from "../push";
import { phoneInputSchema } from "./reservations";

type Tables = Database["public"]["Tables"];
type Functions = Database["public"]["Functions"];
/** Set-returning functions: the generated types mark every column non-null, even where the SQL returns null. */
type NullableRow<T> = { [K in keyof T]: T[K] | null };

export const queueStatusSchema = z.enum(QUEUE_STATUSES);
export const queueSourceSchema = z.enum(QUEUE_SOURCES);
export const queueEventActionSchema = z.enum(QUEUE_EVENT_ACTIONS);
export const notificationChannelSchema = z.enum(NOTIFICATION_CHANNELS);
export const anyNotificationTemplateSchema = z.enum(ALL_NOTIFICATION_TEMPLATES);

/** The private link token (the `<token>` of `/r/[tenant]/queue/<token>`). */
export const queueTokenSchema = z.string().regex(QUEUE_TOKEN_PATTERN);
/** The guest's first name: trimmed, 1 to 30 characters, no control characters. */
export const queueNameSchema = z
  .string()
  .trim()
  .min(1)
  .max(QUEUE_NAME_MAX)
  .refine((v) => !/\p{Cc}/u.test(v), "No control characters");
/** `queue_entries.party`; the guest form limits it further to the tenant's `max_party`. */
export const queuePartySchema = z.number().int().min(1).max(QUEUE_PARTY_MAX);
/** A staff reason for a removal: 1 to 200 characters, trimmed, no control characters. */
export const queueReasonSchema = z
  .string()
  .trim()
  .min(1)
  .max(QUEUE_REASON_MAX)
  .refine((v) => !/\p{Cc}/u.test(v), "No control characters");

// ------------------------------------------------------------------ rows (what staff may read)
/** `queue_entries` as staff read it: every column (the token hash and the subscription are in another table). */
export const queueEntrySchema = z.object({
  id: idSchema,
  tenant_id: idSchema,
  name: queueNameSchema,
  party: queuePartySchema,
  /** E.164, staff only */
  phone: z
    .string()
    .regex(/^\+[1-9][0-9]{7,14}$/)
    .nullable(),
  area_id: idSchema.nullable(),
  source: queueSourceSchema,
  status: queueStatusSchema,
  /** An ordering key, not the place a person sees. */
  position: z.number().int(),
  table_id: idSchema.nullable(),
  joined_at: timestampSchema,
  called_at: timestampSchema.nullable(),
  closed_at: timestampSchema.nullable(),
  /** Set when the guest's name and phone were erased (spec 007 AC 1): the name is then the initials, the phone null. */
  erased_at: timestampSchema.nullable(),
  /** End of the opening-hours row it joined in (a demo entry: at most 30 minutes after joining). */
  expires_at: timestampSchema,
  created_by: idSchema.nullable(),
  created_at: timestampSchema,
  updated_at: timestampSchema,
}) satisfies z.ZodType<Tables["queue_entries"]["Row"]>;
export type QueueEntry = z.infer<typeof queueEntrySchema>;

export const queueEventSchema = z.object({
  id: idSchema,
  tenant_id: idSchema,
  entry_id: idSchema,
  /** The staff member's user id, `guest`, or `system` (lazy expiry). */
  actor: z.string(),
  action: queueEventActionSchema,
  details: z.record(z.string(), z.unknown()),
  at: timestampSchema,
}) satisfies z.ZodType<Omit<Tables["queue_events"]["Row"], "details"> & { details: unknown }>;
export type QueueEvent = z.infer<typeof queueEventSchema>;

export const queueSettingsSchema = z.object({
  tenant_id: idSchema,
  accepting: z.boolean(),
  max_waiting: z.number().int().min(1).max(QUEUE_MAX_WAITING_MAX),
  max_party: z.number().int().min(1).max(QUEUE_MAX_PARTY_MAX),
  avg_turn_minutes: z.number().int().min(QUEUE_AVG_TURN_MIN).max(QUEUE_AVG_TURN_MAX),
  call_timeout_minutes: z.number().int().min(1).max(QUEUE_CALL_TIMEOUT_MAX),
  created_at: timestampSchema,
  updated_at: timestampSchema,
}) satisfies z.ZodType<Tables["queue_settings"]["Row"]>;
export type QueueSettings = z.infer<typeof queueSettingsSchema>;

// ------------------------------------------------------------------ public function results
/** `queue_status(slug)`: the card and the join page. */
export const queueStatusResultSchema = z.object({
  /** Waiting groups that have not expired. */
  groups: z.number().int().min(0),
  accepting: z.boolean(),
  max_party: z.number().int().min(1).max(QUEUE_MAX_PARTY_MAX),
  /** Joining is allowed by the opening hours (a demo tenant: always). */
  open_now: z.boolean(),
}) satisfies z.ZodType<NullableRow<Functions["queue_status"]["Returns"][number]>>;
export type QueueStatusResult = z.infer<typeof queueStatusResultSchema>;

/** `queue_areas(slug)`: the options of the area preference. */
export const queueAreaSchema = z.object({ id: idSchema, name: z.string() }) satisfies z.ZodType<
  Functions["queue_areas"]["Returns"][number]
>;
export type QueueArea = z.infer<typeof queueAreaSchema>;

/**
 * `queue_eta_inputs(slug)`: the one input of the estimate function (apps/web/lib/domain/queue/eta.ts). `tables` are
 * ordered by capacity then id; `free_at` is null when free now, else the raw instant (the app clamps it to now + 5
 * minutes). `entries` are the waiting entries in order, `position` being the rank (1 = next).
 */
export const queueEtaInputsSchema = z.object({
  server_now: timestampSchema,
  avg_turn_minutes: z.number().int().min(QUEUE_AVG_TURN_MIN).max(QUEUE_AVG_TURN_MAX),
  tables: z.array(
    z.object({
      capacity: z.number().int().min(1),
      area_id: idSchema.nullable(),
      free_at: timestampSchema.nullable(),
    }),
  ),
  entries: z.array(
    z.object({
      party: queuePartySchema,
      area_id: idSchema.nullable(),
      position: z.number().int().min(1),
    }),
  ),
}) satisfies z.ZodType<
  Omit<Functions["queue_eta_inputs"]["Returns"][number], "tables" | "entries"> & {
    tables: unknown;
    entries: unknown;
  }
>;
export type QueueEtaInputsResult = z.infer<typeof queueEtaInputsSchema>;

/** `queue_live(slug, token)`: the only fields a guest link may show. The position is null unless waiting. */
export const queueLiveSchema = z.object({
  /** `ended` for an erased entry (spec 007 AC 5): no name, position or table. */
  status: z.enum(QUEUE_LIVE_STATUSES),
  queue_position: z.number().int().min(1).nullable(),
  groups_ahead: z.number().int().min(0).nullable(),
  party: queuePartySchema,
  name: queueNameSchema.nullable(),
  joined_at: timestampSchema,
  /** The table of a called or seated entry (null when called without a table). */
  table_label: z.string().nullable(),
  restaurant_name: z.string(),
  /** The restaurant's public phone (`tenants.phone`), null when none is set. Shown in the "temporarily closed" notice. */
  restaurant_phone: z.string().nullable(),
}) satisfies z.ZodType<NullableRow<Functions["queue_live"]["Returns"][number]>>;
export type QueueLive = z.infer<typeof queueLiveSchema>;

/** One row of `queue_screen(slug)`: a called group (with its table) or one of the next five waiting. */
export const queueScreenRowSchema = z.object({
  kind: z.enum(["called", "waiting"]),
  /** The first word of the name, at most 12 characters. */
  first_name: z.string().min(1).max(12),
  party: queuePartySchema,
  table_label: z.string().nullable(),
  queue_position: z.number().int().min(1).nullable(),
}) satisfies z.ZodType<NullableRow<Functions["queue_screen"]["Returns"][number]>>;
export type QueueScreenRow = z.infer<typeof queueScreenRowSchema>;

/** `queue_join`: the token is returned this once. Never an entry id. */
export const queueJoinResultSchema = z.object({
  token: queueTokenSchema,
  status: z.literal("waiting"),
  joined_at: timestampSchema,
}) satisfies z.ZodType<NullableRow<Functions["queue_join"]["Returns"][number]>>;
export type QueueJoinResult = z.infer<typeof queueJoinResultSchema>;

// ------------------------------------------------------------------ staff function results
/** One row of `queue_staff_list`: waiting (with a rank) and called entries, phone included. */
export const queueStaffRowSchema = z.object({
  id: idSchema,
  name: queueNameSchema,
  party: queuePartySchema,
  phone: z.string().nullable(),
  area_id: idSchema.nullable(),
  source: queueSourceSchema,
  status: z.enum(["waiting", "called"]),
  /** 1 = next; null for a called entry. */
  rank: z.number().int().min(1).nullable(),
  sort_key: z.number().int(),
  table_id: idSchema.nullable(),
  table_label: z.string().nullable(),
  joined_at: timestampSchema,
  called_at: timestampSchema.nullable(),
}) satisfies z.ZodType<NullableRow<Functions["queue_staff_list"]["Returns"][number]>>;
export type QueueStaffRow = z.infer<typeof queueStaffRowSchema>;

/** `queue_free_tables`: tables that fit and are free, smallest first; `reserved_at` for "Reserved 20:30". */
export const queueFreeTableSchema = z.object({
  table_id: idSchema,
  label: z.string(),
  seats: z.number().int().min(1),
  area_id: idSchema,
  reserved_at: timestampSchema.nullable(),
}) satisfies z.ZodType<NullableRow<Functions["queue_free_tables"]["Returns"][number]>>;
export type QueueFreeTable = z.infer<typeof queueFreeTableSchema>;

/** What call, seat, no-show, remove and move return (`public.queue_write_result`). */
export const queueWriteResultSchema = z.object({
  id: idSchema,
  status: queueStatusSchema,
  table_id: idSchema.nullable(),
  /** The outbox rows the call queued (at most one push), to hand to `deliver(ids)`. */
  notification_ids: z.array(idSchema),
}) satisfies z.ZodType<NullableRow<Database["public"]["CompositeTypes"]["queue_write_result"]>>;
export type QueueWriteResult = z.infer<typeof queueWriteResultSchema>;

/** `queue_add_walk_in`: the entry's private token, once, for the tracking QR. */
export const queueAddResultSchema = z.object({
  id: idSchema,
  status: z.literal("waiting"),
  token: queueTokenSchema,
}) satisfies z.ZodType<NullableRow<Database["public"]["CompositeTypes"]["queue_add_result"]>>;
export type QueueAddResult = z.infer<typeof queueAddResultSchema>;

/** The Realtime payload of `tenant:<id>:queue`: ids and status only. Clients refetch. */
export const queueRealtimePayloadSchema = z.object({
  id: idSchema,
  action: queueEventActionSchema,
  status: queueStatusSchema,
  table_id: idSchema.nullable(),
});
export type QueueRealtimePayload = z.infer<typeof queueRealtimePayloadSchema>;

// ------------------------------------------------------------------ inputs of the Server Actions
// The tenant id or slug comes from the route, never from these objects. The honeypot is the app's concern.

/** The guest join form: first name, party, optional phone (E.164 by the function), optional area. */
export const queueJoinInputSchema = z.object({
  name: queueNameSchema,
  party: queuePartySchema,
  phone: phoneInputSchema.nullable().optional(),
  area_id: idSchema.nullable().optional(),
});
export type QueueJoinInput = z.infer<typeof queueJoinInputSchema>;

/** A walk-in added by staff: the same fields. */
export const queueWalkInInputSchema = queueJoinInputSchema;

export const queueTokenInputSchema = z.object({ token: queueTokenSchema });

/** Web Push subscription as the browser gives it (`PushSubscription.toJSON()` keys); the validators are in push.ts. */
export const queueSubscribeInputSchema = z.object({
  token: queueTokenSchema,
  endpoint: z
    .string()
    .min(1)
    .max(2048)
    .refine(isAllowedPushEndpoint, "Not an allowed push endpoint"),
  p256dh: z.string().refine(isValidP256dh, "Invalid p256dh"),
  auth: z.string().refine(isValidAuth, "Invalid auth"),
});

export const queueEntryIdInputSchema = z.object({ id: idSchema });
export const queueCallInputSchema = z.object({
  id: idSchema,
  table_id: idSchema.nullable().optional(),
});
export const queueSeatInputSchema = z.object({ id: idSchema, table_id: idSchema });
export const queueNoShowInputSchema = z.object({ id: idSchema, confirmed: z.boolean().optional() });
export const queueRemoveInputSchema = z.object({ id: idSchema, reason: queueReasonSchema });
export const queueMoveInputSchema = z.object({ id: idSchema, direction: z.enum(["up", "down"]) });
export const queueFreeTablesQuerySchema = z.object({ party: queuePartySchema });

/** `queue_update_settings` (owner, manager). The same bounds as the column checks. */
export const updateQueueSettingsInputSchema = z.object({
  accepting: z.boolean(),
  max_waiting: queueSettingsSchema.shape.max_waiting,
  max_party: queueSettingsSchema.shape.max_party,
  avg_turn_minutes: queueSettingsSchema.shape.avg_turn_minutes,
  call_timeout_minutes: queueSettingsSchema.shape.call_timeout_minutes,
});
export type UpdateQueueSettingsInput = z.infer<typeof updateQueueSettingsInputSchema>;
