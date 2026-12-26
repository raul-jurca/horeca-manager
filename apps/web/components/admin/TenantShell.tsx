import Link from "next/link";
import type { ReactNode } from "react";
import { AdminHeader } from "@/components/admin/AdminHeader";
import { ADMIN_COPY } from "@/lib/copy/admin";
import { Badge, LinkTabs } from "@/components/ui";
import { DeactivatedBadge } from "./DeactivatedBadge";

export type TenantTab = "details" | "billing" | "usage";

/**
 * The frame of every `/admin/tenants/[id]` page: the header bar, the back link, the name with its badges and the
 * tabs Details, Billing and Usage (path-based, so each tab is its own route with its own loading state). A shared
 * component and not a layout: with `cacheComponents` a layout above `loading.tsx` cannot read the session.
 */
export function TenantShell({
  email,
  tenant,
  deactivatedAt,
  active,
  children,
}: {
  email: string;
  tenant: { id: string; name: string; is_demo: boolean };
  deactivatedAt: string | null;
  active: TenantTab;
  children: ReactNode;
}) {
  const t = ADMIN_COPY.tabs;
  const d = ADMIN_COPY.details;
  const base = `/admin/tenants/${tenant.id}`;
  return (
    <>
      <AdminHeader email={email} />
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
          {deactivatedAt ? <DeactivatedBadge at={deactivatedAt} /> : null}
        </header>
        <LinkTabs
          label={t.label}
          active={active}
          className="overflow-x-auto"
          items={[
            { id: "details", label: t.details, href: base },
            { id: "billing", label: t.billing, href: `${base}/billing` },
            { id: "usage", label: t.usage, href: `${base}/usage`, prefetch: false },
          ]}
        />
        {children}
      </main>
    </>
  );
}
