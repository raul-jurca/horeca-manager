import { z } from "zod";
import { GUEST_REQUEST_EXTRAS, GUEST_REQUEST_KINDS, GUEST_REQUEST_PAYMENTS } from "../constants";
import { idSchema, timestampSchema } from "./common";
import { TENANT_ROLES } from "./tenant";

/*
 * Spec 008 part 008c: the "To resolve" inbox. `requestsInboxSchema` is the document `requests_inbox(p_tenant_id)`
 * returns (migration 20270116000400); the input schemas are the Server Actions' inputs. A tenant id is never an
 * input: it comes from the route.
 */

export const guestRequestKindSchema = z.enum(GUEST_REQUEST_KINDS);
export const guestRequestExtraSchema = z.enum(GUEST_REQUEST_EXTRAS);
export const guestRequestPaymentSchema = z.enum(GUEST_REQUEST_PAYMENTS);

/** A request still in the inbox. `status` is the effective state: only `open` and `taken` are listed. */
export const inboxRequestSchema = z.object({
  id: idSchema,
  table_id: idSchema,
  table_label: z.string(),
  kind: guestRequestKindSchema,
  extras: z
    .array(guestRequestExtraSchema)
    .nullish()
    .transform((v) => v ?? []),
  payment: guestRequestPaymentSchema.nullable(),
  separate: z.boolean().nullable(),
  status: z.enum(["open", "taken"]),
  created_at: timestampSchema,
  taken_at: timestampSchema.nullable(),
  /** When the row leaves the inbox without a broadcast: the client hides it on a timer (AC 20). */
  expires_at: timestampSchema,
  taken_by: idSchema.nullable(),
  taken_by_name: z.string().nullable(),
  assigned_to: idSchema.nullable(),
  order_id: idSchema.nullable(),
  order_number: z.number().int().nullable(),
  order_total_minor: z.number().int().nullable(),
  currency: z.string().nullable(),
  /** Who opened the table's open order (for "Only my tables"). */
  opened_by: idSchema.nullable(),
  version: z.number().int(),
});
export type InboxRequest = z.output<typeof inboxRequestSchema>;

export const inboxReadyOrderSchema = z.object({
  order_id: idSchema,
  order_number: z.number().int(),
  table_id: idSchema,
  table_label: z.string(),
  ready_since: timestampSchema,
  opened_by: idSchema.nullable(),
  summary: z.object({
    lines: z.array(z.object({ name: z.string(), quantity: z.number().int() })),
    more: z.number().int(),
  }),
});
export type InboxReadyOrder = z.output<typeof inboxReadyOrderSchema>;

export const inboxRecentSchema = z.object({
  kind: z.enum(["request", "order"]),
  id: idSchema,
  at: timestampSchema,
  table_label: z.string(),
  request_kind: guestRequestKindSchema.nullable(),
  extras: z
    .array(guestRequestExtraSchema)
    .nullish()
    .transform((v) => v ?? []),
  order_number: z.number().int().nullable(),
  /** null: the system closed it, or it is a served order (order lines record no one). */
  resolved_by_name: z.string().nullable(),
  duration_seconds: z.number().int(),
});
export type InboxRecent = z.output<typeof inboxRecentSchema>;

export const inboxColleagueSchema = z.object({
  user_id: idSchema,
  display_name: z.string(),
  role: z.enum(TENANT_ROLES),
});
export type InboxColleague = z.output<typeof inboxColleagueSchema>;

export const requestsInboxSchema = z.object({
  now: timestampSchema,
  requests: z.array(inboxRequestSchema),
  ready_orders: z.array(inboxReadyOrderSchema),
  resolved_today: z.object({ requests: z.number().int(), orders: z.number().int() }),
  recent: z.array(inboxRecentSchema),
  colleagues: z.array(inboxColleagueSchema),
});
export type RequestsInbox = z.output<typeof requestsInboxSchema>;

/** The row the take, assign and done functions return (`guest_request_view`), reduced to what the screen reads. */
export const guestRequestRowSchema = z.object({
  id: idSchema,
  status: z.string(),
  version: z.number().int(),
  taken_by: idSchema.nullable(),
  assigned_to: idSchema.nullable(),
});
export type GuestRequestRow = z.output<typeof guestRequestRowSchema>;

const versionSchema = z.number().int().min(0);

export const requestTakeInputSchema = z.object({ id: idSchema });
export const requestAssignInputSchema = z.object({
  id: idSchema,
  assignee: idSchema,
  version: versionSchema,
});
export const requestDoneInputSchema = z.object({ id: idSchema, version: versionSchema });
export const requestServeReadyInputSchema = z.object({ order_id: idSchema });
