import "server-only";
import { guardDemoAccount } from "@/lib/auth/demo";
import { requireMember, type RequiredMember } from "@/lib/auth/require-member";
import { createClient } from "@/lib/supabase/server";
import type { Actor } from "./core";
import { isDemoOnlyAccount, loadMyTenants } from "./memberships";
import type { AccountResult } from "./types";

/**
 * Who is calling an account action on a restaurant page. The tenant comes from the route slug only and
 * `requireMember` checks the session and the membership (404 / redirect / 403 as on every staff page).
 *
 * `locked` is the demo guard (spec 010 AC 7, spec 013 AC 5): true on the demo restaurant, and for any
 * account that belongs only to demo restaurants. When the memberships cannot be read the answer is an
 * error, never "not locked".
 */
export async function tenantActor(
  slug: string,
): Promise<
  { ok: true; member: RequiredMember; actor: Actor } | Extract<AccountResult, { ok: false }>
> {
  const member = await requireMember(slug, undefined, { next: "/account" });
  const supabase = await createClient();
  let locked = guardDemoAccount(member.tenant) !== null;
  if (!locked) {
    const tenants = await loadMyTenants(supabase, member.user.id);
    if (!tenants) return { ok: false, error: "unavailable" };
    locked = isDemoOnlyAccount(tenants);
  }
  return { ok: true, member, actor: { supabase, userId: member.user.id, locked } };
}
