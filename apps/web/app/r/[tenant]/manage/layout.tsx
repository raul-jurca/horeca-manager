import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { ThemeSetting } from "@/components/account/ThemeSetting";
import { DemoPlanSwitch } from "@/components/staff/DemoPlanSwitch";
import { PlanListener } from "@/components/staff/PlanListener";
import { touchMemberSeen } from "@/lib/manage/touch-seen";
import { StaffHeader } from "@/components/staff/StaffHeader";
import { isDemoTenant } from "@/lib/auth/demo";
import { areaRoles } from "@/lib/domain/staff-areas";
import { requireFeature } from "@/lib/plans/require-feature";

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
  const { tenant, displayName, role, features, planCode } = await requireFeature(
    slug,
    "menu_admin",
    areaRoles("manage"),
    {
      next: "/manage",
    },
  );
  await touchMemberSeen(tenant.id); // after the response: "Last active" on /manage/staff
  return (
    <>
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
      />
      <main className="mx-auto w-full max-w-5xl flex-1 px-5 py-6 sm:px-8">{children}</main>
    </>
  );
}
