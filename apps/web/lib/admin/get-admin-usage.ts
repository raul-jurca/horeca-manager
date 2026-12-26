import "server-only";
import { forbidden, notFound } from "next/navigation";
import {
  ADMIN_ERROR_CODES,
  adminUsageHistoryRowSchema,
  adminUsageRowSchema,
  idSchema,
  type AdminUsageHistoryRow,
  type AdminUsageRow,
  type UsageWindowDays,
} from "@repo/shared";
import type { AdminContext } from "@/lib/auth/admin-types";
import { adminRpc } from "./admin-rpc";

/** A database error from an `admin_usage*` read: 42501 is a 403, an unknown restaurant a 404, anything else the error boundary's. */
function fail(what: string, error: { code?: string; message: string }): never {
  if (error.code === ADMIN_ERROR_CODES.forbidden) forbidden();
  if (error.code === ADMIN_ERROR_CODES.not_found) notFound();
  throw new Error(`Failed to load ${what}: ${error.message}`);
}

/** The live usage of every restaurant over the last `days` service days (`admin_usage`, platform admin only). */
export const getAdminUsageAll = async (
  ctx: AdminContext,
  days: UsageWindowDays,
): Promise<AdminUsageRow[]> => {
  const { data, error } = await adminRpc(ctx, "admin_usage", { p_days: days });
  if (error) fail("usage", error);
  return adminUsageRowSchema.array().parse(data);
};

/** The live usage of one restaurant. An unknown id is a 404. */
export const getAdminUsage = async (
  ctx: AdminContext,
  tenantId: string,
  days: UsageWindowDays,
): Promise<AdminUsageRow> => {
  // A malformed id is a 404, like an unknown one.
  const id = idSchema.safeParse(tenantId);
  if (!id.success) notFound();
  const { data, error } = await adminRpc(ctx, "admin_usage", {
    p_days: days,
    p_tenant_id: id.data,
  });
  if (error) fail("usage", error);
  const row = adminUsageRowSchema.array().parse(data)[0];
  if (!row) notFound();
  return row;
};

/** Monthly totals from the nightly snapshots, newest first, demo left out; empty until the job has run. */
export const getAdminUsageHistory = async (
  ctx: AdminContext,
  months: number,
): Promise<AdminUsageHistoryRow[]> => {
  const { data, error } = await adminRpc(ctx, "admin_usage_history", { p_months: months });
  if (error) fail("usage history", error);
  return adminUsageHistoryRowSchema.array().parse(data);
};
