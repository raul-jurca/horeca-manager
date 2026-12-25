import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { ThemeSetting } from "@/components/account/ThemeSetting";
import { touchMemberSeen } from "@/lib/manage/touch-seen";
import { StaffHeader } from "@/components/staff/StaffHeader";
import { requireMember } from "@/lib/auth/require-member";

// Reads cookies via requireMember, so it blocks. The real 307/403 statuses come from proxy.ts
// (gate-tenant.ts, area `account`); requireMember is the server-side authority behind it.
export const instant = false;

export const metadata: Metadata = { title: "My account", robots: { index: false } };

export default async function AccountLayout({
  children,
  params,
}: LayoutProps<"/r/[tenant]/account">) {
  // Supabase's session check reads Date.now(); wait for a real request first.
  await connection();
  const { tenant: slug } = await params;
  const { tenant, displayName, role, features } = await requireMember(slug, undefined, {
    next: "/account",
  });
  await touchMemberSeen(tenant.id); // after the response: "Last active" on /manage/staff
  return (
    <>
      <Suspense fallback={null}>
        <ThemeSetting />
      </Suspense>
      <StaffHeader
        tenantName={tenant.name}
        tenantSlug={tenant.slug}
        displayName={displayName}
        role={role}
        features={features}
      />
      <main className="mx-auto w-full max-w-2xl flex-1 px-4 py-6 sm:px-6">{children}</main>
    </>
  );
}
