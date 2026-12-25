import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { ReservationsScreen } from "@/components/reservations/ReservationsScreen";
import { ReservationsSkeleton } from "@/components/pos/Skeletons";
import { requireFeature } from "@/lib/plans/require-feature";
import { RESERVATION_STAFF_ROLES } from "@/lib/reservations/run-reservation-action";
import { getStaffDay } from "@/lib/reservations/staff-loaders";
import { tenantHref } from "@/lib/routing/tenant-path.server";

// The layout gates, so skip instant validation for this segment (as the other /pos pages do).
export const instant = false;

export const metadata: Metadata = { title: "Reservations · POS", robots: { index: false } };

export default function ReservationsPage({
  params,
}: Pick<PageProps<"/r/[tenant]/pos/reservations">, "params">) {
  return (
    <Suspense fallback={<ReservationsSkeleton />}>
      <Reservations params={params} />
    </Suspense>
  );
}

// Private data: request time, the user's client, behind Suspense. A layout is not re-rendered on client
// navigation, so the page checks its own feature and role (a wrong plan or role is the 403 page).
async function Reservations({ params }: Pick<PageProps<"/r/[tenant]/pos/reservations">, "params">) {
  await connection();
  const { tenant: slug } = await params;
  await requireFeature(slug, "reservations", RESERVATION_STAFF_ROLES, {
    next: "/pos/reservations",
  });
  const [snapshot, tablesHref] = await Promise.all([
    getStaffDay(slug),
    tenantHref(slug, "/pos/tables"),
  ]);
  return <ReservationsScreen slug={slug} initial={snapshot} tablesHref={tablesHref} />;
}
