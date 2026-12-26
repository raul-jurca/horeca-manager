"use server";

import { redirect } from "next/navigation";
import {
  ACCOUNT_ERROR_CODES,
  MANAGE_ERROR_CODES,
  manageCloseSchema,
  manageUnlockSchema,
  type ManageAccessError,
} from "@repo/shared";
import { issueManageToken, clearReauthToken } from "@/lib/auth/reauth-token";
import { checkManageAccess } from "@/lib/auth/require-manage";
import { MANAGE_BASE, MANAGE_UNLOCK_PATH, safeManageNext } from "@/lib/domain/manage-area";
import { refusal, type RateLimitedResult } from "@/lib/rate-limit/result";
import { requestIp, takeRateLimits } from "@/lib/rate-limit/take";
import { createClient } from "@/lib/supabase/server";
import { tenantHref } from "@/lib/routing/tenant-path.server";
import { getTenantBySlug } from "@/lib/tenant/get-tenant";

/** A failed re-auth. Success never returns: it redirects (as `adminReauth` does), so use `useActionState`. */
export type ManageUnlockResult = { ok: false; error: ManageAccessError } | RateLimitedResult;

/** Empty or missing form field -> undefined. */
function field(formData: FormData, name: string): string | undefined {
  const v = formData.get(name);
  return typeof v === "string" && v !== "" ? v : undefined;
}

/**
 * Password re-auth for `/manage` (spec 006 AC 2, plan U1). Order: parse -> session, active member, role
 * owner or manager, plan feature (`checkManageAccess`, the same steps as the guard) -> password.
 *
 * The password goes to `manage_open_session` (ADR 0016): the database checks role and plan, then the
 * SIGNED-IN user's own password (`verify_my_password`: no second session, wrong attempts counted, PW001 after 5
 * in 15 minutes) and opens the manage session of this Auth session in this tenant. The email is the
 * session's, never the form's. On success the cookie token is issued for THIS user and the tenant the form's
 * slug resolves to (re-resolved on the server), then it redirects to a sanitised `next` or `/manage`.
 *
 * Errors: `invalid_input`, `signed_out`, `forbidden` (not an active owner or manager here),
 * `not_in_plan`, `wrong_password`, `too_many_attempts`, `unavailable`. A 42501 with detail `session` (the Auth session
 * is gone) is `signed_out`: sign in again. An unknown slug is a 404 (the tenant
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

  // The IP bucket first; the per-user one needs the session's user, so it follows the access check but still comes
  // before the password reaches the database (spec 007 AC 10, 11). The database's own 5-in-15 count stays.
  const ipLimit = await takeRateLimits({ bucket: "manage-reauth.ip", value: await requestIp() });
  if (!ipLimit.ok) return refusal(ipLimit, { ok: false, error: "unavailable" });

  const access = await checkManageAccess(slug);
  if (!access.ok) return access;
  const { supabase, data: ctx, sessionId } = access;

  const userLimit = await takeRateLimits({ bucket: "manage-reauth.user", value: ctx.user.id });
  if (!userLimit.ok) return refusal(userLimit, { ok: false, error: "unavailable" });

  // The database opens the manage session (ADR 0016): role and plan, then the password, then the session row.
  const check = await supabase.rpc("manage_open_session", {
    p_tenant_id: ctx.tenant.id,
    p_password: password,
  });
  if (check.error) {
    if (check.error.code === ACCOUNT_ERROR_CODES.too_many_attempts) {
      return { ok: false, error: "too_many_attempts" };
    }
    if (check.error.code === MANAGE_ERROR_CODES.forbidden) {
      // detail `session`: the JWT has no session id, or its Auth session is gone -> sign in again
      return { ok: false, error: check.error.details === "session" ? "signed_out" : "forbidden" };
    }
    if (check.error.code === "PL001") return { ok: false, error: "not_in_plan" };
    return { ok: false, error: "unavailable" };
  }
  if (check.data !== true) return { ok: false, error: "wrong_password" };

  try {
    // If this fails the database session stays open without a cookie: harmless, it idles out in 10 minutes.
    await issueManageToken(ctx.user.id, ctx.tenant.id, sessionId);
  } catch {
    return { ok: false, error: "unavailable" }; // secret missing or too short: never open
  }
  redirect(await tenantHref(ctx.tenant.slug, safeManageNext(next) ?? MANAGE_BASE));
}

/**
 * "Close now" (spec 006 AC 3): ends the database session (`manage_close_session`, never an error) and clears the
 * manage token at once, then lands on the re-auth form. Needs no session: without one the database call is a
 * no-op and the cookie is dropped anyway. Works as a plain `<form action>` with a hidden
 * `tenant` (the slug, used only to build the redirect; an unknown slug is a 404).
 */
export async function manageClose(formData: FormData): Promise<void> {
  const parsed = manageCloseSchema.safeParse({ tenant: field(formData, "tenant") });
  const tenant = await getTenantBySlug(parsed.success ? parsed.data.tenant : "");
  try {
    await (await createClient()).rpc("manage_close_session", { p_tenant_id: tenant.id });
  } catch {
    // best effort: the cookie goes either way and the database's idle limit is the backstop
  }
  await clearReauthToken("manage");
  redirect(await tenantHref(tenant.slug, MANAGE_UNLOCK_PATH));
}
