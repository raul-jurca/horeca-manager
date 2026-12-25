import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { OrderScreen } from "@/components/pos/OrderScreen";
import { OrderSkeleton } from "@/components/pos/Skeletons";
import { areaRoles } from "@/lib/domain/staff-areas";
import { requireFeature } from "@/lib/plans/require-feature";
import { getOrderDetail } from "@/lib/pos/get-order-detail";
import { tenantHref } from "@/lib/routing/tenant-path.server";

// Same as the map page: the layout gates, so skip instant validation for this segment.
export const instant = false;

export const metadata: Metadata = { title: "Order · POS", robots: { index: false } };

type Params = PageProps<"/r/[tenant]/pos/tables/[tableId]">["params"];

export default function TableOrderPage({
  params,
}: Pick<PageProps<"/r/[tenant]/pos/tables/[tableId]">, "params">) {
  return (
    <Suspense fallback={<OrderSkeleton />}>
      <TableOrder params={params} />
    </Suspense>
  );
}

// Private data: request time, the user's client, behind Suspense (plan 003, L3). An unknown id or
// another tenant's table gives null, which is the not-found view.
async function TableOrder({ params }: { params: Params }) {
  // Supabase's session check reads Date.now(); wait for a real request first (as the layout does).
  await connection();
  const { tenant: slug, tableId } = await params;
  const [detail, { role }, mapHref] = await Promise.all([
    getOrderDetail(slug, tableId),
    requireFeature(slug, "pos", areaRoles("pos", "tables"), { next: "/pos" }),
    tenantHref(slug, "/pos"),
  ]);
  if (!detail) notFound();
  return <OrderScreen slug={slug} initial={detail} role={role} mapHref={mapHref} />;
}
