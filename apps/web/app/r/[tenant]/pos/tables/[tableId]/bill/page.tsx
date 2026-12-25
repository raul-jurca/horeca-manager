import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { BillScreen } from "@/components/pos/bill/BillScreen";
import { BillSkeleton } from "@/components/pos/Skeletons";
import { canViewActivity, orderTimelinePath } from "@/lib/domain/activity/access";
import { areaRoles } from "@/lib/domain/staff-areas";
import { requireFeature } from "@/lib/plans/require-feature";
import { getBill } from "@/lib/pos/get-bill";
import { tenantHref } from "@/lib/routing/tenant-path.server";

// The layout gates, so skip instant validation for this segment (as the order screen does).
export const instant = false;

export const metadata: Metadata = { title: "Bill · POS", robots: { index: false } };

type Params = PageProps<"/r/[tenant]/pos/tables/[tableId]/bill">["params"];

export default function BillPage({
  params,
}: Pick<PageProps<"/r/[tenant]/pos/tables/[tableId]/bill">, "params">) {
  return (
    <Suspense fallback={<BillSkeleton />}>
      <Bill params={params} />
    </Suspense>
  );
}

// Private data: request time, the user's client, behind Suspense. A table with no open order is not found.
async function Bill({ params }: { params: Params }) {
  await connection();
  const { tenant: slug, tableId } = await params;
  const [bill, { role }, mapHref] = await Promise.all([
    getBill(slug, tableId),
    requireFeature(slug, "pos", areaRoles("pos", "tables"), { next: "/pos" }),
    tenantHref(slug, "/pos"),
  ]);
  if (!bill) notFound();
  // Owner and manager only; the link enters /manage, whose own guards decide again.
  const historyHref = canViewActivity(role)
    ? await tenantHref(slug, orderTimelinePath(bill.order.id))
    : null;
  return (
    <BillScreen
      slug={slug}
      initial={bill}
      role={role}
      mapHref={mapHref}
      orderHref={`${mapHref}/tables/${bill.table.id}`}
      historyHref={historyHref}
    />
  );
}
