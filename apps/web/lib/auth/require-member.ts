import "server-only";
import { forbidden, redirect } from "next/navigation";
import type { TenantRole } from "@repo/shared";
import { createClient } from "@/lib/supabase/server";
import { getMembership, type Membership } from "@/lib/tenant/get-membership";
import { getTenantBySlug, type TenantWithFormat } from "@/lib/tenant/get-tenant";
import { tenantHref } from "@/lib/routing/tenant-path.server";
import { safeNext } from "./safe-next";

/** Includes the plan and its features (same RPC as the role), so `requireFeature` costs no second call. */
export type RequiredMember = { tenant: TenantWithFormat } & Membership;

/**
 * Gate a staff route. The tenant comes from the route `slug` only.
 * - unknown tenant -> notFound() (404)
 * - signed out -> redirect to the tenant's login, with `?next=<opts.next>` when
 *   given. A layout cannot read its own path, so the caller passes the
 *   tenant-relative path (e.g. "/pos"); it is sanitised with `safeNext` and
 *   omitted when unsafe.
 * - signed in but not a member of this tenant -> forbidden() (403)
 * - member whose role is not in `roles` -> forbidden() (403)
 *
 * Reads cookies/headers: call it behind <Suspense>, or in a layout that
 * exports `instant = false` (plan L9) so 404/redirect/403 get real statuses.
 */
export async function requireMember(
  slug: string,
  roles?: readonly TenantRole[],
  opts: { next?: string } = {},
): Promise<RequiredMember> {
  const tenant = await getTenantBySlug(slug); // notFound() when unknown

  const membership = await getMembership(tenant.id);
  if (!membership) {
    const { data } = await (await createClient()).auth.getUser();
    if (!data.user) {
      const next = safeNext(opts.next);
      const login = await tenantHref(
        tenant.slug,
        next ? `/login?next=${encodeURIComponent(next)}` : "/login",
      );
      redirect(login);
    }
    forbidden(); // signed in, not a member of this tenant
  }

  if (roles && !roles.includes(membership.role)) forbidden();
  return { tenant, ...membership };
}
