import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { connection } from "next/server";
import { AdminHeader } from "@/components/admin/AdminHeader";
import { PlatformOverview } from "@/components/admin/usage/PlatformOverview";
import { PlatformOverviewSkeleton } from "@/components/admin/usage/PlatformOverviewSkeleton";
import { TenantList } from "@/components/admin/TenantList";
import { TenantPager } from "@/components/admin/TenantPager";
import { TenantSearch } from "@/components/admin/TenantSearch";
import { buttonClasses } from "@/components/ui";
import { getAdminTenants } from "@/lib/admin/get-admin-tenants";
import {
  DEFAULT_BILLING_FILTER,
  DEFAULT_STATUS_FILTER,
  adminListHref,
  parseAdminListParams,
} from "@/lib/admin/list-params";
import { requireAdmin } from "@/lib/auth/require-admin";
import { ADMIN_COPY } from "@/lib/copy/admin";

export const instant = false;

export const metadata: Metadata = { title: "Restaurants" };

export default async function AdminHomePage({ searchParams }: PageProps<"/admin">) {
  await connection();
  const params = parseAdminListParams(await searchParams);
  const admin = await requireAdmin({ next: adminListHref(params) });
  const { rows, total, page } = await getAdminTenants(admin, params);
  // A page past the end (a stale link, a search that now matches less) goes back to the first page.
  if (rows.length === 0 && page > 1) redirect(adminListHref({ ...params, page: 1 }));
  return (
    <>
      <AdminHeader email={admin.email} />
      <main className="mx-auto w-full max-w-5xl flex-1 space-y-5 px-5 py-6 sm:px-8">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
            <h1 className="text-title font-semibold text-ink">{ADMIN_COPY.tenants.title}</h1>
            <p className="text-body-sm text-ink-muted">{ADMIN_COPY.tenants.count(total)}</p>
          </div>
          <Link href="/admin/tenants/new" className={buttonClasses({ size: "md" })}>
            {ADMIN_COPY.tenants.newRestaurant}
          </Link>
        </header>
        <Suspense fallback={<PlatformOverviewSkeleton />}>
          <PlatformOverview admin={admin} />
        </Suspense>
        <TenantSearch query={params.search} status={params.status} billing={params.billing} />
        <TenantList
          tenants={rows}
          search={params.search}
          filtered={
            params.status !== DEFAULT_STATUS_FILTER || params.billing !== DEFAULT_BILLING_FILTER
          }
        />
        <TenantPager
          search={params.search}
          page={page}
          total={total}
          status={params.status}
          billing={params.billing}
        />
      </main>
    </>
  );
}
