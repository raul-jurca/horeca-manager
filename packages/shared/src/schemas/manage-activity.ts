import { z } from "zod";
import {
  ACTION_GROUPS,
  ACTIVITY_ACTOR_KINDS,
  ACTIVITY_CURSOR_ID_MAX,
  ACTIVITY_ENTITIES,
  ACTIVITY_SOURCES,
  ACTIVITY_WINDOW_MONTHS,
  type ActivitySource,
} from "../constants";
import type { Database } from "../db.types";
import { INT4_MAX, idSchema, timestampSchema } from "./common";

/**
 * The activity log of /manage (spec 006 amendment 1, part 006f): filters, cursor and result schemas of
 * `manage_activity_feed` and `manage_order_timeline` (migration 20270112000100). Both functions return `jsonb`, so the
 * generated types say `Json`; these schemas are the real contract. The tenant id comes from the route on the server,
 * never from the client. The database re-checks every filter and answers MG015 (`activity_invalid_filter`) to a bad one.
 */

type Functions = Database["public"]["Functions"];

// ---------------------------------------------------------------- cursor
/** What the feed returns as `next` and takes back as the cursor: the sort key of the last row of a page. */
export const activityCursorSchema = z
  .object({
    /** `occurred_at` of the row, to the microsecond. */
    t: timestampSchema,
    s: z.enum(ACTIVITY_SOURCES),
    /** Text id of the row: a zero-padded activity id, or a uuid. */
    id: z.string().min(1).max(ACTIVITY_CURSOR_ID_MAX),
  })
  .strict();
export type ActivityCursor = z.infer<typeof activityCursorSchema>;

const toBase64Url = (v: string) =>
  btoa(v).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
const fromBase64Url = (v: string) => atob(v.replaceAll("-", "+").replaceAll("_", "/"));

/** The opaque form the client sees: base64url of `{ t, s, id }`. */
export function encodeActivityCursor(cursor: ActivityCursor): string {
  return toBase64Url(JSON.stringify(activityCursorSchema.parse(cursor)));
}

/**
 * The cursor as a query parameter: a string that decodes to a valid cursor. Anything else (not base64url, not JSON, a
 * wrong key, an unknown source) is a validation error, so it never reaches the function.
 */
export const activityCursorTokenSchema = z
  .string()
  .max(512)
  .regex(/^[A-Za-z0-9_-]+$/)
  .transform((token, ctx): ActivityCursor => {
    try {
      const parsed = activityCursorSchema.safeParse(JSON.parse(fromBase64Url(token)));
      if (parsed.success) return parsed.data;
    } catch {
      // falls through to the issue below
    }
    ctx.addIssue({ code: "custom", message: "Invalid cursor" });
    return z.NEVER;
  });

// ---------------------------------------------------------------- filters
/** `from + 12 months`, in UTC (the database adds the interval in the session's UTC time zone). */
function addWindow(from: Date): Date {
  const d = new Date(from);
  d.setUTCMonth(d.getUTCMonth() + ACTIVITY_WINDOW_MONTHS);
  return d;
}

/**
 * The filters of the screen. `from` and `to` are instants (the page turns the tenant's local days into them), `to` is
 * exclusive. Both set: `from` before `to` and at most 12 months apart. `groups` is unset for "all", never empty.
 */
export const activityFiltersSchema = z
  .object({
    table_id: idSchema.optional(),
    /** The order's number, not its id. */
    order_number: z.number().int().min(1).max(INT4_MAX).optional(),
    /** A staff user, matched by id (also for removed members). */
    staff_id: idSchema.optional(),
    groups: z
      .array(z.enum(ACTION_GROUPS))
      .min(1)
      .refine((g) => new Set(g).size === g.length, "Duplicate group")
      .optional(),
    from: timestampSchema.optional(),
    to: timestampSchema.optional(),
  })
  .strict()
  .refine(
    (v) => {
      if (v.from === undefined || v.to === undefined) return true;
      const from = new Date(v.from);
      const to = new Date(v.to);
      return from < to && to <= addWindow(from);
    },
    {
      message: `From must be before to, at most ${ACTIVITY_WINDOW_MONTHS} months apart`,
      path: ["to"],
    },
  );
export type ActivityFilters = z.infer<typeof activityFiltersSchema>;

/** A page request: the filters plus the cursor of the previous page. */
export const activityFeedInputSchema = z
  .object({
    filters: activityFiltersSchema.default({}),
    cursor: activityCursorTokenSchema.optional(),
  })
  .strict();
export type ActivityFeedInput = z.infer<typeof activityFeedInputSchema>;

