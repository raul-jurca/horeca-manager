import { z } from "zod";
import {
  ADMIN_LIST_MAX_LIMIT,
  ADMIN_LIST_PAGE_SIZE,
  INVITE_ROLES,
  INVITE_STATES,
  ISO_4217_CODES,
  OWNER_STATES,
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

/** One row of `admin_list_tenants()`: the tenant, its plan and its whole money format. */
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
}) satisfies z.ZodType<Functions["admin_list_tenants"]["Returns"][number]>;
export type AdminTenantRow = z.infer<typeof adminTenantRowSchema>;

/**
 * One restaurant on its details page, read by id from `tenants` (the columns every signed-in user may read;
 * `created_at` is not one of them). The list row without the list-only columns.
 */
export const adminTenantDetailSchema = adminTenantRowSchema.omit({
  created_at: true,
  owner_state: true,
  total_count: true,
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

/** Input of `admin_list_tenants`: search by name or slug, 50 rows per page, oldest first. */
export const adminListTenantsInputSchema = z.object({
  search: z.string().trim().max(80).optional(),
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
