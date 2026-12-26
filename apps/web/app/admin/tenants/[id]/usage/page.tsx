import type { Metadata } from "next";
import { connection } from "next/server";
import { TenantShell } from "@/components/admin/TenantShell";
import { UsageView, UsageWindowSwitch } from "@/components/admin/usage/UsageView";
import { getAdminTenant, getAdminTenantBilling } from "@/lib/admin/get-admin-tenants";
import { getAdminUsage } from "@/lib/admin/get-admin-usage";
import { requireAdmin } from "@/lib/auth/require-admin";
import { parseUsageDays } from "@/lib/domain/admin-usage";

export const instant = false;

export const metadata: Metadata = { title: "Usage" };

/** `/admin/tenants/[id]/usage?days=7|30|90`: the live usage of one restaurant (spec 009 amendment 3, AC 14, 15). */
export default async function AdminTenantUsagePage({
  params,
  searchParams,
}: PageProps<"/admin/tenants/[id]/usage">) {
  await connection();
  const { id } = await params;
  const days = parseUsageDays((await searchParams).days);
  const admin = await requireAdmin({
    next: `/admin/tenants/${encodeURIComponent(id)}/usage?days=${days}`,
  });
  // An unknown or malformed id is a 404 here, before anything else is read.
  const tenant = await getAdminTenant(id);
  const [billing, usage] = await Promise.all([
    getAdminTenantBilling(admin, tenant.id),
    getAdminUsage(admin, tenant.id, days),
  ]);
  return (
    <TenantShell
      email={admin.email}
      tenant={tenant}
      deactivatedAt={billing.deactivated_at}
      active="usage"
    >
      <UsageWindowSwitch tenantId={tenant.id} days={days} />
      <UsageView usage={usage} days={days} />
    </TenantShell>
  );
}
