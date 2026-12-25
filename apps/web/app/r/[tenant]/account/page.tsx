import { connection } from "next/server";
import { AccountView } from "@/components/account/AccountView";
import { isDemoOnlyAccount, loadMyTenants } from "@/lib/account/memberships";
import { getMyTheme } from "@/lib/account/theme";
import { guardDemoAccount } from "@/lib/auth/demo";
import { requireMember } from "@/lib/auth/require-member";
import { loadMyOpenInvites } from "@/lib/invite/load";
import { createClient } from "@/lib/supabase/server";
import { changeMyPassword, updateTheme } from "./actions";

export const instant = false;

export default async function AccountPage({ params }: PageProps<"/r/[tenant]/account">) {
  // Supabase's session check reads Date.now(); wait for a real request first.
  await connection();
  const { tenant: slug } = await params;
  const { tenant, user, displayName } = await requireMember(slug, undefined, { next: "/account" });
  // Locked on the demo restaurant, and for any account that belongs only to demo restaurants (AC 7).
  // A failed read of the memberships fails the page (error boundary) rather than showing it unlocked.
  let locked = guardDemoAccount(tenant) !== null;
  if (!locked) {
    const tenants = await loadMyTenants(await createClient(), user.id);
    if (!tenants) throw new Error("Could not load the account");
    locked = isDemoOnlyAccount(tenants);
  }
  // A failed read hides the section; the invite page itself still works from the emailed link.
  const invites = (await loadMyOpenInvites(await createClient())) ?? [];
  const theme = (await getMyTheme())?.theme ?? "system";
  return (
    <AccountView
      email={user.email ?? ""}
      locked={locked}
      theme={theme}
      name={{ initial: displayName }}
      tenantSlug={tenant.slug}
      invites={invites}
      passwordAction={changeMyPassword}
      themeAction={updateTheme}
    />
  );
}
