import { z } from "zod";
import {
  ADMIN_LIST_MAX_LIMIT,
  ADMIN_LIST_PAGE_SIZE,
  BILLING_FILTERS,
  BILLING_PERIODS,
  BILLING_STATES,
  DEACTIVATION_REASON_MAX,
  INVITE_ROLES,
  INVITE_STATES,
  ISO_4217_CODES,
  OWNER_STATES,
  TENANT_STATUS_FILTERS,
  USAGE_HISTORY_MAX_MONTHS,
} from "../constants";
import type { Database } from "../db.types";
import { idSchema, timestampSchema } from "./common";
import {
  currencyCodeSchema,
  tenantCountrySchema,
  tenantMoneyFormatSchema,
  tenantSlugSchema,
  timezoneSchema,
} from "./tenant";
import { planCodeSchema } from "../plans";

type Functions = Database["public"]["Functions"];
/**
 * The generated types of set-returning functions mark every column non-null, even where the SQL returns
 * null. The schemas below are checked against the generated row with nulls allowed.
 */
type NullableRow<T> = { [K in keyof T]: T[K] | null };

/** An ISO 4217 code that `set_tenant_currency` accepts. */
export const isoCurrencyCodeSchema = currencyCodeSchema.refine(
  (c) => ISO_4217_CODES.includes(c),
  "Unknown currency code",
);

/**
 * Input of the `setTenantCurrency` Server Action (platform admin only). The tenant id comes from the admin
 * page the admin is looking at (the admin has no tenant route); the function re-checks the role.
 */
export const setTenantCurrencyInputSchema = z.object({
  tenant_id: idSchema,
  currency: isoCurrencyCodeSchema,
});
export type SetTenantCurrencyInput = z.infer<typeof setTenantCurrencyInputSchema>;

/** A calendar date as Postgres prints it: `YYYY-MM-DD`. Dates are strings end to end (spec 009 amendment 3, AC 3). */
export const isoDateSchema = z.iso.date();

/**
 * The date an admin types as the next billing date: ISO, from 2000-01-01 to 2100-12-31 (the database refuses others
 * with `invalid_input`, detail `next_billing_on`). Strings compare in date order, so no `Date` is built.
 */
export const billingDateInputSchema = isoDateSchema.refine(
  (d) => d >= "2000-01-01" && d <= "2100-12-31",
  "Pick a date between 2000 and 2100",
);

/** The derived billing state (`private.billing_state`): never stored. */
export const billingStateSchema = z.enum(BILLING_STATES);
export const billingPeriodSchema = z.enum(BILLING_PERIODS);

/**
 * One row of `admin_list_tenants()`: the tenant, its plan, its whole money format, and (amendment 3) its billing, its
 * `deactivated_at` and the derived billing state. `billing_days`: days late when overdue, days ahead when due soon or ok,
 * null for complimentary and not set.
 */
export const adminTenantRowSchema = z.object({
  id: idSchema,
  name: z.string(),
  slug: tenantSlugSchema,
  timezone: z.string(),
  plan_code: planCodeSchema,
  is_demo: z.boolean(),
  created_at: z.string(),
  /** has_owner: a member with role owner; invite_open: no owner but an open, unexpired invite; else no_owner. */
  owner_state: z.enum(OWNER_STATES),
  /** Rows matching the search (all pages), for the pager. */
  total_count: z.number().int().nonnegative(),
  // the six money format columns, validated like `tenantMoneyFormatSchema`
  ...tenantMoneyFormatSchema.shape,
  billing_period: billingPeriodSchema.nullable(),
  next_billing_on: isoDateSchema.nullable(),
  billing_anchor_day: z.number().int().min(1).max(31).nullable(),
  complimentary: z.boolean(),
  deactivated_at: timestampSchema.nullable(),
  billing_state: billingStateSchema,
  billing_days: z.number().int().nonnegative().nullable(),
}) satisfies z.ZodType<NullableRow<Functions["admin_list_tenants"]["Returns"][number]>>;
export type AdminTenantRow = z.infer<typeof adminTenantRowSchema>;

/**
 * One restaurant on its details page, read by id from `tenants` (the columns every signed-in user may read;
 * `created_at` is not one of them). The list row without the list-only columns.
 */
