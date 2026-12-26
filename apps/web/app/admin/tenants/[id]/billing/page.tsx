import type { Metadata } from "next";
import { connection } from "next/server";
import { BillingForm } from "@/components/admin/BillingForm";
import { BillingSummary } from "@/components/admin/BillingSummary";
import { MarkPaidControl } from "@/components/admin/MarkPaidControl";
import { TenantShell } from "@/components/admin/TenantShell";
import { getAdminTenant, getAdminTenantBilling } from "@/lib/admin/get-admin-tenants";
import { requireAdmin } from "@/lib/auth/require-admin";
import { ADMIN_COPY } from "@/lib/copy/admin";
import { todayIn } from "@/lib/domain/billing/billing";
import { Card } from "@/components/ui";

export const instant = false;

export const metadata: Metadata = { title: "Billing" };

/**
 * `/admin/tenants/[id]/billing` (spec 009 amendment 3, AC 6): the billing facts with their badge, "Last marked paid"
 * or "Never marked paid", Mark as paid and the edit form. "Today" is the restaurant's own date, in its time zone.
 */
export default async function AdminTenantBillingPage({
  params,
}: PageProps<"/admin/tenants/[id]/billing">) {
  await connection();
  const { id } = await params;
  const admin = await requireAdmin({ next: `/admin/tenants/${encodeURIComponent(id)}/billing` });
  const tenant = await getAdminTenant(id);
  const billing = await getAdminTenantBilling(admin, tenant.id);
  const c = ADMIN_COPY.billing;
  return (
    <TenantShell
      email={admin.email}
      tenant={tenant}
      deactivatedAt={billing.deactivated_at}
      active="billing"
    >
      <Card as="section" aria-labelledby="billing-heading" className="space-y-4">
        <h2 id="billing-heading" className="text-heading font-semibold text-ink">
          {c.heading}
        </h2>
        <p className="text-body-sm text-ink-muted">{c.intro}</p>
        <BillingSummary billing={billing} viewer={admin} />
        <MarkPaidControl tenantId={tenant.id} billing={billing} />
      </Card>
      <Card className="space-y-6">
        <BillingForm tenantId={tenant.id} billing={billing} today={todayIn(tenant.timezone)} />
      </Card>
    </TenantShell>
  );
}