/** The RPC arguments of `manage_activity_feed` for a parsed input; unset filters are left out. */
export type ActivityFeedArgs = Functions["manage_activity_feed"]["Args"];
export function toActivityFeedArgs(tenantId: string, input: ActivityFeedInput): ActivityFeedArgs {
  const { filters, cursor } = input;
  const args: ActivityFeedArgs = { p_tenant_id: tenantId };
  if (filters.from !== undefined) args.p_from = filters.from;
  if (filters.to !== undefined) args.p_to = filters.to;
  if (filters.table_id !== undefined) args.p_table_id = filters.table_id;
  if (filters.order_number !== undefined) args.p_order_number = filters.order_number;
  if (filters.staff_id !== undefined) args.p_actor_user_id = filters.staff_id;
  if (filters.groups !== undefined) args.p_groups = [...filters.groups];
  if (cursor !== undefined) {
    args.p_cursor_at = cursor.t;
    args.p_cursor_source = cursor.s satisfies ActivitySource;
    args.p_cursor_id = cursor.id;
  }
  return args;
}

/** `manage_order_timeline(p_tenant_id, p_order_id)`. */
export const activityTimelineInputSchema = z.object({ order_id: idSchema }).strict();
export type ActivityTimelineInput = z.infer<typeof activityTimelineInputSchema>;
export type ActivityTimelineArgs = Functions["manage_order_timeline"]["Args"];

// ---------------------------------------------------------------- rows
/**
 * One row of the feed or a timeline, the same shape for the three sources.
 * - `id` is text (see the cursor); `action` is a `tenant_activity` action for `activity` rows and the action of the event
 *   table for `reservation` and `queue` rows (`arrived`, `seated`, ...).
 * - `actor_name` and `actor_role`: the snapshot at write time for `activity` rows; the current member's for the other two.
 *   Both null for system and guest, and for a user who is no longer a member (the UI says "Former staff").
 * - `actor_active`: whether a member actor is still an active member (the UI adds "(former staff)" when false); null for
 *   system, guest and admin rows.
 * - `table_label`: the label the table had when an `activity` row was written, the current label for the other two.
 * - `summary`: only the changed fields as `{ field: { from, to } }`, or plain values for an event; for reservation and
 *   queue rows, only the allowlisted details (`table_id`, `from_table_id`, `to_table_id`, `party`, `from_party`, `to_party`, `from_starts_at`, `to_starts_at`, `direction`,
 *   `reason`, `order_id`). Money is in minor units next to its `currency`.
 */
export const activityRowSchema = z
  .object({
    source: z.enum(ACTIVITY_SOURCES),
    id: z.string().min(1).max(ACTIVITY_CURSOR_ID_MAX),
    occurred_at: timestampSchema,
    actor_kind: z.enum(ACTIVITY_ACTOR_KINDS),
    actor_user_id: idSchema.nullable(),
    actor_name: z.string().nullable(),
    actor_role: z.string().nullable(),
    actor_active: z.boolean().nullable(),
    action: z.string().min(1),
    entity: z.enum(ACTIVITY_ENTITIES),
    order_id: idSchema.nullable(),
    order_number: z.number().int().positive().nullable(),
    table_id: idSchema.nullable(),
    table_label: z.string().nullable(),
    summary: z.record(z.string(), z.unknown()),
  })
  .strict();
export type ActivityRow = z.infer<typeof activityRowSchema>;

/** `manage_activity_feed` result: up to 50 rows, newest first, and the cursor of the next page (null on the last). */
export const activityFeedResultSchema = z
  .object({ rows: z.array(activityRowSchema).max(50), next: activityCursorSchema.nullable() })
  .strict();
export type ActivityFeedResult = z.infer<typeof activityFeedResultSchema>;

/**
 * `manage_order_timeline` result: the order, and its rows oldest first (its own rows plus the reservation or queue
 * events that seated it, joined on `details.order_id`). At most 500 rows; `truncated` when there were more.
 */
export const activityTimelineResultSchema = z
  .object({
    order: z
      .object({
        id: idSchema,
        number: z.number().int().positive(),
        status: z.enum(["open", "closed", "cancelled"]),
        table_id: idSchema,
        table_label: z.string().nullable(),
        opened_at: timestampSchema,
        closed_at: timestampSchema.nullable(),
      })
      .strict(),
    rows: z.array(activityRowSchema).max(500),
    truncated: z.boolean(),
  })
  .strict();
export type ActivityTimelineResult = z.infer<typeof activityTimelineResultSchema>;

// ---------------------------------------------------------------- staff filter list
/** `manage_activity_actors(p_tenant_id)` (migration 20270112000300). */
export type ActivityActorsArgs = Functions["manage_activity_actors"]["Args"];

/**
 * One person of the staff filter: a member actor of the last 12 months, also one who has been removed or turned off.
 * `name` and `role` are the latest snapshot of that user's log rows, else the current membership; both null for a former
 * member with no snapshot (the UI says "Former staff"). `active`: still an active member (the UI adds "(former staff)"
 * when false). No guests, system or platform admins. Ordered active first, then by name.
 */
export const activityActorSchema = z
  .object({
    user_id: idSchema,
    name: z.string().nullable(),
    role: z.string().nullable(),
    active: z.boolean(),
  })
  .strict();
export type ActivityActor = z.infer<typeof activityActorSchema>;

export const activityActorsResultSchema = z
  .object({ actors: z.array(activityActorSchema) })
  .strict();
export type ActivityActorsResult = z.infer<typeof activityActorsResultSchema>;
