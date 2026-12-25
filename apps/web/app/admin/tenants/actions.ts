"use server";

import { updateTag } from "next/cache";
import { redirect } from "next/navigation";
import {
  adminCreateTenantInputSchema,
  adminDeleteTenantInputSchema,
  adminInviteIdInputSchema,
  adminInviteOwnerInputSchema,
  adminSendInviteResultSchema,
  adminSetTenantPlanInputSchema,
  adminTenantResultSchema,
  adminUpdateTenantInputSchema,
  tenantInviteSchema,
  type PlanCode,
  type TenantInvite,
} from "@repo/shared";
import { adminRpc } from "@/lib/admin/admin-rpc";
import { mapAdminRpcError } from "@/lib/admin/errors";
import { getTenantSlug } from "@/lib/admin/tenant-slug";
import type { AdminActionResult } from "@/lib/auth/admin-types";
import { requireAdminResult } from "@/lib/auth/require-admin";
import { tenantCacheTags } from "@/lib/cache/tenant-tags";
import { siteUrl } from "@/lib/site-url";
import { createMailerClient } from "@/lib/supabase/mailer";
import { createServiceClient } from "@/lib/supabase/service";

/**
 * The restaurant onboarding actions of the platform admin (spec 009 amendment 2, AC 13 to 17). Each one
 * checks the session, the role and the re-auth token (`requireAdminResult`), parses its input with a
 * schema from `@repo/shared`, calls one `admin_*` function (which re-checks the role and writes the audit
 * row in the same transaction) and drops the cache tags the change touches. Expected errors are returned,
 * never thrown. The tenant id always comes from the admin page; the slug for the tags is read from the
 * database, never from the client.
 */

/**
 * Create a restaurant (AC 13). Drops `tenants` (the list and the sitemap) and `tenant:<slug>` (a miss that
 * an earlier visit to the slug may have cached), then redirects to the new restaurant's page. Returns only
 * on an error.
 */
export async function createTenant(input: unknown): Promise<AdminActionResult<never>> {
  const guard = await requireAdminResult();
  if (!guard.ok) return guard;
  const parsed = adminCreateTenantInputSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "invalid_input" };

  const { data, error } = await adminRpc(guard.data, "admin_create_tenant", {
    p_name: parsed.data.name,
    p_slug: parsed.data.slug,
    p_timezone: parsed.data.timezone,
    p_currency: parsed.data.currency,
    p_plan_code: parsed.data.plan_code,
  });
  if (error) return { ok: false, error: mapAdminRpcError(error.code) };
  const row = adminTenantResultSchema.safeParse(data);
  if (!row.success) return { ok: false, error: "unavailable" };

  updateTag("tenants");
  updateTag(`tenant:${row.data.slug}`);
  redirect(`/admin/tenants/${row.data.id}`);
}

/** Change the name and timezone (AC 17). The slug cannot change. */
export async function updateTenant(
  input: unknown,
): Promise<AdminActionResult<{ name: string; timezone: string }>> {
  const guard = await requireAdminResult();
  if (!guard.ok) return guard;
  const parsed = adminUpdateTenantInputSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "invalid_input" };

  const { data, error } = await adminRpc(guard.data, "admin_update_tenant", {
    p_tenant_id: parsed.data.tenant_id,
    p_name: parsed.data.name,
    p_timezone: parsed.data.timezone,
  });
  if (error) return { ok: false, error: mapAdminRpcError(error.code) };
  const row = adminTenantResultSchema.safeParse(data);
  if (!row.success) return { ok: false, error: "unavailable" };

  for (const tag of tenantCacheTags(row.data)) updateTag(tag);
  return { ok: true, data: { name: row.data.name, timezone: row.data.timezone } };
}

/**
 * Delete an empty restaurant (AC 16). The database refuses anything else with `tenant_not_empty`. The slug
 * is read first (the row is gone afterwards), then `tenants` and `tenant:<slug>` are dropped and the
 * admin goes back to the list. Returns only on an error.
 */
export async function deleteTenant(input: unknown): Promise<AdminActionResult<never>> {
  const guard = await requireAdminResult();
  if (!guard.ok) return guard;
  const parsed = adminDeleteTenantInputSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "invalid_input" };

  const tenant = await getTenantSlug(parsed.data.tenant_id);
  if (!tenant.ok) return tenant;
  const { error } = await adminRpc(guard.data, "admin_delete_tenant", {
    p_tenant_id: parsed.data.tenant_id,
  });
  if (error) {
    // A foreign key the function did not foresee also means "not empty" here, and only here.
    return {
      ok: false,
      error: error.code === "23503" ? "tenant_not_empty" : mapAdminRpcError(error.code),
    };
  }

  updateTag("tenants");
  updateTag(`tenant:${tenant.slug}`);
  redirect("/admin");
}

/** Invite an owner by email (AC 14). Only stores the invite; sending it is spec 010. */
export async function inviteOwner(input: unknown): Promise<AdminActionResult<TenantInvite>> {
  const guard = await requireAdminResult();
  if (!guard.ok) return guard;
  const parsed = adminInviteOwnerInputSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "invalid_input" };

  const { data, error } = await adminRpc(guard.data, "admin_invite_owner", {
    p_tenant_id: parsed.data.tenant_id,
    p_email: parsed.data.email,
  });
  if (error) return { ok: false, error: mapAdminRpcError(error.code) };
  const row = tenantInviteSchema.safeParse(data);
  return row.success ? { ok: true, data: row.data } : { ok: false, error: "unavailable" };
}

