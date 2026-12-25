import { z } from "zod";
import { ISO_4217_CODES } from "../constants";
import type { Database } from "../db.types";
import { idSchema } from "./common";
import { currencyCodeSchema, tenantMoneyFormatSchema, tenantSlugSchema } from "./tenant";
import { planCodeSchema } from "../plans";

type Functions = Database["public"]["Functions"];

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
  // the six money format columns, validated like `tenantMoneyFormatSchema`
  ...tenantMoneyFormatSchema.shape,
}) satisfies z.ZodType<Functions["admin_list_tenants"]["Returns"][number]>;
export type AdminTenantRow = z.infer<typeof adminTenantRowSchema>;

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
