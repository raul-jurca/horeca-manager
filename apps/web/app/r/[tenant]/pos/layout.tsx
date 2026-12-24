import type { Metadata } from "next";
import { connection } from "next/server";
import { StaffHeader } from "@/components/staff/StaffHeader";
import { areaRoles } from "@/lib/domain/staff-areas";
import { requireFeature } from "@/lib/plans/require-feature";

// Reads cookies via requireMember, so it blocks. The real 307/403 statuses come from
// proxy.ts (gate-tenant.ts); requireMember is the server-side authority behind it.
export const instant = false;

export const metadata: Metadata = { title: "POS", robots: { index: false } };

export default async function PosLayout({ children, params }: LayoutProps<"/r/[tenant]/pos">) {
  // Supabase's session check reads Date.now(); wait for a real request first.
  await connection();
  const { tenant: slug } = await params;
  const { tenant, user, role } = await requireFeature(
    slug,
    // The layout also wraps the stations (/pos/kitchen, /pos/bar), which need `kds`, not `pos`:
    // it admits either. Each page checks its own feature; the proxy decides per route.
    ["pos", "kds"],
    areaRoles("pos"),
    { next: "/pos" },
  );
  return (
    <>
      <StaffHeader
        tenantName={tenant.name}
        tenantSlug={tenant.slug}
        userEmail={user.email}
        role={role}
      />
      <main className="mx-auto w-full max-w-5xl flex-1 p-4 sm:p-6">{children}</main>
    </>
  );
}
