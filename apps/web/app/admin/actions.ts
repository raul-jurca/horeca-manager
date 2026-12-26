"use server";

import { updateTag } from "next/cache";
import { redirect } from "next/navigation";
import {
  setTenantCurrencyInputSchema,
  setTenantCurrencyResultSchema,
  adminReauthSchema,
  adminSignInSchema,
  type SetTenantCurrencyResult,
} from "@repo/shared";
import { adminRpc } from "@/lib/admin/admin-rpc";
import { mapAdminRpcError } from "@/lib/admin/errors";
import { getTenantSlug } from "@/lib/admin/tenant-slug";
import { ADMIN_HOME, safeAdminNext } from "@/lib/auth/admin-next";
import type { AdminActionError, AdminActionResult, AdminFormResult } from "@/lib/auth/admin-types";
import { clearReauthToken, issueReauthToken } from "@/lib/auth/reauth-token";
import { requireAdminResult } from "@/lib/auth/require-admin";
import { signOutEndingManageSessions } from "@/lib/auth/sign-out";
import { emailKey } from "@/lib/rate-limit/key";
import { refusal } from "@/lib/rate-limit/result";
import { requestIp, takeRateLimits } from "@/lib/rate-limit/take";
import { currentSessionId } from "@/lib/auth/session-id";
import { createClient } from "@/lib/supabase/server";

/** Empty or missing form field -> undefined. */
function field(formData: FormData, name: string): string | undefined {
  const v = formData.get(name);
  return typeof v === "string" && v !== "" ? v : undefined;
}

/** Supabase Auth error -> code. 4xx is bad credentials (not revealed further); 5xx and 429 are "unavailable". */
function authError(status: number | undefined): AdminActionError {
  const s = status ?? 400;
  return s >= 500 || s === 429 ? "unavailable" : "invalid_credentials";
}

/**
 * Platform admin sign-in (spec 009 AC 8). The tenant `signIn` is not reusable: it signs out users who
 * are not members. Email and password go to Supabase Auth; then `is_platform_admin()` must be true. A
 * valid account that is not an admin is signed out again and gets the same error as a wrong password,
 * so the form does not reveal who is an admin. The password was just verified, so the re-auth token is
 * issued here, then it redirects to `next` (an /admin path) or /admin. Use with useActionState.
 */
export async function adminSignIn(
  _prev: AdminFormResult | null,
  formData: FormData,
): Promise<AdminFormResult> {
  const parsed = adminSignInSchema.safeParse({
    email: field(formData, "email"),
    password: field(formData, "password"),
  });
  if (!parsed.success) return { ok: false, error: "invalid_input" };

  // Before any Auth call (spec 007 AC 10, 11). `adminSignIn` and `adminReauth` share their buckets.
  const limited = await takeRateLimits(
    { bucket: "admin-signin.ip", value: await requestIp() },
    { bucket: "admin-signin.email", value: emailKey(parsed.data.email) },
  );
  if (!limited.ok) return refusal(limited, { ok: false, error: "unavailable" });

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithPassword(parsed.data);
  if (error || !data.user) return { ok: false, error: authError(error?.status) };

  // The same client now carries the new session, so the RPC runs as this user.
  const admin = await supabase.rpc("is_platform_admin");
  if (admin.error) {
    await supabase.auth.signOut({ scope: "local" });
    return { ok: false, error: "unavailable" };
  }
  if (admin.data !== true) {
    await supabase.auth.signOut({ scope: "local" });
    return { ok: false, error: "invalid_credentials" };
  }

  const sessionId = await currentSessionId(supabase);
  if (!sessionId) {
    await supabase.auth.signOut({ scope: "local" }); // no half-signed-in state without a token to go with it
    return { ok: false, error: "unavailable" };
  }
  await issueReauthToken("admin", data.user.id, sessionId);
  redirect(safeAdminNext(field(formData, "next")) ?? ADMIN_HOME);
}

