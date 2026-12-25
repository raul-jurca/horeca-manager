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

export const metadata: Metadata = { title: "POS", robots: { index: false } };

export default async function PosLayout({ children, params }: LayoutProps<"/r/[tenant]/pos">) {
  // Supabase's session check reads Date.now(); wait for a real request first.
  await connection();
  const { tenant: slug } = await params;
  const { tenant, displayName, role, features, planCode } = await requireFeature(
    slug,
    // The layout also wraps the stations (/pos/kitchen, /pos/bar), which need `kds`, not `pos`:
    // it admits either. Each page checks its own feature; the proxy decides per route.
    ["pos", "kds"],
    areaRoles("pos"),
    { next: "/pos" },
  );
  await touchMemberSeen(tenant.id); // after the response: "Last active" on /manage/staff
  return (
    <>
      <Suspense fallback={null}>
        <ThemeSetting />
      </Suspense>
      <PlanListener tenantId={tenant.id} />
      {/* the plan switch is refused to kitchen by the database (set_demo_plan), so it is not offered */}
      {isDemoTenant(tenant) && role !== "kitchen" ? (
        <DemoPlanSwitch tenantSlug={tenant.slug} currentPlan={planCode} />
      ) : null}
      <StaffHeader
        tenantName={tenant.name}
        tenantSlug={tenant.slug}
        displayName={displayName}
        role={role}
        features={features}
      />
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 pb-3 pt-3 sm:px-6">{children}</main>
    </>
  );
}
