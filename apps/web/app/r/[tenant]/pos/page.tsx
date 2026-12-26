import type { Metadata } from "next";
import { connection } from "next/server";
import { TableMap } from "@/components/pos/TableMap";
import { roleMayWrite } from "@/components/pos/order-rules";
import { reservedTimes } from "@/lib/domain/reservations/staff-view";
import { areaRoles, roleMayOpenPath } from "@/lib/domain/staff-areas";
import { requireFeature } from "@/lib/plans/require-feature";
import { getPosSnapshot } from "@/lib/pos/get-pos-snapshot";
import { loadRequestsSummary } from "@/lib/requests/run-requests-action";
import { getReservedBadges } from "@/lib/reservations/staff-loaders";
import { tenantHref } from "@/lib/routing/tenant-path.server";

// The layout redirects signed-out visitors, so instant validation cannot render
// this segment (dev-only error). Opt this segment out; the layout is `false` too.
export const instant = false;

export const metadata: Metadata = { title: "POS", robots: { index: false } };

// Private data: read at request time with the user's client, behind `loading.tsx` (plan 003, L3). The page
// has no Suspense of its own, so `loading.tsx` is the one placeholder of the route (spec 014 AC 6).
export default async function PosPage({ params }: Pick<PageProps<"/r/[tenant]/pos">, "params">) {
  // Supabase's session check reads Date.now(); wait for a real request first (as the layout does).
  await connection();
  const { tenant: slug } = await params;
  // A layout is not re-rendered on client navigation: the page checks its own feature.
  // The badges are empty without the feature, the role or a session, never an error (spec 004 AC 11).
  const [snapshot, tablesHref, { role, tenant, features, user }, badges] = await Promise.all([
    getPosSnapshot(slug),
    tenantHref(slug, "/pos/tables"),
    requireFeature(slug, "pos", areaRoles("pos", ""), { next: "/pos" }),
    getReservedBadges(slug),
  ]);
  // The "Calling" markers (spec 008 AC 26): only for the roles and plans that have the inbox.
  const [requestsHref, summary] = await Promise.all([
    tenantHref(slug, "/pos/requests"),
    roleMayOpenPath("/pos/requests", role) && features.includes("guest_requests")
      ? // a marker is secondary: if the inbox read fails the map still opens, without markers
        loadRequestsSummary(tenant, { userId: user.id, role }).catch(() => null)
      : Promise.resolve(null),
  ]);
  return (
    <TableMap
      slug={slug}
      initial={snapshot}
      tablesHref={tablesHref}
      readOnly={!roleMayWrite(role)}
      requests={summary ? { initial: summary, href: requestsHref } : undefined}
      reservations={
        features.includes("reservations")
          ? { initial: reservedTimes(badges, tenant.timezone), timezone: tenant.timezone }
          : undefined
      }
    />
  );
}