/**
 * Password re-auth for the CURRENT user (spec 009 AC 8): verifies their password against Supabase Auth
 * with the email of the signed-in account (never one from the form), checks they are a platform
 * admin, issues the 10-minute idle token and redirects to `next` or /admin.
 */
export async function adminReauth(
  _prev: AdminFormResult | null,
  formData: FormData,
): Promise<AdminFormResult> {
  const parsed = adminReauthSchema.safeParse({ password: field(formData, "password") });
  if (!parsed.success) return { ok: false, error: "invalid_input" };

  // The IP bucket first, before any Auth call. The email bucket needs the signed-in user's own address (never one
  // from the form), so it follows `getUser` and still comes before the role check and the password.
  const ipLimit = await takeRateLimits({ bucket: "admin-signin.ip", value: await requestIp() });
  if (!ipLimit.ok) return refusal(ipLimit, { ok: false, error: "unavailable" });

  const supabase = await createClient();
  const { data: current, error: userError } = await supabase.auth.getUser();
  if (!current.user?.email) {
    return {
      ok: false,
      error:
        userError && (!userError.status || userError.status >= 500) ? "unavailable" : "signed_out",
    };
  }
  const emailLimit = await takeRateLimits({
    bucket: "admin-signin.email",
    value: emailKey(current.user.email),
  });
  if (!emailLimit.ok) return refusal(emailLimit, { ok: false, error: "unavailable" });
  const admin = await supabase.rpc("is_platform_admin");
  if (admin.error) return { ok: false, error: "unavailable" };
  if (admin.data !== true) return { ok: false, error: "forbidden" };

  const { data, error } = await supabase.auth.signInWithPassword({
    email: current.user.email,
    password: parsed.data.password,
  });
  if (error || data.user?.id !== current.user.id)
    return { ok: false, error: authError(error?.status) };

  // `signInWithPassword` above started a new session: the token is bound to that one.
  const sessionId = await currentSessionId(supabase);
  if (!sessionId) return { ok: false, error: "unavailable" };
  await issueReauthToken("admin", current.user.id, sessionId);
  redirect(safeAdminNext(field(formData, "next")) ?? ADMIN_HOME);
}

/** Clear the re-auth token, sign out this browser and go to the login. Works as a plain `<form action>`. */
export async function adminSignOut(): Promise<void> {
  await clearReauthToken("admin");
  await clearReauthToken("manage");
  await signOutEndingManageSessions(await createClient());
  redirect("/admin/login");
}

/**
 * Change a restaurant's currency (spec 009 AC 10, plan L6). Platform admin with a valid token only
 * (`requireAdminResult`); the database re-checks the role and refuses while an order is open
 * (`open_orders`). The slug for the cache tags is read from the database by id, never from the client; then
 * `updateTag` drops the public page, the menu and the tenant list, so the public page and the POS
 * show the new format at once.
 */
export async function setTenantCurrency(
  input: unknown,
): Promise<AdminActionResult<SetTenantCurrencyResult>> {
  const guard = await requireAdminResult();
  if (!guard.ok) return guard;

  const parsed = setTenantCurrencyInputSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "invalid_input" };
  const { tenant_id, currency } = parsed.data;

  const tenant = await getTenantSlug(tenant_id);
  if (!tenant.ok) return tenant;

  const changed = await adminRpc(guard.data, "set_tenant_currency", {
    p_tenant_id: tenant_id,
    p_currency: currency,
  });
  if (changed.error) return { ok: false, error: mapAdminRpcError(changed.error.code) };
  const format = setTenantCurrencyResultSchema.safeParse(changed.data?.[0]);
  if (!format.success) return { ok: false, error: "unavailable" };

  for (const tag of [`tenant:${tenant.slug}`, `tenant:${tenant_id}:menu`, "tenants"]) {
    updateTag(tag);
  }
  return { ok: true, data: format.data };
}
