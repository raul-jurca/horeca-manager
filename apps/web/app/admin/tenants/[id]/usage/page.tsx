import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { AdminHeader } from "@/components/admin/AdminHeader";
import { UsageView, UsageWindowSwitch } from "@/components/admin/usage/UsageView";
import { getAdminTenant } from "@/lib/admin/get-admin-tenants";
import { getAdminUsage } from "@/lib/admin/get-admin-usage";
import { requireAdmin } from "@/lib/auth/require-admin";
import { ADMIN_COPY } from "@/lib/copy/admin";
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
  const tenant = await getAdminTenant(id);
  const usage = await getAdminUsage(admin, tenant.id, days);
  const c = ADMIN_COPY.usage;
  return (
    <>
      <AdminHeader email={admin.email} />
      <main className="mx-auto w-full max-w-5xl flex-1 space-y-6 px-5 py-6 sm:px-8">
        <Link
          href={`/admin/tenants/${tenant.id}`}
          className="inline-flex min-h-11 items-center rounded-md text-body-sm font-medium text-brand-ink underline focus-ring"
        >
          {c.back}
        </Link>
        <header className="space-y-1">
          <h1 className="text-title font-semibold text-ink">
            {c.title}
            <span className="font-normal text-ink-muted">: {tenant.name}</span>
          </h1>
        </header>
        <UsageWindowSwitch tenantId={tenant.id} days={days} />
        <UsageView usage={usage} days={days} />
      </main>
    </>
  );
}
