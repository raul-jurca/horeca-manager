import type { Metadata } from "next";
import { connection } from "next/server";
import { MenuAdminView } from "@/components/manage/menu/MenuAdminView";
import { loadMenuAdminPage } from "@/lib/manage/menu";

export const instant = false;

export const metadata: Metadata = { title: "Menu", robots: { index: false } };

/** `/manage/menu` (spec 006 AC 9-13): categories and items. */
export default async function MenuAdminPage({ params }: PageProps<"/r/[tenant]/manage/menu">) {
  await connection();
  const result = await loadMenuAdminPage((await params).tenant); // requireManagePage inside
  if (!result.ok) throw new Error("Could not load the menu");
  return <MenuAdminView data={result.data} />;
}
