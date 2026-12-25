import "server-only";
import { demoPasswordFor } from "@/lib/auth/demo";
import { safeManageNext } from "@/lib/domain/manage-area";
import { checkManageAccess } from "@/lib/auth/require-manage";
import type { ManageAccessError } from "@repo/shared";

/**
 * What the `/manage/unlock` page shows (spec 006 AC 2, 5). Server-only.
 *
 * - `email`: the signed-in account's email (never a form field).
 * - `demoPassword`: the demo password on an `is_demo` tenant, else null. This is the ONLY way a password
 *   value reaches a page: the form shows "Demo: the password is ..." when it is a string.
 * - `next`: where to go after unlocking, already sanitised (a `/manage` path) or null.
 */
export type ManageUnlockView = {
  tenant: { slug: string; name: string };
  email: string;
  demoPassword: string | null;
  next: string | null;
};

export async function loadManageUnlockView(
  slug: string,
  rawNext: string | undefined,
): Promise<{ ok: true; data: ManageUnlockView } | { ok: false; error: ManageAccessError }> {
  const access = await checkManageAccess(slug);
  if (!access.ok) return access;
  const { tenant, user } = access.data;
  return {
    ok: true,
    data: {
      tenant: { slug: tenant.slug, name: tenant.name },
      email: user.email ?? "",
      demoPassword: demoPasswordFor(tenant),
      next: safeManageNext(rawNext),
    },
  };
}
