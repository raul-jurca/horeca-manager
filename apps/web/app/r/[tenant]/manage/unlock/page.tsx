import type { Metadata } from "next";
import { connection } from "next/server";
import { forbidden, redirect } from "next/navigation";
import { Card } from "@/components/ui";
import { loadManageUnlockView } from "@/lib/manage/unlock-view";
import { tenantHref } from "@/lib/routing/tenant-path.server";

export const instant = false;

export const metadata: Metadata = { title: "Enter Admin", robots: { index: false } };

/**
 * STUB (task A2, spec 006 AC 2): only the route the proxy and `requireManagePage` redirect to. The frontend
 * task A3 builds the real form (screens 11 and M13) on `loadManageUnlockView` and the `manageUnlock` action.
 */
export default async function ManageUnlockPage({
  params,
  searchParams,
}: PageProps<"/r/[tenant]/manage/unlock">) {
  await connection();
  const { tenant: slug } = await params;
  const sp = await searchParams;
  const next = typeof sp.next === "string" ? sp.next : undefined;
  const view = await loadManageUnlockView(slug, next);
  if (!view.ok) {
    if (view.error === "signed_out") {
      redirect(await tenantHref(slug, `/login?next=${encodeURIComponent("/manage")}`));
    }
    if (view.error === "unavailable") throw new Error("Could not verify the manage session");
    forbidden();
  }
  return (
    <Card as="section" className="space-y-2 sm:px-8 sm:py-8">
      <h1 className="text-title font-semibold text-ink">To enter Admin, type your password</h1>
      <p className="text-body text-ink-muted">Signed in as {view.data.email}</p>
    </Card>
  );
}
