import type { Metadata } from "next";
import { connection } from "next/server";
import { AdminHeader } from "@/components/admin/AdminHeader";
import { TenantList } from "@/components/admin/TenantList";
import { getAdminTenants } from "@/lib/admin/get-admin-tenants";
import { requireAdmin } from "@/lib/auth/require-admin";
import { ADMIN_COPY } from "@/lib/copy/admin";

export const instant = false;

export const metadata: Metadata = { title: "Restaurants" };

export default async function AdminHomePage() {
  await connection();
  const admin = await requireAdmin({ next: "/admin" });
  const tenants = await getAdminTenants();
  return (
    <>
      <AdminHeader email={admin.email} />
      <main className="mx-auto w-full max-w-5xl flex-1 space-y-5 px-5 py-6 sm:px-8">
        <header className="flex flex-wrap items-baseline justify-between gap-2">
          <h1 className="text-title font-semibold text-ink">{ADMIN_COPY.tenants.title}</h1>
          <p className="text-body-sm text-ink-muted">{ADMIN_COPY.tenants.count(tenants.length)}</p>
        </header>
        <TenantList tenants={tenants} />
      </main>
    </>
  );
}
