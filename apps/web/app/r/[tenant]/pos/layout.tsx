import type { Metadata } from "next";
import { connection } from "next/server";
import { StaffHeader } from "@/components/staff/StaffHeader";
import { requireMember } from "@/lib/auth/require-member";
import { areaRoles } from "@/lib/domain/staff-areas";

// Reads cookies via requireMember, so it blocks. The real 307/403 statuses come from
// proxy.ts (gate-tenant.ts); requireMember is the server-side authority behind it.
export const instant = false;

export const metadata: Metadata = { title: "POS", robots: { index: false } };

export default async function PosLayout({ children, params }: LayoutProps<"/r/[tenant]/pos">) {
  // Supabase's session check reads Date.now(); wait for a real request first.
  await connection();
  const { tenant: slug } = await params;
  const { tenant, displayName, role } = await requireMember(slug, areaRoles("pos"), {
    next: "/pos",
  });
  return (
    <>
      <StaffHeader
        tenantName={tenant.name}
        tenantSlug={tenant.slug}
        displayName={displayName}
        role={role}
      />
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 pb-3 pt-3 sm:px-6">{children}</main>
    </>
  );
}
