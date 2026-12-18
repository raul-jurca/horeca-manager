import type { Metadata } from "next";
import { connection } from "next/server";
import { StaffHeader } from "@/components/staff/StaffHeader";
import { requireMember } from "@/lib/auth/require-member";

// Reads cookies via requireMember; blocking so redirect/403 get real statuses (plan L9).
export const instant = false;

export const metadata: Metadata = { title: "Manage", robots: { index: false } };

export default async function ManageLayout({
  children,
  params,
}: LayoutProps<"/r/[tenant]/manage">) {
  // Supabase's session check reads Date.now(); wait for a real request first.
  await connection();
  const { tenant: slug } = await params;
  const { tenant, user, role } = await requireMember(slug, ["owner", "manager"], {
    next: "/manage",
  });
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
