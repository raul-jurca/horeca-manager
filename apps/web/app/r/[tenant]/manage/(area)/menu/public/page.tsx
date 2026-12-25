import type { Metadata } from "next";
import { connection } from "next/server";
import { PublicMenuEditor } from "@/components/manage/menu/PublicMenuEditor";
import { PUBLIC_MENU_COPY } from "@/lib/copy/manage-settings";
import { menuTabHrefs } from "@/lib/manage/menu-tab-hrefs";
import { loadPublicMenuAdminPage } from "@/lib/manage/public-menu";
import { tenantHref } from "@/lib/routing/tenant-path.server";

export const instant = false;

export const metadata: Metadata = { title: PUBLIC_MENU_COPY.metaTitle, robots: { index: false } };

/** `/manage/menu/public` (spec 006 AC 13a, 13b): the dishes of the public page's menu section. */
export default async function PublicMenuAdminPage({
  params,
}: PageProps<"/r/[tenant]/manage/menu/public">) {
  await connection();
  const slug = (await params).tenant;
  const result = await loadPublicMenuAdminPage(slug); // requireManagePage inside
  if (!result.ok) throw new Error("Could not load the public page menu");
  return (
    <PublicMenuEditor
      data={result.data}
      publicHref={await tenantHref(slug, "/")}
      tabHrefs={await menuTabHrefs(slug)}
    />
  );
}
