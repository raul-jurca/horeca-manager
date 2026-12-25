import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { ClosedTodayList } from "@/components/pos/orders/ClosedTodayList";
import { OpenOrdersList } from "@/components/pos/orders/OpenOrdersList";
import { OrdersTabs } from "@/components/pos/orders/OrdersTabs";
import { OrdersSkeleton } from "@/components/pos/Skeletons";
import { areaRoles } from "@/lib/domain/staff-areas";
import { requireFeature } from "@/lib/plans/require-feature";
import { getClosedToday } from "@/lib/pos/get-closed-today";
import { getOpenOrders } from "@/lib/pos/get-open-orders";
import { tenantHref } from "@/lib/routing/tenant-path.server";

// The layout gates, so skip instant validation for this segment (as the other /pos pages do).
export const instant = false;

export const metadata: Metadata = { title: "Orders · POS", robots: { index: false } };

export default function OrdersPage({
  params,
  searchParams,
}: Pick<PageProps<"/r/[tenant]/pos/orders">, "params" | "searchParams">) {
  return (
    <Suspense fallback={<OrdersSkeleton />}>
      <Orders params={params} searchParams={searchParams} />
    </Suspense>
  );
}

// Private data: request time, the user's client, behind Suspense. "Closed today" is read only for an
// owner or a manager (spec 003 amendment 2, AC 9): anyone else asking for the tab gets the open list.
async function Orders({
  params,
  searchParams,
}: Pick<PageProps<"/r/[tenant]/pos/orders">, "params" | "searchParams">) {
  await connection();
  const [{ tenant: slug }, query] = await Promise.all([params, searchParams]);
  const { role } = await requireFeature(slug, "pos", areaRoles("pos", "orders"), {
    next: "/pos/orders",
  });
  const canSeeClosed = role === "owner" || role === "manager";
  const showClosed = canSeeClosed && query.tab === "closed";
  const [tablesHref, ordersHref] = await Promise.all([
    tenantHref(slug, "/pos/tables"),
    tenantHref(slug, "/pos/orders"),
  ]);

  if (showClosed) {
    const closed = await getClosedToday(slug);
    return (
      <div className="flex flex-col gap-4">
        <OrdersTabs ordersHref={ordersHref} active="closed" canSeeClosed />
        <ClosedTodayList snapshot={closed} />
      </div>
    );
  }
  const open = await getOpenOrders(slug);
  return (
    <div className="flex flex-col gap-4">
      <OrdersTabs ordersHref={ordersHref} active="open" canSeeClosed={canSeeClosed} />
      <OpenOrdersList slug={slug} initial={open} tablesHref={tablesHref} />
    </div>
  );
}