export const adminTenantDetailSchema = adminTenantRowSchema.omit({
  created_at: true,
  owner_state: true,
  total_count: true,
  // no client may read these columns: `admin_get_tenant` returns them (`adminTenantBillingDetailSchema`)
  billing_period: true,
  next_billing_on: true,
  billing_anchor_day: true,
  complimentary: true,
  deactivated_at: true,
  billing_state: true,
  billing_days: true,
});
export type AdminTenantDetail = z.infer<typeof adminTenantDetailSchema>;

/** What `set_tenant_currency` returns: the tenant's money format after the change. */
export const setTenantCurrencyResultSchema = tenantMoneyFormatSchema;
export type SetTenantCurrencyResult = z.infer<typeof setTenantCurrencyResultSchema>;

/** Platform admin sign-in form (`adminSignIn`). `next` is read separately and sanitised on the server. */
export const adminSignInSchema = z.object({
  email: z.email().max(320),
  password: z.string().min(1).max(200),
});
export type AdminSignInInput = z.infer<typeof adminSignInSchema>;

/** Password re-auth form (`adminReauth`). The email is the signed-in user's, never a form field. */
export const adminReauthSchema = z.object({ password: z.string().min(1).max(200) });
export type AdminReauthInput = z.infer<typeof adminReauthSchema>;

// ------------------------------------------------------------------ amendment 2 (009b2)

/** Restaurant name: 1 to 80 characters after trimming (`admin_create_tenant`, `admin_update_tenant`). */
export const adminTenantNameSchema = z.string().trim().min(1).max(80);

/** `^[a-z0-9]+(-[a-z0-9]+)*$`, 3 to 40 characters. Reserved and taken slugs are the database's call. */
export const adminSlugSchema = z
  .string()
  .min(3)
  .max(40)
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "Use lowercase letters, digits and single hyphens");

/** Input of `admin_create_tenant`. The plan has no default: the admin picks one. */
export const adminCreateTenantInputSchema = z.object({
  name: adminTenantNameSchema,
  slug: adminSlugSchema,
  timezone: timezoneSchema,
  currency: isoCurrencyCodeSchema,
  plan_code: planCodeSchema,
  /** The default country of phone numbers (`tenants.country`, spec 004). */
  country: tenantCountrySchema.default("RO"),
});
export type AdminCreateTenantInput = z.infer<typeof adminCreateTenantInputSchema>;

/** Input of `admin_update_tenant`. The slug cannot change. */
export const adminUpdateTenantInputSchema = z.object({
  tenant_id: idSchema,
  name: adminTenantNameSchema,
  timezone: timezoneSchema,
  /** Omitted keeps the current country. */
  country: tenantCountrySchema.optional(),
});
export type AdminUpdateTenantInput = z.infer<typeof adminUpdateTenantInputSchema>;

/** Input of `admin_delete_tenant`: only an empty restaurant can be deleted (`tenant_not_empty`). */
export const adminDeleteTenantInputSchema = z.object({ tenant_id: idSchema });
export type AdminDeleteTenantInput = z.infer<typeof adminDeleteTenantInputSchema>;

/** Input of `admin_invite_owner`. The email is trimmed and lower-cased, like the database stores it. */
export const adminInviteOwnerInputSchema = z.object({
  tenant_id: idSchema,
  email: z.string().trim().toLowerCase().pipe(z.email().max(320)),
});
export type AdminInviteOwnerInput = z.infer<typeof adminInviteOwnerInputSchema>;

/** Input of `admin_revoke_invite` and `admin_reissue_invite`. */
export const adminInviteIdInputSchema = z.object({ invite_id: idSchema });
export type AdminInviteIdInput = z.infer<typeof adminInviteIdInputSchema>;

/** Input of `admin_set_tenant_plan`. */
export const adminSetTenantPlanInputSchema = z.object({
  tenant_id: idSchema,
  plan_code: planCodeSchema,
});
export type AdminSetTenantPlanInput = z.infer<typeof adminSetTenantPlanInputSchema>;

/**
 * Input of `admin_list_tenants`: search by name or slug, 50 rows per page, oldest first. `status` and `billing` are the
 * filters of amendment 3; omitted means all (the admin page asks for `active` by default).
 */
