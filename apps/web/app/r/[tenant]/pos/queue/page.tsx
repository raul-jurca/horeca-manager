import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { QueueScreen } from "@/components/queue/staff/QueueScreen";
import { QueueSkeleton } from "@/components/pos/Skeletons";
import { roleMayEditQueueSettings } from "@/lib/domain/queue/staff-view";
import { requireFeature } from "@/lib/plans/require-feature";
import { getQueueAreas } from "@/lib/queue/public-loaders";
import { QUEUE_FEATURE, QUEUE_STAFF_ROLES } from "@/lib/queue/run-queue-action";
import { getQueueSettings, getStaffQueue } from "@/lib/queue/staff-loaders";
import { tenantHref } from "@/lib/routing/tenant-path.server";

// The layout gates, so skip instant validation for this segment (as the other /pos pages do).
export const instant = false;

export const metadata: Metadata = { title: "Queue · POS", robots: { index: false } };

export default function QueuePage({ params }: Pick<PageProps<"/r/[tenant]/pos/queue">, "params">) {
  return (
    <Suspense fallback={<QueueSkeleton />}>
      <Queue params={params} />
    </Suspense>
  );
}

// Private data: request time, the user's client, behind Suspense. A layout is not re-rendered on client
// navigation, so the page checks its own feature and role (kitchen, or a wrong plan, is the 403 page).
async function Queue({ params }: Pick<PageProps<"/r/[tenant]/pos/queue">, "params">) {
  await connection();
  const { tenant: slug } = await params;
  const { role } = await requireFeature(slug, QUEUE_FEATURE, QUEUE_STAFF_ROLES, {
    next: "/pos/queue",
  });
  const [snapshot, areas, settings, tablesHref, screenHref] = await Promise.all([
    getStaffQueue(slug),
    getQueueAreas(slug),
    // Only owner and manager see the settings form; the others never load them.
    roleMayEditQueueSettings(role) ? getQueueSettings(slug) : Promise.resolve(null),
    tenantHref(slug, "/pos/tables"),
    tenantHref(slug, "/queue/screen"),
  ]);
  return (
    <QueueScreen
      slug={slug}
      initial={snapshot}
      areas={areas.ok ? areas.data : []}
      settings={settings?.ok ? settings.data : null}
      tablesHref={tablesHref}
      screenHref={screenHref}
    />
  );
}
