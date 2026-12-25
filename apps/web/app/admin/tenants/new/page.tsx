import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { AdminHeader } from "@/components/admin/AdminHeader";
import { NewTenantForm } from "@/components/admin/NewTenantForm";
import { DEFAULT_TIMEZONE, adminTimezones } from "@/lib/admin/timezones";
import { requireAdmin } from "@/lib/auth/require-admin";
import { ADMIN_COPY } from "@/lib/copy/admin";
import { Card } from "@/components/ui";

export const instant = false;

export const metadata: Metadata = { title: "New restaurant" };

export default async function NewTenantPage() {
  await connection();
  const admin = await requireAdmin({ next: "/admin/tenants/new" });
  const c = ADMIN_COPY.create;
  return (
    <>
      <AdminHeader email={admin.email} />
      <main className="mx-auto w-full max-w-2xl flex-1 space-y-5 px-5 py-6 sm:px-8">
        <Link
          href="/admin"
          className="inline-flex min-h-11 items-center rounded-md text-body-sm font-medium text-brand-ink underline focus-ring"
        >
          {ADMIN_COPY.tenants.back}
        </Link>
        <header className="space-y-2">
          <h1 className="text-title font-semibold text-ink">{c.title}</h1>
          <p className="text-body text-ink-muted">{c.intro}</p>
        </header>
        <Card>
          <NewTenantForm timezones={adminTimezones()} defaultTimezone={DEFAULT_TIMEZONE} />
        </Card>
      </main>
    </>
  );
}