export const adminListTenantsInputSchema = z.object({
  search: z.string().trim().max(80).optional(),
  status: z.enum(TENANT_STATUS_FILTERS).optional(),
  billing: z.enum(BILLING_FILTERS).optional(),
  limit: z.number().int().min(1).max(ADMIN_LIST_MAX_LIMIT).default(ADMIN_LIST_PAGE_SIZE),
  offset: z.number().int().min(0).default(0),
});
export type AdminListTenantsInput = z.input<typeof adminListTenantsInputSchema>;

/** What `admin_create_tenant` and `admin_update_tenant` return: the `tenants` row. */
export const adminTenantResultSchema = z.object({
  id: idSchema,
  name: z.string(),
  slug: tenantSlugSchema,
  timezone: z.string(),
  plan_code: planCodeSchema,
  is_demo: z.boolean(),
  created_at: timestampSchema,
  updated_at: timestampSchema,
  ...tenantMoneyFormatSchema.shape,
});
export type AdminTenantResult = z.infer<typeof adminTenantResultSchema>;

/** The state of an invite as `admin_list_invites` computes it. */
export const inviteStateSchema = z.enum(INVITE_STATES);

/** What `admin_invite_owner`, `admin_revoke_invite` and `admin_reissue_invite` return: the `tenant_invites` row. */
export const tenantInviteSchema = z.object({
  id: idSchema,
  tenant_id: idSchema,
  email: z.string(),
  /** Admin invites are owners; staff invites (spec 006) carry the other roles and show in `admin_list_invites`. */
  role: z.enum(INVITE_ROLES),
  invited_by: idSchema.nullable(),
  created_at: timestampSchema,
  updated_at: timestampSchema,
  sent_at: timestampSchema.nullable(),
  expires_at: timestampSchema.nullable(),
  accepted_at: timestampSchema.nullable(),
  revoked_at: timestampSchema.nullable(),
}) satisfies z.ZodType<Database["public"]["Tables"]["tenant_invites"]["Row"]>;
export type TenantInvite = z.infer<typeof tenantInviteSchema>;

/** One row of `admin_list_invites(tenant_id)`: the invite and its computed state (no `updated_at`). */
export const adminInviteRowSchema = tenantInviteSchema
  .omit({ updated_at: true })
  .extend({ state: inviteStateSchema }) satisfies z.ZodType<
  NullableRow<Functions["admin_list_invites"]["Returns"][number]>
>;
export type AdminInviteRow = z.infer<typeof adminInviteRowSchema>;

/**
 * One row of `admin_plan_usage(tenant_id)`: a plan with its limits (null = unlimited) next to the tenant's
 * current usage, repeated on every row. A plan is over the limit when `staff_count > max_staff` or
 * `area_count > max_areas` (null never is).
 */
export const adminPlanUsageRowSchema = z.object({
  plan_code: planCodeSchema,
  plan_name: z.string(),
  sort_order: z.number().int(),
  max_staff: z.number().int().nullable(),
  max_areas: z.number().int().nullable(),
  staff_count: z.number().int().nonnegative(),
  area_count: z.number().int().nonnegative(),
  is_current: z.boolean(),
}) satisfies z.ZodType<NullableRow<Functions["admin_plan_usage"]["Returns"][number]>>;
export type AdminPlanUsageRow = z.infer<typeof adminPlanUsageRowSchema>;

/** The limits of `plan` that the tenant's current usage already exceeds, for the "Change plan" warning. */
export function overLimits(
  row: Pick<AdminPlanUsageRow, "max_staff" | "max_areas" | "staff_count" | "area_count">,
): ("staff" | "areas")[] {
  const out: ("staff" | "areas")[] = [];
  if (row.max_staff !== null && row.staff_count > row.max_staff) out.push("staff");
  if (row.max_areas !== null && row.area_count > row.max_areas) out.push("areas");
  return out;
}

/** One row of `admin_tenant_audit(tenant_id)`, newest first, at most 20. `details` holds no secrets. */
export const adminAuditRowSchema = z.object({
  id: idSchema,
  admin_user_id: idSchema,
  action: z.string(),
  tenant_id: idSchema.nullable(),
  at: timestampSchema,
  details: z.record(z.string(), z.unknown()),
}) satisfies z.ZodType<
  Omit<NullableRow<Functions["admin_tenant_audit"]["Returns"][number]>, "details"> & {
    details: unknown;
  }
