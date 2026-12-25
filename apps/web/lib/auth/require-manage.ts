import "server-only";
import { redirect } from "next/navigation";
import {
  memberContextSchema,
  type Feature,
  type ManageAccessError,
  type TenantRole,
} from "@repo/shared";
import { areaRoles } from "@/lib/domain/staff-areas";
import { MANAGE_UNLOCK_PATH, safeManageNext } from "@/lib/domain/manage-area";
import {
  missingFeatures,
  requireFeature,
  type FeatureGate,
  type FeatureNeed,
} from "@/lib/plans/require-feature";
import { tenantHref } from "@/lib/routing/tenant-path.server";
import { createClient } from "@/lib/supabase/server";
import { getTenantBySlug, type TenantWithFormat } from "@/lib/tenant/get-tenant";
import type { Membership } from "@/lib/tenant/get-membership";
import { currentSessionId } from "./session-id";
import { hasValidManageToken, verifyAndSlideManageToken } from "./reauth-token";

/** The default feature of `/manage`: every plan has it. Pages and actions of a gated feature pass their own. */
const BASE_FEATURE: Feature = "menu_admin";

export type ManageContext = { tenant: TenantWithFormat } & Membership;
/** The guard's errors: the password ones belong to the re-auth action only. */
export type ManageGuardError = Exclude<ManageAccessError, "wrong_password" | "too_many_attempts">;
export type ManageGuardResult =
  { ok: true; data: ManageContext } | { ok: false; error: ManageGuardError };

const MANAGE_ROLES: readonly TenantRole[] = areaRoles("manage") ?? [];

/**
 * Steps 1 to 3 of the guard, without the token: session, membership + active flag + role, plan feature.
 * The re-auth action uses it directly (it runs before a token exists); everything else goes through
 * `requireManage`. Also returns the user's cookie-bound client so the caller makes no second one.
 */
export async function checkManageAccess(
  slug: string,
  need: FeatureNeed = BASE_FEATURE,
): Promise<
  | {
      ok: true;
      data: ManageContext;
      supabase: Awaited<ReturnType<typeof createClient>>;
      /** The Supabase session the manage token is bound to. */
      sessionId: string;
    }
  | { ok: false; error: ManageGuardError }
> {
  const tenant = await getTenantBySlug(slug);
  const supabase = await createClient();

  const { data: auth, error: authError } = await supabase.auth.getUser();
  if (!auth.user) {
    const down = authError && (!authError.status || authError.status >= 500);
    return { ok: false, error: down ? "unavailable" : "signed_out" };
  }

  const sessionId = await currentSessionId(supabase);
  if (!sessionId) return { ok: false, error: "signed_out" };

  const { data, error } = await supabase
    .rpc("member_context", { p_tenant_id: tenant.id })
    .maybeSingle();
  if (error) return { ok: false, error: "unavailable" };
  if (!data) {
    // No row: never a member, or turned off. The second gets its own message ("Your access ... is off").
    const off = await supabase.rpc("my_membership_off", { p_tenant_id: tenant.id });
    return { ok: false, error: off.data === true ? "access_off" : "forbidden" };
  }
  const ctx = memberContextSchema.safeParse(data);
  if (!ctx.success) return { ok: false, error: "unavailable" };
  if (!MANAGE_ROLES.includes(ctx.data.role)) return { ok: false, error: "forbidden" };
  if (missingFeatures(ctx.data.features, need).length > 0) {
    return { ok: false, error: "not_in_plan" };
  }
  return {
    ok: true,
    supabase,
    sessionId,
    data: {
      tenant,
      user: { id: auth.user.id, email: auth.user.email ?? null },
      role: ctx.data.role,
      displayName: ctx.data.display_name,
      planCode: ctx.data.plan_code,
      features: ctx.data.features,
    },
  };
}

