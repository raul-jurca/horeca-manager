"use server";

import { redirect } from "next/navigation";
import { demoSignInSchema, signInSchema, tenantSlugSchema, type TenantPublic } from "@repo/shared";
import { clearReauthToken } from "@/lib/auth/reauth-token";
import { demoCredentials, isDemoTenant } from "@/lib/auth/demo";
import { MANAGE_BASE, MANAGE_UNLOCK_PATH, safeManageNext } from "@/lib/domain/manage-area";
import { homePathForRole } from "@/lib/auth/roles";
import { normalizeNext } from "@/lib/auth/safe-next";
import type { SignInResult } from "@/lib/auth/types";
import { tenantHref } from "@/lib/routing/tenant-path.server";
import { signOutEndingManageSessions } from "@/lib/auth/sign-out";
import { refusal } from "@/lib/rate-limit/result";
import { emailKey } from "@/lib/rate-limit/key";
import { requestIp, takeRateLimits } from "@/lib/rate-limit/take";
import { createClient } from "@/lib/supabase/server";
import { getMembership } from "@/lib/tenant/get-membership";
import { getTenantBySlug } from "@/lib/tenant/get-tenant";
import { isTenantDeactivated } from "@/lib/tenant/get-tenant-status";

/** Empty or missing form field -> undefined. */
function field(formData: FormData, name: string): string | undefined {
  const v = formData.get(name);
  return typeof v === "string" && v !== "" ? v : undefined;
}

/**
 * Shared tail of both sign-in paths. Refuses a deactivated restaurant first. Signs in with the cookie-bound client,
 * then requires membership of THIS tenant: a valid account that is not staff
 * here is signed out again (decision: no half-signed-in state on a tenant
 * where the user is nobody, and the form can say why). On success redirects
 * (never returns).
 */
async function signInAndRedirect(
  tenant: TenantPublic,
  credentials: { email: string; password: string },
  next: string | undefined,
): Promise<SignInResult> {
  // A deactivated restaurant (spec 009 amendment 3, AC 9) signs nobody in. This comes first, so the refusal does not
  // count as a password attempt and no session is created: a user who is already signed in keeps theirs, because they
  // may belong to other restaurants. The state is read fresh, not from the cached tenant.
  try {
    if (await isTenantDeactivated(tenant.slug)) return { ok: false, error: "tenant_deactivated" };
  } catch {
    return { ok: false, error: "unavailable" };
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword(credentials);
  if (error) {
    // 4xx = bad credentials / unconfirmed; do not reveal which. 5xx = backend trouble.
    const status = error.status ?? 400;
    return {
      ok: false,
      error: status >= 500 || status === 429 ? "unavailable" : "invalid_credentials",
    };
  }

  // getMembership is React-cache()d per request: calling it before sign-in in
  // the same request would return a stale null.
  let membership: Awaited<ReturnType<typeof getMembership>>;
  try {
    membership = await getMembership(tenant.id);
  } catch {
    // Do not leave a signed-in session behind when the membership check fails.
    await supabase.auth.signOut({ scope: "local" });
    return { ok: false, error: "unavailable" };
  }
  if (!membership) {
    // `getMembership` has no row for a turned-off member too: ask which it is (the call answers only for the
    // caller's own row), while the session still exists. A failed call is the plain "not staff" (fail closed).
    const off = await supabase.rpc("my_membership_off", { p_tenant_id: tenant.id });
    await supabase.auth.signOut({ scope: "local" });
    return { ok: false, error: off.data === true ? "access_off" : "not_a_member" };
  }

  // A new session starts without a manage token, whatever an earlier one left in this browser.
  await clearReauthToken("manage");
  const target = normalizeNext(next) ?? homePathForRole(membership.role);
  // A /manage target goes straight to the password form with `next`. Redirecting to /manage and letting the
  // proxy 307 it would leave the address bar on /manage while the unlock form is on screen: the client
  // follows a redirect of the action's own fetch without changing the URL.
  const managePath = safeManageNext(target);
  const destination = managePath
    ? `${MANAGE_UNLOCK_PATH}${managePath === MANAGE_BASE ? "" : `?next=${encodeURIComponent(managePath)}`}`
    : target;
  redirect(await tenantHref(tenant.slug, destination));
}

/**
 * Email + password sign-in. Use with useActionState. `tenant` in the form is
 * the slug of the page (a slug, never an id); it is re-resolved and
 * membership is verified server-side.
 */
export async function signIn(
  _prev: SignInResult | null,
  formData: FormData,
): Promise<SignInResult> {
  const parsed = signInSchema.safeParse({
    email: field(formData, "email"),
    password: field(formData, "password"),
    tenant: field(formData, "tenant"),
    next: field(formData, "next"),
  });
  if (!parsed.success) return { ok: false, error: "invalid_input" };

  // Before any work (spec 007 AC 10, 11): every attempt counts, a right password too. The IP first, so a refused IP
  // does not also burn the email's counter.
  const limited = await takeRateLimits(
    { bucket: "signin.ip", value: await requestIp() },
    { bucket: "signin.email", value: emailKey(parsed.data.email) },
  );
  if (!limited.ok) return refusal(limited, { ok: false, error: "unavailable" });

  const tenant = await getTenantBySlug(parsed.data.tenant); // notFound() when unknown
  return signInAndRedirect(
    tenant,
    { email: parsed.data.email, password: parsed.data.password },
    parsed.data.next,
  );
}

/**
 * One-click demo login. Accepts `(formData)` or `(prevState, formData)` so it
 * works as a plain form action wrapper and with useActionState. Only a tenant
 * slug and a role come from the client; email and password are server-side, and
 * the tenant must be the demo tenant (`is_demo`).
 */
export async function demoSignIn(formData: FormData): Promise<SignInResult>;
export async function demoSignIn(prev: unknown, formData: FormData): Promise<SignInResult>;
export async function demoSignIn(a: unknown, b?: FormData): Promise<SignInResult> {
  const formData = b ?? a;
  if (!(formData instanceof FormData)) return { ok: false, error: "invalid_input" };
  const parsed = demoSignInSchema.safeParse({
    tenant: field(formData, "tenant"),
    role: field(formData, "role"),
  });
  if (!parsed.success) return { ok: false, error: "invalid_input" };

  const limited = await takeRateLimits({ bucket: "demo-login.ip", value: await requestIp() });
  if (!limited.ok) return refusal(limited, { ok: false, error: "unavailable" });

  const tenant = await getTenantBySlug(parsed.data.tenant);
  // One-click logins exist only on the demo tenant; any other tenant is refused here, on the server.
  if (!isDemoTenant(tenant)) return { ok: false, error: "demo_disabled" };
  return signInAndRedirect(tenant, demoCredentials(parsed.data), undefined);
}

/**
 * Sign out and go to the tenant's public page. Returns void so it can be a
 * `<form action>`; an invalid or unknown tenant 404s via getTenantBySlug.
 */
export async function signOut(formData: FormData): Promise<void> {
  const slug = tenantSlugSchema.safeParse(field(formData, "tenant"));
  const tenant = await getTenantBySlug(slug.success ? slug.data : "");
  // The manage token goes with the session (spec 006 AC 3).
  await clearReauthToken("manage");
  const supabase = await createClient();
  await signOutEndingManageSessions(supabase);
  redirect(await tenantHref(tenant.slug, "/"));
}
