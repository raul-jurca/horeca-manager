"use server";

import { redirect } from "next/navigation";
import {
  ACCOUNT_ERROR_CODES,
  manageCloseSchema,
  manageUnlockSchema,
  type ManageAccessError,
} from "@repo/shared";
import { issueManageToken, clearReauthToken } from "@/lib/auth/reauth-token";
import { checkManageAccess } from "@/lib/auth/require-manage";
import { MANAGE_BASE, MANAGE_UNLOCK_PATH, safeManageNext } from "@/lib/domain/manage-area";
import { tenantHref } from "@/lib/routing/tenant-path.server";
import { getTenantBySlug } from "@/lib/tenant/get-tenant";

/** A failed re-auth. Success never returns: it redirects (as `adminReauth` does), so use `useActionState`. */
export type ManageUnlockResult = { ok: false; error: ManageAccessError };

/** Empty or missing form field -> undefined. */
function field(formData: FormData, name: string): string | undefined {
  const v = formData.get(name);
  return typeof v === "string" && v !== "" ? v : undefined;
}

/**
 * Password re-auth for `/manage` (spec 006 AC 2, plan U1). Order: parse -> session, active member, role
 * owner or manager, plan feature (`checkManageAccess`, the same steps as the guard) -> password.
 *
 * The password goes to `verify_my_password` (spec 010): checked against the SIGNED-IN user's own
 * account, no second session, wrong attempts counted, PW001 after 5 in 15 minutes. The email is the
 * session's, never the form's. On success the token is issued for THIS user and the tenant the form's
 * slug resolves to (re-resolved on the server), then it redirects to a sanitised `next` or `/manage`.
 *
 * Errors: `invalid_input`, `signed_out`, `forbidden` (not an active owner or manager here),
 * `not_in_plan`, `wrong_password`, `too_many_attempts`, `unavailable`. An unknown slug is a 404 (the tenant
 * lookup throws `notFound()`).
 */
export async function manageUnlock(
  _prev: ManageUnlockResult | null,
  formData: FormData,
): Promise<ManageUnlockResult> {
  const parsed = manageUnlockSchema.safeParse({
    tenant: field(formData, "tenant"),
    password: field(formData, "password"),
    next: field(formData, "next"),
  });
  if (!parsed.success) return { ok: false, error: "invalid_input" };
  const { tenant: slug, password, next } = parsed.data;

  const access = await checkManageAccess(slug);
  if (!access.ok) return access;
  const { supabase, data: ctx, sessionId } = access;

  const check = await supabase.rpc("verify_my_password", { p: password });
  if (check.error) {
    if (check.error.code === ACCOUNT_ERROR_CODES.too_many_attempts) {
      return { ok: false, error: "too_many_attempts" };
    }
    if (check.error.code === ACCOUNT_ERROR_CODES.forbidden)
      return { ok: false, error: "signed_out" };
    return { ok: false, error: "unavailable" };
  }
  if (check.data !== true) return { ok: false, error: "wrong_password" };

  try {
    await issueManageToken(ctx.user.id, ctx.tenant.id, sessionId);
  } catch {
    return { ok: false, error: "unavailable" }; // secret missing or too short: never open
  }
  redirect(await tenantHref(ctx.tenant.slug, safeManageNext(next) ?? MANAGE_BASE));
}

/**
 * "Close now" (spec 006 AC 3): clears the manage token at once and lands on the re-auth form. Needs no
 * session: it only drops this browser's own cookie. Works as a plain `<form action>` with a hidden
 * `tenant` (the slug, used only to build the redirect; an unknown slug is a 404).
 */
export async function manageClose(formData: FormData): Promise<void> {
  const parsed = manageCloseSchema.safeParse({ tenant: field(formData, "tenant") });
  const tenant = await getTenantBySlug(parsed.success ? parsed.data.tenant : "");
  await clearReauthToken("manage");
  redirect(await tenantHref(tenant.slug, MANAGE_UNLOCK_PATH));
}
