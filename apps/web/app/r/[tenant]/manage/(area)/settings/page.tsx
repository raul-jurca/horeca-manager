import type { Metadata } from "next";
import { connection } from "next/server";
import { SettingsPageView } from "@/components/manage/settings/SettingsPageView";
import { loadSettingsPage } from "@/lib/manage/settings";

// Reads the session and the manage token (the layout does not re-render on client navigation).
export const instant = false;

export const metadata: Metadata = { title: "Settings", robots: { index: false } };

/** `/manage/settings` (spec 006 AC 6-8): profile, opening hours and the money display. */
export default async function SettingsPage({ params }: PageProps<"/r/[tenant]/manage/settings">) {
  await connection();
  const result = await loadSettingsPage((await params).tenant); // requireManagePage inside
  if (!result.ok) throw new Error("Could not load the settings");
  return <SettingsPageView data={result.data} />;
}
