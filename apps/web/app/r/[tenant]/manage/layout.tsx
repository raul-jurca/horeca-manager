import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { ThemeSetting } from "@/components/account/ThemeSetting";
import { DemoPlanSwitch } from "@/components/staff/DemoPlanSwitch";
import { PlanListener } from "@/components/staff/PlanListener";
import { touchMemberSeen } from "@/lib/manage/touch-seen";
import { StaffHeader } from "@/components/staff/StaffHeader";
import { RegisterServiceWorker } from "@/components/pwa/RegisterServiceWorker";
import { isDemoTenant } from "@/lib/auth/demo";
import { areaRoles } from "@/lib/domain/staff-areas";
import { requireFeature } from "@/lib/plans/require-feature";
import { tenantHref } from "@/lib/routing/tenant-path.server";

// Reads cookies via requireFeature, so it blocks. The real 307/403 statuses come from
// proxy.ts (gate-tenant.ts); requireFeature is the server-side authority behind it.
export const instant = false;

export const metadata: Metadata = { title: "Manage", robots: { index: false } };

export default async function ManageLayout({
  children,
  params,
}: LayoutProps<"/r/[tenant]/manage">) {
  // Supabase's session check reads Date.now(); wait for a real request first.
  await connection();
  const { tenant: slug } = await params;
  const { tenant, user, displayName, role, features, planCode } = await requireFeature(
    slug,
    "menu_admin",
    areaRoles("manage"),
    {
      next: "/manage",
    },
  );
  await touchMemberSeen(tenant.id); // after the response: "Last active" on /manage/staff
  const manifestHref = await tenantHref(tenant.slug, "/manifest.webmanifest");
  return (
    <>
      {/* The same staff manifest as the POS (spec 007 AC 26): `/manage` is inside its scope. React hoists these to <head>. */}
      <link rel="manifest" href={manifestHref} />
      <link rel="apple-touch-icon" href="/icons/icon-192.png" />
      <meta name="mobile-web-app-capable" content="yes" />
      <meta name="apple-mobile-web-app-capable" content="yes" />
      <RegisterServiceWorker />
      <Suspense fallback={null}>
        <ThemeSetting />
      </Suspense>
      <PlanListener tenantId={tenant.id} />
      {isDemoTenant(tenant) ? (
        <DemoPlanSwitch tenantSlug={tenant.slug} currentPlan={planCode} />
      ) : null}
      <StaffHeader
        tenantName={tenant.name}
        tenantSlug={tenant.slug}
        displayName={displayName}
        role={role}
        features={features}
        inManage
        offlineScope={{ tenantId: tenant.id, userId: user.id }}
      />
      <main className="mx-auto w-full max-w-5xl flex-1 px-5 py-6 sm:px-8">{children}</main>
    </>
  );
}
