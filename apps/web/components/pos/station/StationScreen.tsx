import { connection } from "next/server";
import { Suspense } from "react";
import type { Station } from "@repo/shared";
import { StationDisplay } from "@/components/pos/station/StationDisplay";
import { StationSkeleton } from "@/components/pos/station/StationSkeleton";
import { roleMayWriteStation } from "@/components/pos/order-rules";
import { requireFeature } from "@/lib/plans/require-feature";
import { getStationSnapshot } from "@/lib/pos/get-station-snapshot";
import { tenantHref } from "@/lib/routing/tenant-path.server";

/**
 * Shared body of `/pos/kitchen` and `/pos/bar`. Private data: read at request time with the
 * user's client, behind Suspense (plan 003, L3). The dark theme is local to this panel
 * (`data-theme="dark"`); the rest of /pos stays light.
 */
export function StationScreen({
  params,
  station,
}: {
  params: Promise<{ tenant: string }>;
  station: Station;
}) {
  return (
    <div
      data-theme="dark"
      className="min-h-[70dvh] rounded-card bg-canvas p-4 text-ink sm:p-6 [--focus-gap:var(--hm-canvas)]"
    >
      <Suspense fallback={<StationSkeleton station={station} />}>
        <StationBody params={params} station={station} />
      </Suspense>
    </div>
  );
}

async function StationBody({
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
    <StationDisplay
      slug={slug}
      station={station}
      initial={snapshot}
      role={role}
      readOnly={!roleMayWriteStation(role)}
      // kitchen has no table map to go back to (it is a 403 for that role)
      mapHref={role === "kitchen" ? null : mapHref}
    />
  );
}
