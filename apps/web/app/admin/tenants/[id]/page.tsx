import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { PLAN_NAMES } from "@repo/shared";
import { AdminHeader } from "@/components/admin/AdminHeader";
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
} from "@/lib/admin/get-admin-tenants";
import { adminTimezones } from "@/lib/admin/timezones";
import { requireAdmin } from "@/lib/auth/require-admin";
import { ADMIN_COPY } from "@/lib/copy/admin";
import { Badge, Card } from "@/components/ui";

export const instant = false;

export const metadata: Metadata = { title: "Restaurant" };

export default async function AdminTenantPage({ params }: PageProps<"/admin/tenants/[id]">) {
  await connection();
  const { id } = await params;
  const admin = await requireAdmin({ next: `/admin/tenants/${encodeURIComponent(id)}` });
  const tenant = await getAdminTenant(id);
  const [invites, audit, usage] = await Promise.all([
    getAdminInvites(admin, tenant.id),
    getAdminAudit(admin, tenant.id),
    getAdminPlanUsage(admin, tenant.id),
  ]);
  const d = ADMIN_COPY.details;
  const rows: [string, string][] = [
    [d.slug, tenant.slug],
    [d.timezone, tenant.timezone],
    [d.plan, PLAN_NAMES[tenant.plan_code]],
  ];
  return (
    <>
      <AdminHeader email={admin.email} />
      <main className="mx-auto w-full max-w-5xl flex-1 space-y-6 px-5 py-6 sm:px-8">
        <Link
          href="/admin"
          className="inline-flex min-h-11 items-center rounded-md text-body-sm font-medium text-brand-ink underline focus-ring"
        >
          {ADMIN_COPY.tenants.back}
        </Link>
        <header className="flex flex-wrap items-center gap-3">
          <h1 className="text-title font-semibold text-ink">{tenant.name}</h1>
          <Badge tone={tenant.is_demo ? "info" : "neutral"}>
            {tenant.is_demo ? d.demo : d.live}
          </Badge>
        </header>

        <Card as="section" aria-labelledby="details-heading" className="space-y-3">
          <h2 id="details-heading" className="text-heading font-semibold text-ink">
            {d.heading}
          </h2>
          <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-3">
            {rows.map(([term, value]) => (
              <div key={term}>
                <dt className="text-body-sm text-ink-muted">{term}</dt>
                <dd className="text-body font-medium text-ink">{value}</dd>
              </div>
            ))}
          </dl>
        </Card>

        <Card className="space-y-6">
          <EditTenantForm tenant={tenant} timezones={adminTimezones()} />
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
      </main>
    </>
  );
}
