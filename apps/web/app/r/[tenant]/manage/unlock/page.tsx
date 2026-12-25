import type { Metadata } from "next";
import { connection } from "next/server";
import { forbidden, redirect } from "next/navigation";
import { LockedManageNav } from "@/components/manage/LockedManageNav";
import { ManageUnlockForm } from "@/components/manage/ManageUnlockForm";
import { MANAGE_COPY } from "@/lib/copy/manage";
import { loadManageUnlockView } from "@/lib/manage/unlock-view";
import { tenantHref } from "@/lib/routing/tenant-path.server";

export const instant = false;

export const metadata: Metadata = { title: MANAGE_COPY.unlock.pageTitle, robots: { index: false } };

/**
 * The password form of `/manage` (spec 006 AC 2, 5; design screens 11 and M13). Everything it shows comes
 * from `loadManageUnlockView`: the session's email, the demo password (a string on the demo tenant only)
 * and the sanitised `next`.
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
  const [backHref, signInHref] = await Promise.all([
    tenantHref(slug, "/pos"),
    tenantHref(slug, `/login?next=${encodeURIComponent("/manage")}`),
  ]);
  return (
    <div className="flex items-start gap-8">
      <LockedManageNav />
      <div className="mx-auto w-full max-w-lg flex-1 lg:mx-0">
        <ManageUnlockForm
          tenant={view.data.tenant.slug}
          email={view.data.email}
          demoPassword={view.data.demoPassword}
          next={view.data.next}
          backHref={backHref}
          signInHref={signInHref}
        />
      </div>
    </div>
  );
}
