import type { Metadata } from "next";
import { connection } from "next/server";
import { TablesEditor } from "@/components/manage/tables/TablesEditor";
import { loadTablesEditorPage } from "@/lib/manage/tables";
import { tenantHref } from "@/lib/routing/tenant-path.server";

export const instant = false;

export const metadata: Metadata = { title: "Tables", robots: { index: false } };

/** `/manage/tables` (spec 006 AC 14-20): the 2D table editor. */
export default async function TablesAdminPage({ params }: PageProps<"/r/[tenant]/manage/tables">) {
  await connection();
  const slug = (await params).tenant;
  const result = await loadTablesEditorPage(slug); // requireManagePage inside
  if (!result.ok) throw new Error("Could not load the floor plan");
  return <TablesEditor data={result.data} posTablesHref={await tenantHref(slug, "/pos/tables")} />;
}
