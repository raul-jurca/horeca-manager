"use server";

import { updateTag } from "next/cache";
import {
  adminDeactivationImpactInputSchema,
  adminDeactivationImpactSchema,
  adminMarkTenantPaidInputSchema,
  adminSetTenantActiveInputSchema,
  adminSetTenantBillingInputSchema,
  adminTenantBillingResultSchema,
  timestampSchema,
  type AdminDeactivationImpact,
  type AdminTenantBillingResult,
} from "@repo/shared";
import { adminRpc } from "@/lib/admin/admin-rpc";
import { mapAdminRpcError } from "@/lib/admin/errors";
import { getTenantSlug } from "@/lib/admin/tenant-slug";
import type { AdminActionResult } from "@/lib/auth/admin-types";
import { requireAdminResult } from "@/lib/auth/require-admin";
import { tenantCacheTags } from "@/lib/cache/tenant-tags";

/**
 * Billing and deactivation actions of the platform admin (spec 009 amendment 3, AC 6, 7, 13). Same shape as the
 * onboarding actions: `requireAdminResult` (session, role, re-auth token), a schema from `@repo/shared`, one
 * `admin_*` function through `adminRpc` (which adds the admin id and re-checks the role in the database, and writes the
 * audit row in the same transaction), then the cache tags. Expected errors are returned, never thrown. The tenant id
 * comes from the page; the slug for the tags is read from the database.
 */

// The generated types say `string`; the functions take null for "not set" and "no reason".
const NULL_TEXT = null as unknown as string;

/**
 * Set the billing: complimentary, or a period with the next billing date, or neither ("Billing not set").
 * Setting the same values again is a no-op in the database and writes no audit row. Nothing public reads these
 * fields, so no cache tag is dropped.
 */
export async function setTenantBilling(
  input: unknown,
): Promise<AdminActionResult<AdminTenantBillingResult>> {
  const guard = await requireAdminResult();
  if (!guard.ok) return guard;
  const parsed = adminSetTenantBillingInputSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "invalid_input" };

  const { data, error } = await adminRpc(guard.data, "admin_set_tenant_billing", {
    p_tenant_id: parsed.data.tenant_id,
    p_billing_period: parsed.data.billing_period ?? NULL_TEXT,
    p_next_billing_on: parsed.data.next_billing_on ?? NULL_TEXT,
    p_complimentary: parsed.data.complimentary,
  });
  if (error) return { ok: false, error: mapAdminRpcError(error.code) };
  const row = adminTenantBillingResultSchema.safeParse(data?.[0]);
  return row.success ? { ok: true, data: row.data } : { ok: false, error: "unavailable" };
}

/**
 * Mark as paid: one period after the stored date. The caller sends the date it showed, so a second click on the same
 * page is refused as `stale_billing` instead of moving the date twice.
 */
export async function markTenantPaid(
  input: unknown,
): Promise<AdminActionResult<AdminTenantBillingResult>> {
  const guard = await requireAdminResult();
  if (!guard.ok) return guard;
  const parsed = adminMarkTenantPaidInputSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "invalid_input" };

  const { data, error } = await adminRpc(guard.data, "admin_mark_tenant_paid", {
    p_tenant_id: parsed.data.tenant_id,
    p_expected_next_billing_on: parsed.data.expected_next_billing_on,
  });
  if (error) return { ok: false, error: mapAdminRpcError(error.code) };
  const row = adminTenantBillingResultSchema.safeParse(data?.[0]);
  return row.success ? { ok: true, data: row.data } : { ok: false, error: "unavailable" };
}

/**
 * Deactivate or reactivate (AC 8, 13). The database closes the restaurant's /manage sessions, sends the one plan
 * broadcast (open screens refresh and meet the gate) and writes the audit row; the demo restaurant is refused
 * (`tenant_is_demo`). This drops `tenant:<slug>` and `tenants`, the cached public reads and the sitemap. The proxy's
 * 30-second tenant cache is the known delay for public pages.
 */
export async function setTenantActive(
  input: unknown,
): Promise<AdminActionResult<{ deactivated_at: string | null }>> {
  const guard = await requireAdminResult();
  if (!guard.ok) return guard;
  const parsed = adminSetTenantActiveInputSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "invalid_input" };
  const { tenant_id, active, reason } = parsed.data;

  const tenant = await getTenantSlug(tenant_id);
  if (!tenant.ok) return tenant;
  const { data, error } = await adminRpc(guard.data, "admin_set_tenant_active", {
    p_tenant_id: tenant_id,
    p_active: active,
    // a reason is kept only for a deactivation
    p_reason: (active ? undefined : reason) ?? NULL_TEXT,
  });
  if (error) return { ok: false, error: mapAdminRpcError(error.code) };
  const at =
    data === null ? { success: true as const, data: null } : timestampSchema.safeParse(data);
  if (!at.success) return { ok: false, error: "unavailable" };

  for (const tag of tenantCacheTags({ id: tenant_id, slug: tenant.slug })) updateTag(tag);
  return { ok: true, data: { deactivated_at: at.data } };
}

/** The counts the deactivation dialog shows: open orders, upcoming bookings, waiting queue, active staff. */
export async function getTenantDeactivationImpact(
  input: unknown,
): Promise<AdminActionResult<AdminDeactivationImpact>> {
  const guard = await requireAdminResult();
  if (!guard.ok) return guard;
  const parsed = adminDeactivationImpactInputSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "invalid_input" };
  const { data, error } = await adminRpc(guard.data, "admin_tenant_deactivation_impact", {
    p_tenant_id: parsed.data.tenant_id,
  });
  if (error) return { ok: false, error: mapAdminRpcError(error.code) };
  const row = adminDeactivationImpactSchema.safeParse(data?.[0]);
  return row.success ? { ok: true, data: row.data } : { ok: false, error: "unavailable" };
}
