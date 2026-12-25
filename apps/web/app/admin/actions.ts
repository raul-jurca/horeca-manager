"use server";

import { updateTag } from "next/cache";
import { redirect } from "next/navigation";
import {
  ADMIN_ERROR_CODES,
  adminTenantRowSchema,
  setTenantCurrencyInputSchema,
  setTenantCurrencyResultSchema,
  adminReauthSchema,
  adminSignInSchema,
  type SetTenantCurrencyResult,
} from "@repo/shared";
import { ADMIN_HOME, safeAdminNext } from "@/lib/auth/admin-next";
import type { AdminActionError, AdminActionResult, AdminFormResult } from "@/lib/auth/admin-types";
import { clearReauthToken, issueReauthToken } from "@/lib/auth/reauth-token";
import { requireAdminResult } from "@/lib/auth/require-admin";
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

  await issueReauthToken("admin", data.user.id);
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

  const supabase = await createClient();
  const { data: current, error: userError } = await supabase.auth.getUser();
  if (!current.user?.email) {
    return {
      ok: false,
      error:
        userError && (!userError.status || userError.status >= 500) ? "unavailable" : "signed_out",
    };
  }
  const admin = await supabase.rpc("is_platform_admin");
  if (admin.error) return { ok: false, error: "unavailable" };
  if (admin.data !== true) return { ok: false, error: "forbidden" };

  const { data, error } = await supabase.auth.signInWithPassword({
    email: current.user.email,
    password: parsed.data.password,
  });
  if (error || data.user?.id !== current.user.id)
    return { ok: false, error: authError(error?.status) };

  await issueReauthToken("admin", current.user.id);
  redirect(safeAdminNext(field(formData, "next")) ?? ADMIN_HOME);
}

/** Clear the re-auth token, sign out this browser and go to the login. Works as a plain `<form action>`. */
export async function adminSignOut(): Promise<void> {
  await clearReauthToken("admin");
  await (await createClient()).auth.signOut({ scope: "local" });
  redirect("/admin/login");
}

/**
 * Change a restaurant's currency (spec 009 AC 10, plan L6). Platform admin with a valid token only
 * (`requireAdminResult`); the database re-checks the role and refuses while an order is open
 * (`open_orders`). The slug for the cache tags is read from the tenant list, never from the client; then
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

  const supabase = await createClient();
  const listed = await supabase.rpc("admin_list_tenants");
  if (listed.error) return { ok: false, error: mapRpcError(listed.error.code) };
  const rows = adminTenantRowSchema.array().safeParse(listed.data);
  if (!rows.success) return { ok: false, error: "unavailable" };
  const tenant = rows.data.find((t) => t.id === tenant_id);
  if (!tenant) return { ok: false, error: "not_found" };

  const changed = await supabase.rpc("set_tenant_currency", {
    p_tenant_id: tenant_id,
    p_currency: currency,
  });
  if (changed.error) return { ok: false, error: mapRpcError(changed.error.code) };
  const format = setTenantCurrencyResultSchema.safeParse(changed.data?.[0]);
  if (!format.success) return { ok: false, error: "unavailable" };

  for (const tag of [`tenant:${tenant.slug}`, `tenant:${tenant.id}:menu`, "tenants"]) {
    updateTag(tag);
  }
  return { ok: true, data: format.data };
}

function mapRpcError(code: string | undefined): AdminActionError {
  switch (code) {
    case ADMIN_ERROR_CODES.forbidden:
      return "forbidden";
    case ADMIN_ERROR_CODES.invalid_input:
      return "invalid_input";
    case ADMIN_ERROR_CODES.not_found:
      return "not_found";
    case ADMIN_ERROR_CODES.open_orders:
      return "open_orders";
    default:
      return "unavailable";
  }
}
