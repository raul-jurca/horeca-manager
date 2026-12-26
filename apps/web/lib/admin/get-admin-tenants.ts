import "server-only";
import { cache } from "react";
import { forbidden, notFound } from "next/navigation";
import {
  ADMIN_ERROR_CODES,
  ADMIN_LIST_PAGE_SIZE,
  adminAuditRowSchema,
  adminInviteRowSchema,
  adminPlanUsageRowSchema,
  adminTenantBillingDetailSchema,
  adminTenantDetailSchema,
  adminTenantRowSchema,
  idSchema,
  type AdminAuditRow,
  type AdminInviteRow,
  type AdminPlanUsageRow,
  type AdminTenantBillingDetail,
  type AdminTenantDetail,
  type AdminTenantRow,
} from "@repo/shared";
import type { AdminContext } from "@/lib/auth/admin-types";
import { createClient } from "@/lib/supabase/server";
import { adminRpc } from "./admin-rpc";
import { pageOffset, type AdminListParams } from "./list-params";

/** The columns of `tenants` any signed-in user may read (no `created_at`). Never `select *`: it is denied. */
export const TENANT_DETAIL_COLUMNS =
  "id,slug,name,timezone,plan_code,is_demo,currency,currency_symbol,symbol_position,symbol_space,decimal_separator,thousands_separator";

/** A database error from an `admin_*` read: 42501 is a 403, anything else is the error boundary's. */
function fail(what: string, error: { code?: string; message: string }): never {
  if (error.code === ADMIN_ERROR_CODES.forbidden) forbidden();
  if (error.code === ADMIN_ERROR_CODES.not_found) notFound();
  throw new Error(`Failed to load ${what}: ${error.message}`);
}

export type AdminTenantPage = { rows: AdminTenantRow[]; total: number; page: number };

/**
 * One page of restaurants, oldest first, 50 per page, filtered by a search on name or slug
 * (`admin_list_tenants(search, status, billing, limit, offset)`, platform admin only: it raises 42501 for anyone
 * else). The status filter is Active unless the URL says otherwise; the billing filter is All.
 * Never cached (not even per request): the answer depends on the caller and the page must show a change at once.
 * Call `requireAdmin()` first; this is the data read, not the guard.
 */
export const getAdminTenants = async (
  ctx: AdminContext,
  { search, page, status, billing }: AdminListParams,
): Promise<AdminTenantPage> => {
  const { data, error } = await adminRpc(ctx, "admin_list_tenants", {
    p_search: search || undefined,
    p_status: status,
    p_billing: billing,
    p_limit: ADMIN_LIST_PAGE_SIZE,
    p_offset: pageOffset(page),
  });
  if (error) fail("tenants", error);
  const rows = adminTenantRowSchema.array().parse(data);
  return { rows, total: rows[0]?.total_count ?? 0, page };
};

/**
 * One restaurant by id, read straight from `tenants` (a platform admin reads every tenant's public
 * columns, so no function is needed and the 50-row list cap does not matter). A malformed or unknown id is
 * a 404.
 */
export const getAdminTenant = cache(async (id: string): Promise<AdminTenantDetail> => {
  const parsed = idSchema.safeParse(id);
  if (!parsed.success) notFound();
  const { data, error } = await (
    await createClient()
  )
    .from("tenants")
    .select(TENANT_DETAIL_COLUMNS)
    .eq("id", parsed.data)
    .maybeSingle();
  if (error) fail("tenant", error);
  if (!data) notFound();
  return adminTenantDetailSchema.parse(data);
});

/** The restaurant's owner invites with their computed state, newest first. */
export const getAdminInvites = async (
  ctx: AdminContext,
  tenantId: string,
): Promise<AdminInviteRow[]> => {
  const { data, error } = await adminRpc(ctx, "admin_list_invites", {
    p_tenant_id: idSchema.parse(tenantId),
  });
  if (error) fail("invites", error);
  return adminInviteRowSchema.array().parse(data);
};

/** The last 20 admin actions on the restaurant, newest first. */
export const getAdminAudit = async (
  ctx: AdminContext,
  tenantId: string,
): Promise<AdminAuditRow[]> => {
  const { data, error } = await adminRpc(ctx, "admin_tenant_audit", {
    p_tenant_id: idSchema.parse(tenantId),
  });
  if (error) fail("audit log", error);
  return adminAuditRowSchema.array().parse(data);
};

/** Every plan with its limits next to the restaurant's current staff and area counts. */
export const getAdminPlanUsage = async (
  ctx: AdminContext,
  tenantId: string,
): Promise<AdminPlanUsageRow[]> => {
  const { data, error } = await adminRpc(ctx, "admin_plan_usage", {
    p_tenant_id: idSchema.parse(tenantId),
  });
  if (error) fail("plan usage", error);
  return adminPlanUsageRowSchema.array().parse(data);
};

/**
 * The billing fields, `deactivated_at`, the derived billing state and the latest "Mark as paid" of one restaurant
 * (`admin_get_tenant`; no client may read those columns). An unknown id is a 404.
 */
export const getAdminTenantBilling = async (
  ctx: AdminContext,
  tenantId: string,
): Promise<AdminTenantBillingDetail> => {
  const { data, error } = await adminRpc(ctx, "admin_get_tenant", {
    p_tenant_id: idSchema.parse(tenantId),
  });
  if (error) fail("tenant billing", error);
  const row = adminTenantBillingDetailSchema.array().parse(data)[0];
  if (!row) notFound();
  return row;
};
