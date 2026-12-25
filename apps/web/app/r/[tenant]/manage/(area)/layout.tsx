import { connection } from "next/server";
import { ManageExit } from "@/components/manage/ManageExit";
import { ManageShell } from "@/components/manage/ManageShell";
import { areaRoles } from "@/lib/domain/staff-areas";
import { requireFeature } from "@/lib/plans/require-feature";

// Reads cookies via requireFeature, so it blocks. Like the parent layout it does not re-render on client
// navigation: every page still calls `requireManagePage` (role, plan and the manage token).
export const instant = false;

/** The frame of the unlocked pages (navigation, session note, "Close now"). The unlock page sits outside it. */
export default async function ManageAreaLayout({
  children,
  params,
}: LayoutProps<"/r/[tenant]/manage">) {
  // Layouts render in parallel with each other: the parent's `connection()` does not cover this one.
  await connection();
  const { tenant: slug } = await params;
  const { tenant, features } = await requireFeature(slug, "menu_admin", areaRoles("manage"), {
    next: "/manage",
  });
  return (
    <>
      <ManageExit tenantSlug={tenant.slug} />
      <ManageShell tenantSlug={tenant.slug} features={features}>
        {children}
      </ManageShell>
    </>
  );
}