/**
 * Guard for every `/manage` Server Action and Route Handler (spec 006 AC 4, plan U3). The checks run in
 * this order and stop at the first failure:
 *
 * 1. session (`getUser()` asks Auth) -> `signed_out`
 * 2. membership, active flag and role: `member_context` returns no row for a non-member or a turned-off
 *    member (`access_off` for the latter), and the role must be owner or manager -> `forbidden`
 * 3. the plan feature of the page (`need`, default `menu_admin`) -> `not_in_plan`
 * 4. the manage token, bound to this user, this Supabase session AND to the tenant the ROUTE `slug` resolves to -> `reauth_required`;
 *    a valid one is slid forward (the action's own response carries the refreshed cookie)
 *
 * The role and the plan are read fresh on every call, so a demoted, turned-off or downgraded member fails
 * even while a token is still valid: the token alone grants nothing. Expected failures are values; an
 * unknown slug is a 404 (`notFound()`, thrown by the tenant lookup). `tenant_id` never comes from the client.
 */
export async function requireManage(
  slug: string,
  need: FeatureNeed = BASE_FEATURE,
): Promise<ManageGuardResult> {
  const access = await checkManageAccess(slug, need);
  if (!access.ok) return access;
  try {
    if (
      !(await verifyAndSlideManageToken(
        access.data.user.id,
        access.data.tenant.id,
        access.sessionId,
      ))
    ) {
      return { ok: false, error: "reauth_required" };
    }
  } catch {
    return { ok: false, error: "unavailable" }; // secret missing or too short: never open
  }
  return { ok: true, data: access.data };
}

/** The safe, loggable parts of a thrown value: no message of ours can hold a token, but never log the object whole. */
export function describeError(error: unknown): Record<string, unknown> {
  if (typeof error !== "object" || error === null) return { value: typeof error };
  const e = error as { name?: unknown; message?: unknown; code?: unknown; status?: unknown };
  const pick = (v: unknown) => (typeof v === "string" || typeof v === "number" ? v : undefined);
  return {
    name: pick(e.name),
    message: pick(e.message),
    code: pick(e.code),
    status: pick(e.status),
  };
}

/**
 * Guard for `/manage` pages: the same order, as redirects. Signed out -> login, not an owner or manager,
 * or the feature missing -> 403 (`requireFeature`), no valid token, or no live database session
 * (`manage_touch_session`, which also slides it) -> `/manage/unlock?next=<next>`.
 * The proxy already answers these before streaming; this is the server-side authority behind it, and
 * every page calls it because a layout does not re-render on client navigation.
 * `opts.next` is the tenant-relative path to come back to (default `/manage`).
 */
export async function requireManagePage(
  slug: string,
  need: FeatureNeed = BASE_FEATURE,
  opts: { next?: string } = {},
): Promise<FeatureGate> {
  const next = safeManageNext(opts.next ?? "/manage") ?? "/manage";
  const gate = await requireFeature(slug, need, MANAGE_ROLES, { next });
  let valid = false;
  let stage = "session";
  try {
    const supabase = await createClient();
    const sessionId = await currentSessionId(supabase);
    stage = "token";
    valid =
      sessionId !== null && (await hasValidManageToken(gate.user.id, gate.tenant.id, sessionId));
    if (valid) {
      // The database session slides on every page load too, so both idle clocks (10 min) move on the same events.
      // `false` (or an error, which `manage_touch_session` never raises) means the database has no live session
      // even though the cookie is still valid (idle in the database, closed from another tab, membership changed):
      // treat it as locked. The unlock form then issues a new cookie over the stale one.
      stage = "session-touch";
      const touched = await supabase.rpc("manage_touch_session", { p_tenant_id: gate.tenant.id });
      if (touched.error) throw new Error("manage_touch_session failed", { cause: touched.error });
      valid = touched.data === true;
    }
  } catch (cause) {
    // Log what threw (name, message, code, status only: never the token or a cookie value), then let the error
    // boundary show the generic message. `stage` is the call that was running: `session` (cookie client + `getClaims`), `token` (the cookie and its signature) or `session-touch` (the database call).
    console.error("requireManagePage: could not verify the manage token", {
      stage,
      ...describeError(cause),
    });
    throw new Error("Could not verify the manage token", { cause });
  }
  if (!valid) await redirectToManageUnlock(gate.tenant.slug, next);
  return gate;
}

/** Send the user to the re-auth form, coming back to `next` (a tenant-relative `/manage` path) afterwards. */
export async function redirectToManageUnlock(
  slug: string,
  next: string = "/manage",
): Promise<never> {
  const query = next === "/manage" ? "" : `?next=${encodeURIComponent(next)}`;
  redirect(await tenantHref(slug, `${MANAGE_UNLOCK_PATH}${query}`));
}
