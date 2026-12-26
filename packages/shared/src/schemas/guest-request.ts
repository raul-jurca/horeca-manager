import { z } from "zod";
import {
  GUEST_REQUEST_EXTRAS,
  GUEST_REQUEST_KINDS,
  GUEST_REQUEST_PAYMENTS,
  TABLE_CODE_TOKEN_PATTERN,
} from "../constants";
import { idSchema, timestampSchema } from "./common";

/**
 * Spec 008 AC 1: the table code in `/r/<tenant>/t/<token>`, 128 random bits as 22 base64url characters. It is checked
 * with the same pattern as the database before the rate limiter runs, so a malformed value never costs a counter.
 */
export const tableCodeTokenSchema = z.string().regex(TABLE_CODE_TOKEN_PATTERN);

export const guestRequestKindSchema = z.enum(GUEST_REQUEST_KINDS);
export const guestRequestExtraSchema = z.enum(GUEST_REQUEST_EXTRAS);
export const guestRequestPaymentSchema = z.enum(GUEST_REQUEST_PAYMENTS);

/**
 * What a guest sends to make a request (AC 6, 12). Never a tenant, a table id or a price: the token names the table and
 * the route names the restaurant. `.strict()` so an extra field (a smuggled `tenant_id`, free text) is refused. The
 * extras are the four fixed items, each at most once (AC 8: no free text).
 */
export const guestRequestCreateInputSchema = z.discriminatedUnion("kind", [
  z.strictObject({ token: tableCodeTokenSchema, kind: z.literal("call") }),
  z.strictObject({
    token: tableCodeTokenSchema,
    kind: z.literal("bill"),
    payment: guestRequestPaymentSchema,
    separate: z.boolean(),
  }),
  z.strictObject({
    token: tableCodeTokenSchema,
    kind: z.literal("extras"),
    extras: z
      .array(guestRequestExtraSchema)
      .min(1)
      .max(GUEST_REQUEST_EXTRAS.length)
      .refine((v) => new Set(v).size === v.length, "Each item at most once"),
  }),
]);
export type GuestRequestCreateInput = z.infer<typeof guestRequestCreateInputSchema>;

/**
 * Cancel: the code and the kind only. The request id and its secret are in the guest's httpOnly cookie (AC 11), never in
 * what the browser sends.
 */
export const guestRequestCancelInputSchema = z.strictObject({
  token: tableCodeTokenSchema,
  kind: guestRequestKindSchema,
});
export type GuestRequestCancelInput = z.infer<typeof guestRequestCancelInputSchema>;

/** One row of `guest_request_create`: the request, and the one-time secret only when a new request was made. */
export const guestRequestCreateRowSchema = z.object({
  request_id: idSchema,
  kind: guestRequestKindSchema,
  status: z.enum(["open", "taken"]),
  extras: z.array(guestRequestExtraSchema).nullable(),
  payment: guestRequestPaymentSchema.nullable(),
  separate: z.boolean().nullable(),
  secret: z
    .string()
    .regex(/^[0-9a-f]{64}$/)
    .nullable(),
});

export const guestRequestCancelRowSchema = z.object({
  request_id: idSchema,
  status: z.literal("cancelled"),
});

/** One request of the table in `guest_request_status.requests` (effective state; no staff names). */
export const guestRequestLiveSchema = z.object({
  id: idSchema,
  kind: guestRequestKindSchema,
  status: z.enum(["open", "taken", "done"]),
  extras: z.array(guestRequestExtraSchema),
  payment: guestRequestPaymentSchema.nullable(),
  separate: z.boolean().nullable(),
  created_at: timestampSchema,
  done_at: timestampSchema.nullable(),
});
export type GuestRequestLive = z.infer<typeof guestRequestLiveSchema>;

/** The row of `guest_request_status` (the anon read the page polls). */
export const guestRequestStatusRowSchema = z.object({
  table_label: z.string(),
  restaurant_name: z.string(),
  feature_enabled: z.boolean(),
  accepting: z.boolean(),
  requests: z.array(guestRequestLiveSchema),
});
export type GuestRequestStatusRow = z.infer<typeof guestRequestStatusRowSchema>;

/** The cookie value of AC 11: `<request id>.<secret>`. */
export const guestRequestCookieValueSchema = z
  .string()
  .regex(/^[0-9a-fA-F-]{36}\.[0-9a-f]{64}$/)
  .transform((v) => {
    const [id = "", secret = ""] = v.split(".");
    return { id, secret };
  })
  .pipe(z.object({ id: idSchema, secret: z.string() }));

// ------------------------------------------------------------------ table codes in /manage/qr (spec 008 AC 4, 5)
/** One row of `manage_table_codes`: a table on the floor with its code. Owner and manager only. */
export const manageTableCodeSchema = z.object({
  table_id: idSchema,
  label: z.string(),
  area_id: idSchema.nullable(),
  area_name: z.string().nullable(),
  area_sort_order: z.number().int().nullable(),
  token: tableCodeTokenSchema,
  created_at: timestampSchema,
  replaced_at: timestampSchema.nullable(),
});
export type ManageTableCode = z.infer<typeof manageTableCodeSchema>;

/** Replace the code of one table. The tenant is the route's; the token is made by the database. */
export const replaceTableCodeInputSchema = z.strictObject({ table_id: idSchema });

/** What a replacement answers to the browser: never the new token (the page refreshes and shows it to the manager). */
export const replaceTableCodeResultSchema = z.object({
  table_id: idSchema,
  token: tableCodeTokenSchema,
  replaced_at: timestampSchema,
});
