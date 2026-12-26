import type { Metadata } from "next";
import { connection } from "next/server";
import { PLAN_NAMES } from "@repo/shared";
import { DeactivationSection } from "@/components/admin/DeactivationSection";
import { TenantShell } from "@/components/admin/TenantShell";
import { CurrencyForm } from "@/components/admin/CurrencyForm";
import { MoneyFormatDetails } from "@/components/admin/MoneyFormatDetails";
import { AuditList } from "@/components/admin/AuditList";
import { DeleteTenantSection } from "@/components/admin/DeleteTenantSection";
import { EditTenantForm } from "@/components/admin/EditTenantForm";
import { InvitesSection } from "@/components/admin/InvitesSection";
import { PlanForm } from "@/components/admin/PlanForm";
import {
  getAdminAudit,
  getAdminInvites,
  getAdminPlanUsage,
  getAdminTenant,
  getAdminTenantBilling,
} from "@/lib/admin/get-admin-tenants";
import { adminTimezones } from "@/lib/admin/timezones";
import { requireAdmin } from "@/lib/auth/require-admin";
import { ADMIN_COPY } from "@/lib/copy/admin";
import { Card, DescriptionList } from "@/components/ui";
import { formatAdminDate } from "@/lib/admin/format-date";

export const instant = false;

export const metadata: Metadata = { title: "Restaurant" };

export default async function AdminTenantPage({ params }: PageProps<"/admin/tenants/[id]">) {
  await connection();
  const { id } = await params;
  const admin = await requireAdmin({ next: `/admin/tenants/${encodeURIComponent(id)}` });
  const tenant = await getAdminTenant(id);
  const [invites, audit, usage, billing] = await Promise.all([
    getAdminInvites(admin, tenant.id),
    getAdminAudit(admin, tenant.id),
    getAdminPlanUsage(admin, tenant.id),
    getAdminTenantBilling(admin, tenant.id),
  ]);
  const d = ADMIN_COPY.details;
  const facts = [
    { key: "slug", term: d.slug, details: <span className="font-mono">{tenant.slug}</span> },
    { key: "timezone", term: d.timezone, details: tenant.timezone },
    { key: "plan", term: d.plan, details: PLAN_NAMES[tenant.plan_code] },
    {
      key: "created",
      term: d.created,
      details: <time dateTime={billing.created_at}>{formatAdminDate(billing.created_at)}</time>,
    },
  ];
  return (
    <TenantShell
      email={admin.email}
      tenant={tenant}
      deactivatedAt={billing.deactivated_at}
      active="details"
    >
      <Card as="section" aria-labelledby="details-heading" className="space-y-3">
        <h2 id="details-heading" className="text-heading font-semibold text-ink">
          {d.heading}
        </h2>
        <DescriptionList items={facts} layout="inline" dense />
      </Card>

      <Card className="space-y-6">
        <EditTenantForm tenant={tenant} timezones={adminTimezones()} />
      </Card>

      <Card className="space-y-6">
        <DeactivationSection tenant={tenant} deactivatedAt={billing.deactivated_at} />
      </Card>

      <Card className="space-y-6">
        <PlanForm tenant={tenant} usage={usage} />
      </Card>

      <Card className="space-y-6">
        <InvitesSection tenantId={tenant.id} invites={invites} />
      </Card>

      <Card className="space-y-6">
        <MoneyFormatDetails format={tenant} />
        <hr className="border-line" />
        <CurrencyForm tenant={tenant} />
      </Card>

      <Card className="space-y-6">
        <AuditList rows={audit} />
      </Card>

      <Card className="space-y-6">
        <DeleteTenantSection tenant={tenant} />
      </Card>
    </TenantShell>
  );
}
