import type { Metadata } from "next";
import { connection } from "next/server";
import { ActivityLocked, ActivityView } from "@/components/manage/activity/ActivityView";
import { loadActivityFeed } from "@/lib/manage/activity";
import { tenantHref } from "@/lib/routing/tenant-path.server";

// Reads the session and the manage token (the layout does not re-render on client navigation).
export const instant = false;

export const metadata: Metadata = { title: "Activity", robots: { index: false } };

/** `/manage/activity` (spec 006 amendment 1 AC 8): the restaurant's activity log. Filters come from the URL. */
export default async function ActivityPage({
  params,
  searchParams,
}: PageProps<"/r/[tenant]/manage/activity">) {
  await connection();
  const slug = (await params).tenant;
  const result = await loadActivityFeed(slug, await searchParams); // requireManagePage inside
  if (!result.ok) {
    if (result.error === "not_in_plan") return <ActivityLocked plan={result.plan ?? "service"} />;
    // forbidden or unavailable: the segment's error boundary shows the retry
    throw new Error(`Could not load the activity (${result.error})`);
  }
  const [pageHref, orderBase] = await Promise.all([
    tenantHref(slug, "/manage/activity"),
    tenantHref(slug, "/manage/activity/orders"),
  ]);
  return <ActivityView data={result.data} pageHref={pageHref} orderBase={orderBase} />;
}
