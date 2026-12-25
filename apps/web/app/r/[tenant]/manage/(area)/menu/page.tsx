import type { Metadata } from "next";
import { connection } from "next/server";
import { MenuAdminView } from "@/components/manage/menu/MenuAdminView";
import { loadMenuAdminPage } from "@/lib/manage/menu";
import { menuTabHrefs } from "@/lib/manage/menu-tab-hrefs";

export const instant = false;

export const metadata: Metadata = { title: "Menu", robots: { index: false } };

/** `/manage/menu` (spec 006 AC 9-13): categories and items. */
export default async function MenuAdminPage({ params }: PageProps<"/r/[tenant]/manage/menu">) {
  await connection();
  const slug = (await params).tenant;
  const result = await loadMenuAdminPage(slug); // requireManagePage inside
  if (!result.ok) throw new Error("Could not load the menu");
  return <MenuAdminView data={result.data} tabHrefs={await menuTabHrefs(slug)} />;
}
