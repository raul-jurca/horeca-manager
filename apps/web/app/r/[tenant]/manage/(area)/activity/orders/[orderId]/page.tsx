import type { Metadata } from "next";
import { connection } from "next/server";
import { ActivityLocked } from "@/components/manage/activity/ActivityView";
import { OrderTimelineView } from "@/components/manage/activity/OrderTimelineView";
import { loadOrderTimeline } from "@/lib/manage/activity";
import { tenantHref } from "@/lib/routing/tenant-path.server";

export const instant = false;

export const metadata: Metadata = { title: "Order history", robots: { index: false } };

/** `/manage/activity/orders/[orderId]` (spec 006 amendment 1 AC 8): one order's timeline, oldest first. */
export default async function OrderTimelinePage({
  params,
}: PageProps<"/r/[tenant]/manage/activity/orders/[orderId]">) {
  await connection();
  const { tenant: slug, orderId } = await params;
  const result = await loadOrderTimeline(slug, orderId); // requireManagePage inside; an unknown order is a 404
  if (!result.ok) {
    if (result.error === "not_in_plan") return <ActivityLocked plan={result.plan ?? "service"} />;
    throw new Error(`Could not load the order history (${result.error})`);
  }
  return (
    <OrderTimelineView data={result.data} backHref={await tenantHref(slug, "/manage/activity")} />
  );
}