>;
export type AdminAuditRow = z.infer<typeof adminAuditRowSchema>;

/**
 * What `admin_send_invite(admin, invite)` returns: what the invite email needs. `sent_at` and `expires_at` are
 * set by the database (now, and 7 days later).
 */
export const adminSendInviteResultSchema = z.object({
  id: idSchema,
  email: z.string(),
  tenant_slug: tenantSlugSchema,
  tenant_name: z.string(),
  sent_at: timestampSchema,
  expires_at: timestampSchema,
}) satisfies z.ZodType<Functions["admin_send_invite"]["Returns"][number]>;
export type AdminSendInviteResult = z.infer<typeof adminSendInviteResultSchema>;

// ------------------------------------------------------------------ amendment 3 (009c1)

/**
 * Input of `admin_set_tenant_billing`. Three shapes are valid: complimentary (no period, no date), a period with a date,
 * or neither ("Billing not set"). The anchor day is the day of the date; the database computes it.
 */
export const adminSetTenantBillingInputSchema = z
  .object({
    tenant_id: idSchema,
    billing_period: billingPeriodSchema.nullable(),
    next_billing_on: billingDateInputSchema.nullable(),
    complimentary: z.boolean(),
  })
  .refine(
    (v) =>
      v.complimentary
        ? v.billing_period === null && v.next_billing_on === null
        : (v.billing_period === null) === (v.next_billing_on === null),
    "Set a period and a date together, or neither; a complimentary restaurant has neither",
  );
export type AdminSetTenantBillingInput = z.infer<typeof adminSetTenantBillingInputSchema>;

/** Input of `admin_mark_tenant_paid`: the date the admin saw, so a double click cannot move the date twice. */
export const adminMarkTenantPaidInputSchema = z.object({
  tenant_id: idSchema,
  expected_next_billing_on: isoDateSchema,
});
export type AdminMarkTenantPaidInput = z.infer<typeof adminMarkTenantPaidInputSchema>;

/** What `admin_set_tenant_billing` and `admin_mark_tenant_paid` return: the four billing fields after the write. */
export const adminTenantBillingResultSchema = z.object({
  billing_period: billingPeriodSchema.nullable(),
  next_billing_on: isoDateSchema.nullable(),
  billing_anchor_day: z.number().int().min(1).max(31).nullable(),
  complimentary: z.boolean(),
}) satisfies z.ZodType<NullableRow<Functions["admin_set_tenant_billing"]["Returns"][number]>>;
export type AdminTenantBillingResult = z.infer<typeof adminTenantBillingResultSchema>;

/**
 * `admin_get_tenant(tenant_id)`: the details page's reader for the fields no client may read, the derived state and the
 * latest "Mark as paid" from the audit log (null when never marked paid).
 */
export const adminTenantBillingDetailSchema = z.object({
  id: idSchema,
  slug: tenantSlugSchema,
  name: z.string(),
  created_at: timestampSchema,
  ...adminTenantBillingResultSchema.shape,
  deactivated_at: timestampSchema.nullable(),
  billing_state: billingStateSchema,
  billing_days: z.number().int().nonnegative().nullable(),
  last_paid_at: timestampSchema.nullable(),
  last_paid_by: idSchema.nullable(),
}) satisfies z.ZodType<NullableRow<Functions["admin_get_tenant"]["Returns"][number]>>;
export type AdminTenantBillingDetail = z.infer<typeof adminTenantBillingDetailSchema>;

/** Optional reason of a deactivation: trimmed, at most 200 characters; empty is none. */
export const deactivationReasonSchema = z
  .string()
  .trim()
  .max(DEACTIVATION_REASON_MAX)
  .transform((v) => (v === "" ? undefined : v))
  .optional();

/** Input of `admin_set_tenant_active`. */
export const adminSetTenantActiveInputSchema = z.object({
  tenant_id: idSchema,
  active: z.boolean(),
  reason: deactivationReasonSchema,
});
export type AdminSetTenantActiveInput = z.infer<typeof adminSetTenantActiveInputSchema>;

