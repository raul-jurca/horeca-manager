import type { Metadata } from "next";
import { connection } from "next/server";
import { idSchema } from "@repo/shared";
import { RequestsScreen } from "@/components/requests/RequestsScreen";
import { requestsCopy } from "@/lib/copy/requests";
import { getRequestsSnapshot } from "@/lib/requests/run-requests-action";
import { tenantHref } from "@/lib/routing/tenant-path.server";

// The layout gates, so skip instant validation for this segment (as the other /pos pages do).
export const instant = false;

export const metadata: Metadata = { title: requestsCopy.metaTitle, robots: { index: false } };

// Private data: request time, the user's client, behind `loading.tsx`, the one placeholder of the route. A layout is
// not re-rendered on client navigation, so `getRequestsSnapshot` checks the page's own feature and role (the host, the
// kitchen, or a plan without guest_requests, is the 403 page).
export default async function RequestsPage({
  params,
  searchParams,
}: Pick<PageProps<"/r/[tenant]/pos/requests">, "params" | "searchParams">) {
  await connection();
  const [{ tenant: slug }, query] = await Promise.all([params, searchParams]);
  const [snapshot, tablesHref] = await Promise.all([
    getRequestsSnapshot(slug),
    tenantHref(slug, "/pos/tables"),
  ]);
  // `?table=<id>`: the map's "Calling" marker opens the inbox at that table's row (AC 26).
  const table = idSchema.safeParse(typeof query.table === "string" ? query.table : undefined);
  return (
    <RequestsScreen
      slug={slug}
      initial={snapshot}
      tablesHref={tablesHref}
      focusTableId={table.success ? table.data : null}
    />
  );
}