async function inviteAction(
  fn: "admin_revoke_invite" | "admin_reissue_invite",
  input: unknown,
): Promise<AdminActionResult<TenantInvite>> {
  const guard = await requireAdminResult();
  if (!guard.ok) return guard;
  const parsed = adminInviteIdInputSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "invalid_input" };

  const { data, error } = await adminRpc(guard.data, fn, {
    p_invite_id: parsed.data.invite_id,
  });
  if (error) return { ok: false, error: mapAdminRpcError(error.code) };
  const row = tenantInviteSchema.safeParse(data);
  return row.success ? { ok: true, data: row.data } : { ok: false, error: "unavailable" };
}

/** Revoke an open invite (AC 14). */
export async function revokeInvite(input: unknown): Promise<AdminActionResult<TenantInvite>> {
  return inviteAction("admin_revoke_invite", input);
}

/** Re-issue an invite: the old row is revoked and a new one created (AC 14). */
export async function reissueInvite(input: unknown): Promise<AdminActionResult<TenantInvite>> {
  return inviteAction("admin_reissue_invite", input);
}

/** Auth error codes (auth-js `ErrorCode`) that mean "this email already has an account". */
const ALREADY_REGISTERED = new Set(["email_exists", "user_already_exists"]);

/**
 * Sends the invite email (spec 010 AC 9). A new person gets Auth's invite email (`inviteUserByEmail`, service
 * client: it creates the unconfirmed account). When the address is already registered Auth says so with
 * `email_exists`; then a sign-in link goes out instead, from the cookie-less mailer client, with
 * `shouldCreateUser: false`. There is no lookup of the user first. Both links end on `redirectTo`
 * (`/invite/<id>`) through `/auth/confirm`. Never logs the address.
 */
async function deliverInviteEmail(email: string, redirectTo: string): Promise<boolean> {
  try {
    const invited = await createServiceClient().auth.admin.inviteUserByEmail(email, { redirectTo });
    if (!invited.error) return true;
    if (!ALREADY_REGISTERED.has(invited.error.code ?? "")) {
      console.error("inviteUserByEmail failed", invited.error.status, invited.error.code);
      return false;
    }
    const link = await createMailerClient().auth.signInWithOtp({
      email,
      options: { shouldCreateUser: false, emailRedirectTo: redirectTo },
    });
    if (link.error) console.error("signInWithOtp failed", link.error.status, link.error.code);
    return !link.error;
  } catch (e) {
    console.error("invite email threw", e instanceof Error ? e.name : "unknown");
    return false;
  }
}

/**
 * Send or resend an invite (AC 9). `admin_send_invite` first: it sets `sent_at` and `expires_at` (7 days),
 * allows 5 sends per invite per hour (`invite_rate_limited`), refuses demo accounts and writes the audit row.
 * Then the email. If the email fails the invite stays marked sent and the admin gets `email_failed`: Resend
 * tries again (and counts toward the hourly limit). The link's origin is the configured site URL (the admin
 * area lives on the root host), never a request header.
 */
export async function sendInvite(
  input: unknown,
): Promise<AdminActionResult<{ email: string; expires_at: string }>> {
  const guard = await requireAdminResult();
  if (!guard.ok) return guard;
  const parsed = adminInviteIdInputSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "invalid_input" };

  const { data, error } = await adminRpc(guard.data, "admin_send_invite", {
    p_invite_id: parsed.data.invite_id,
  });
  if (error) return { ok: false, error: mapAdminRpcError(error.code) };
  const row = adminSendInviteResultSchema.safeParse(data?.[0]);
  if (!row.success) return { ok: false, error: "unavailable" };

  let redirectTo: string;
  try {
    redirectTo = `${siteUrl()}/invite/${row.data.id}`;
  } catch {
    return { ok: false, error: "email_failed" };
  }
  if (!(await deliverInviteEmail(row.data.email, redirectTo))) {
    return { ok: false, error: "email_failed" };
  }
  return { ok: true, data: { email: row.data.email, expires_at: row.data.expires_at } };
}

/**
 * Assign a plan (AC 15). The database changes it and sends the one plan broadcast (open `/pos` and
 * `/manage` screens refresh); this drops the same cache tags as the demo plan switch.
 */
export async function setTenantPlan(
  input: unknown,
): Promise<AdminActionResult<{ plan_code: PlanCode }>> {
  const guard = await requireAdminResult();
  if (!guard.ok) return guard;
  const parsed = adminSetTenantPlanInputSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "invalid_input" };
  const { tenant_id, plan_code } = parsed.data;

  const tenant = await getTenantSlug(tenant_id);
  if (!tenant.ok) return tenant;
  const { error } = await adminRpc(guard.data, "admin_set_tenant_plan", {
    p_tenant_id: tenant_id,
    p_plan_code: plan_code,
  });
  if (error) return { ok: false, error: mapAdminRpcError(error.code) };

  for (const tag of tenantCacheTags({ id: tenant_id, slug: tenant.slug })) updateTag(tag);
  return { ok: true, data: { plan_code } };
}
