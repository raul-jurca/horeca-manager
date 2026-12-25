import type { Metadata } from "next";
import { connection } from "next/server";
import { StaffPageView } from "@/components/manage/staff/StaffPageView";
import { loadStaffPage } from "@/lib/manage/staff";

// Reads the session and the manage token (the layout does not re-render on client navigation).
export const instant = false;

export const metadata: Metadata = { title: "Staff", robots: { index: false } };

/** `/manage/staff` (spec 006 AC 19-27): the team, the open invitations and the invite form. */
export default async function StaffPage({ params }: PageProps<"/r/[tenant]/manage/staff">) {
  // The session check reads Date.now(); wait for a real request first (as the other manage pages do).
  await connection();
  const result = await loadStaffPage((await params).tenant); // requireManagePage inside
  if (!result.ok) throw new Error("Could not load the staff list");
  return <StaffPageView data={result.data} nowIso={new Date().toISOString()} />;
}
