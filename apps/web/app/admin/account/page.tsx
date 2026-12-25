import type { Metadata } from "next";
import { connection } from "next/server";
import { AccountView } from "@/components/account/AccountView";
import { AdminHeader } from "@/components/admin/AdminHeader";
import { isDemoOnlyAccount, loadMyTenants } from "@/lib/account/memberships";
import { getMyTheme } from "@/lib/account/theme";
import { requireAdmin } from "@/lib/auth/require-admin";
import { createClient } from "@/lib/supabase/server";
import { changeAdminPassword, updateAdminTheme } from "./actions";

export const instant = false;

export const metadata: Metadata = { title: "My account" };

export default async function AdminAccountPage() {
  await connection();
  const admin = await requireAdmin({ next: "/admin/account" });
  const tenants = await loadMyTenants(await createClient(), admin.userId);
  if (!tenants) throw new Error("Could not load the account");
  const theme = (await getMyTheme())?.theme ?? "system";
  return (
    <>
      <AdminHeader email={admin.email} />
      <main className="mx-auto w-full max-w-2xl flex-1 px-5 py-6 sm:px-8">
        <AccountView
          email={admin.email}
          locked={isDemoOnlyAccount(tenants)}
          theme={theme}
          passwordAction={changeAdminPassword}
          themeAction={updateAdminTheme}
        />
      </main>
    </>
  );
}
