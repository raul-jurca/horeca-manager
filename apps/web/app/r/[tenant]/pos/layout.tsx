import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { ThemeSetting } from "@/components/account/ThemeSetting";
import { DemoPlanSwitch } from "@/components/staff/DemoPlanSwitch";
import { PlanListener } from "@/components/staff/PlanListener";
import { touchMemberSeen } from "@/lib/manage/touch-seen";
import { StaffHeader } from "@/components/staff/StaffHeader";
import { RegisterServiceWorker } from "@/components/pwa/RegisterServiceWorker";
import { OfflineBanner } from "@/components/pos/offline/OfflineBanner";
import { OfflineGate } from "@/components/pos/offline/OfflineGate";
import { OfflineController } from "@/components/pos/offline/OfflineProvider";
import { isDemoTenant } from "@/lib/auth/demo";
import { RequestsLive } from "@/components/requests/RequestsLive";
import { areaRoles, featuresForPath, roleMayOpenPath } from "@/lib/domain/staff-areas";
import { requireFeature } from "@/lib/plans/require-feature";
import { tenantHref } from "@/lib/routing/tenant-path.server";

// Reads cookies via requireFeature, so it blocks. The real 307/403 statuses come from
// proxy.ts (gate-tenant.ts); requireFeature is the server-side authority behind it.
export const instant = false;

export const metadata: Metadata = { title: "POS", robots: { index: false } };

export default async function PosLayout({ children, params }: LayoutProps<"/r/[tenant]/pos">) {
  // Supabase's session check reads Date.now(); wait for a real request first.
  await connection();
  const { tenant: slug } = await params;
  const { tenant, user, displayName, role, features, planCode } = await requireFeature(
    slug,
    // The layout also wraps the stations (/pos/kitchen, /pos/bar), which need `kds`, not `pos`:
    // it admits either. Each page checks its own feature; the proxy decides per route.
    ["pos", "kds"],
    areaRoles("pos"),
    { next: "/pos" },
  );
  await touchMemberSeen(tenant.id); // after the response: "Last active" on /manage/staff
  const loginHref = await tenantHref(tenant.slug, "/login?next=%2Fpos");
  const manifestHref = await tenantHref(tenant.slug, "/manifest.webmanifest");
  // Spec 008 AC 17, 27: the inbox's live count and signal are for the roles and plans the route map lets in.
  const hasRequests =
    roleMayOpenPath("/pos/requests", role) &&
    featuresForPath("/pos/requests").every((f) => features.includes(f));
  return (
    <>
      <OfflineController
        slug={tenant.slug}
        tenantId={tenant.id}
        userId={user.id}
        loginHref={loginHref}
      />
      {/* The staff app's manifest (spec 007 AC 26), linked by the host form of this request; React hoists these to <head>. */}
      <link rel="manifest" href={manifestHref} />
      <link rel="apple-touch-icon" href="/icons/icon-192.png" />
      <meta name="mobile-web-app-capable" content="yes" />
      <meta name="apple-mobile-web-app-capable" content="yes" />
      <RegisterServiceWorker />
      <Suspense fallback={null}>
        <ThemeSetting />
      </Suspense>
      <PlanListener tenantId={tenant.id} />
      {/* the plan switch is refused to kitchen by the database (set_demo_plan), so it is not offered */}
      {isDemoTenant(tenant) && role !== "kitchen" ? (
        <DemoPlanSwitch tenantSlug={tenant.slug} currentPlan={planCode} />
      ) : null}
      {/* spec 008: the one subscriber to the requests topic and the badge's count; renders nothing */}
      {hasRequests ? <RequestsLive slug={tenant.slug} tenantId={tenant.id} /> : null}
      <StaffHeader
        tenantName={tenant.name}
        tenantSlug={tenant.slug}
        displayName={displayName}
        role={role}
        features={features}
        offlineScope={{ tenantId: tenant.id, userId: user.id }}
      />
      <OfflineBanner />
      <OfflineGate targetId="pos-main" />
      <main id="pos-main" className="mx-auto w-full max-w-7xl flex-1 px-4 pb-3 pt-3 sm:px-6">
        {children}
      </main>
    </>
  );
}