/** Input of `admin_tenant_deactivation_impact`: the restaurant the dialog is about. */
export const adminDeactivationImpactInputSchema = z.object({ tenant_id: idSchema });
export type AdminDeactivationImpactInput = z.infer<typeof adminDeactivationImpactInputSchema>;

/** `admin_tenant_deactivation_impact(tenant_id)`: what the confirmation dialog shows. Counts only. */
export const adminDeactivationImpactSchema = z.object({
  open_orders: z.number().int().nonnegative(),
  upcoming_bookings: z.number().int().nonnegative(),
  waiting_queue: z.number().int().nonnegative(),
  active_staff: z.number().int().nonnegative(),
}) satisfies z.ZodType<
  NullableRow<Functions["admin_tenant_deactivation_impact"]["Returns"][number]>
>;
export type AdminDeactivationImpact = z.infer<typeof adminDeactivationImpactSchema>;

/** `{ "<currency>": minor units }`: revenue per currency, never summed across currencies, tips excluded. */
export const revenueByCurrencySchema = z.record(
  z.string().regex(/^[A-Z]{3}$/),
  z.number().int().nonnegative(),
);
export type RevenueByCurrency = z.infer<typeof revenueByCurrencySchema>;

/** Input of `admin_usage`: one of the three windows, and optionally one restaurant. */
export const adminUsageInputSchema = z.object({
  days: z.union([z.literal(7), z.literal(30), z.literal(90)]),
  tenant_id: idSchema.optional(),
});
export type AdminUsageInput = z.infer<typeof adminUsageInputSchema>;

/**
 * One row of `admin_usage(days)`: the live counts of one restaurant over the last `days` service days ending today in
 * its time zone. Counts and sums only (no guest or staff names). `max_staff` null means unlimited.
 */
export const adminUsageRowSchema = z.object({
  tenant_id: idSchema,
  slug: tenantSlugSchema,
  name: z.string(),
  created_at: timestampSchema,
  plan_code: planCodeSchema,
  is_demo: z.boolean(),
  /** False while the restaurant is deactivated. */
  active: z.boolean(),
  complimentary: z.boolean(),
  billing_state: billingStateSchema,
  orders: z.number().int().nonnegative(),
  revenue: revenueByCurrencySchema,
  reservations: z.number().int().nonnegative(),
  queue_joins: z.number().int().nonnegative(),
  outbox_messages: z.number().int().nonnegative(),
  /** `{ "<status>": count }` of the outbox messages created in the window. */
  outbox_by_status: z.record(z.string(), z.number().int().nonnegative()),
  active_staff: z.number().int().nonnegative(),
  max_staff: z.number().int().nonnegative().nullable(),
  menu_items: z.number().int().nonnegative(),
  tables: z.number().int().nonnegative(),
  last_activity_at: timestampSchema.nullable(),
}) satisfies z.ZodType<
  Omit<NullableRow<Functions["admin_usage"]["Returns"][number]>, "revenue" | "outbox_by_status"> & {
    revenue: unknown;
    outbox_by_status: unknown;
  }
>;
export type AdminUsageRow = z.infer<typeof adminUsageRowSchema>;

/** Input of `admin_usage_history`: 1 to 24 months. */
export const adminUsageHistoryInputSchema = z.object({
  months: z.number().int().min(1).max(USAGE_HISTORY_MAX_MONTHS),
});
export type AdminUsageHistoryInput = z.infer<typeof adminUsageHistoryInputSchema>;

/** One month of `admin_usage_history(months)`, newest first; demo rows left out, deleted restaurants included. */
export const adminUsageHistoryRowSchema = z.object({
  /** The first day of the month (UTC). */
  month: isoDateSchema,
  restaurants: z.number().int().nonnegative(),
  orders: z.number().int().nonnegative(),
  reservations: z.number().int().nonnegative(),
  queue_joins: z.number().int().nonnegative(),
  outbox_messages: z.number().int().nonnegative(),
  revenue: revenueByCurrencySchema,
}) satisfies z.ZodType<
  Omit<NullableRow<Functions["admin_usage_history"]["Returns"][number]>, "revenue"> & {
    revenue: unknown;
  }
>;
export type AdminUsageHistoryRow = z.infer<typeof adminUsageHistoryRowSchema>;
