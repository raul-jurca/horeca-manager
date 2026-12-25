import { connection } from "next/server";
import type { Station } from "@repo/shared";
import { StationDisplay } from "@/components/pos/station/StationDisplay";
import { StationPanel } from "@/components/pos/station/StationSkeleton";
import { roleMayWriteStation } from "@/components/pos/order-rules";
import { requireFeature } from "@/lib/plans/require-feature";
import { getStationSnapshot } from "@/lib/pos/get-station-snapshot";
import { tenantHref } from "@/lib/routing/tenant-path.server";

/**
 * Shared body of `/pos/kitchen` and `/pos/bar`. Private data: read at request time with the user's
 * client (plan 003, L3). It has no Suspense of its own: `loading.tsx` renders the same `StationPanel`
 * around the skeleton, so the route has one placeholder (spec 014 AC 6). The dark theme is local to the
 * panel; the rest of /pos stays light.
 */
export async function StationScreen({
  params,
  station,
}: {
  params: Promise<{ tenant: string }>;
  station: Station;
}) {
  // Supabase's session check reads Date.now(); wait for a real request first (as the layout does).
  await connection();
  const { tenant: slug } = await params;
  const [snapshot, mapHref, { role }] = await Promise.all([
    getStationSnapshot(slug, station),
    tenantHref(slug, "/pos"),
    requireFeature(slug, "kds"),
  ]);
  return (
    <StationPanel>
      <StationDisplay
        slug={slug}
        station={station}
        initial={snapshot}
        role={role}
        readOnly={!roleMayWriteStation(role)}
        // kitchen has no table map to go back to (it is a 403 for that role)
        mapHref={role === "kitchen" ? null : mapHref}
      />
    </StationPanel>
  );
}
