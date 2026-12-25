import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import {
  inviteStaffInputSchema,
  MANAGE_ERROR_CODES,
  removeMemberInputSchema,
  setMemberActiveInputSchema,
  setMemberNameInputSchema,
  setMemberRoleInputSchema,
  staffInviteIdInputSchema,
  staffInviteRowSchema,
  staffInviteSendResultSchema,
  staffMemberResultSchema,
  staffMemberRowSchema,
  staffSummarySchema,
  type Database,
  type StaffInviteRow,
  type StaffInviteSendResult,
  type StaffMemberRow,
  type StaffSummary,
  type TenantMember,
} from "@repo/shared";
import { sendInviteEmail } from "@/lib/auth/invite-email";
import {
  redirectToManageUnlock,
  requireManage,
  requireManagePage,
  type ManageContext,
} from "@/lib/auth/require-manage";
import { createClient } from "@/lib/supabase/server";
import { mapStaffRpcError, type StaffActionResult } from "./staff-errors";

/**
 * The staff logic of `/manage/staff` (spec 006 AC 22-27), called by the Server Actions in
 * `app/r/[tenant]/manage/staff/actions.ts` and by the page. Every function goes through `requireManage`
 * (session, active member, owner or manager, `menu_admin`, manage token) and passes the tenant id the ROUTE
 * slug resolved to; the client sends member and invite ids only, and the database re-checks every rule
 * (Q-Z roles, self, last owner, plan, limit, demo lock) under the staff lock. Calls use the user's own client,
 * so RLS and `auth.uid()` apply; the service role is used only to send the invite email.
 */

type Db = SupabaseClient<Database>;
type Guarded = { ctx: ManageContext; supabase: Db };

async function guard(slug: string): Promise<StaffActionResult<Guarded>> {
  const g = await requireManage(slug, "menu_admin");
  if (!g.ok) return g;
  return { ok: true, data: { ctx: g.data, supabase: await createClient() } };
}

/** Parse, then run one definer call. `call` returns the PostgREST result of the `manage_*` function. */
async function run<S extends z.ZodType, T>(
  slug: string,
  schema: S,
  input: unknown,
  call: (g: Guarded, args: z.infer<S>) => PromiseLike<{ data: unknown; error: unknown }>,
  shape: (data: unknown) => T | null,
): Promise<StaffActionResult<T>> {
  const g = await guard(slug);
  if (!g.ok) return g;
  const parsed = schema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "invalid_input" };
  const { data, error } = await call(g.data, parsed.data);
  if (error) return { ok: false, error: mapStaffRpcError(error as { code?: string }) };
  const out = shape(data);
  return out === null ? { ok: false, error: "unavailable" } : { ok: true, data: out };
}

const first = (data: unknown): unknown => (Array.isArray(data) ? data[0] : data);
const member = (data: unknown): TenantMember | null => {
  const row = staffMemberResultSchema.safeParse(first(data));
  return row.success ? row.data : null;
};

/**
 * Send the invite email for a row the database just marked sent. Called once per successful definer call,
 * after it has committed (the RPC is its own transaction), and never retried here: the invite exists whatever
 * happens next, a failure is `email_failed`, and only the person pressing Resend tries again (which the database
 * counts toward the 5 an hour per invite and 20 an hour per restaurant).
 */
async function sendFor(
  row: StaffInviteSendResult,
): Promise<StaffActionResult<StaffInviteSendResult>> {
  if (!(await sendInviteEmail(row.email, row.invite_id))) {
    return { ok: false, error: "email_failed", invite_id: row.invite_id };
  }
  return { ok: true, data: row };
}

/**
 * Invite by email and role (AC 23). `manage_invite_staff` checks who may invite which role (Q-Z), the plan
 * fit, `max_staff` and the demo lock, creates the invite and marks it sent (7 days); then the email goes out.
 * `email_failed` carries the new `invite_id`: the invite is listed and Resend tries again.
 */
export async function inviteStaff(slug: string, input: unknown) {
  const res = await run(
    slug,
    inviteStaffInputSchema,
    input,
    ({ ctx, supabase }, a) =>
      supabase.rpc("manage_invite_staff", {
        p_tenant_id: ctx.tenant.id,
        p_email: a.email,
        p_role: a.role,
      }),
    (d) => {
      const row = staffInviteSendResultSchema.safeParse(first(d));
      return row.success ? row.data : null;
    },
  );
  return res.ok ? sendFor(res.data) : res;
}

/** Resend an invite (5 an hour); new `sent_at` and `expires_at`, then the email. An owner invite is refused. */
export async function resendStaffInvite(slug: string, input: unknown) {
  const res = await run(
    slug,
    staffInviteIdInputSchema,
    input,
    ({ ctx, supabase }, a) =>
      supabase.rpc("manage_resend_invite", {
        p_tenant_id: ctx.tenant.id,
        p_invite_id: a.invite_id,
      }),
    (d) => {
      const row = staffInviteSendResultSchema.safeParse(first(d));
      return row.success ? row.data : null;
    },
  );
  return res.ok ? sendFor(res.data) : res;
}

export async function revokeStaffInvite(slug: string, input: unknown) {
  return run(
    slug,
    staffInviteIdInputSchema,
    input,
    ({ ctx, supabase }, a) =>
      supabase.rpc("manage_revoke_invite", {
        p_tenant_id: ctx.tenant.id,
        p_invite_id: a.invite_id,
      }),
    () => undefined,
  );
}

/** Change a member's role (AC 25). Never to `owner`; the database applies Q-Z, self and last-owner rules. */
export async function setMemberRole(slug: string, input: unknown) {
  return run(
    slug,
    setMemberRoleInputSchema,
    input,
    ({ ctx, supabase }, a) =>
      supabase.rpc("manage_set_member_role", {
        p_tenant_id: ctx.tenant.id,
        p_member_id: a.member_id,
        p_role: a.role,
      }),
    member,
  );
}

/** Turn a member off or on (AC 26). Turning on is checked against `max_staff` like an invite. */
export async function setMemberActive(slug: string, input: unknown) {
  return run(
    slug,
    setMemberActiveInputSchema,
    input,
    ({ ctx, supabase }, a) =>
      supabase.rpc("manage_set_member_active", {
        p_tenant_id: ctx.tenant.id,
        p_member_id: a.member_id,
        p_active: a.active,
      }),
    member,
  );
}

/** Remove a member: the membership goes, the account and its history stay (AC 26). */
export async function removeMember(slug: string, input: unknown) {
  return run(
    slug,
    removeMemberInputSchema,
    input,
    ({ ctx, supabase }, a) =>
      supabase.rpc("manage_remove_member", {
        p_tenant_id: ctx.tenant.id,
        p_member_id: a.member_id,
      }),
    () => undefined,
  );
}

/** Rename a member (1 to 60 characters, AC 25). */
export async function setMemberName(slug: string, input: unknown) {
  return run(
    slug,
    setMemberNameInputSchema,
    input,
    ({ ctx, supabase }, a) =>
      supabase.rpc("manage_set_member_name", {
        p_tenant_id: ctx.tenant.id,
        p_member_id: a.member_id,
        p_name: a.name,
      }),
    member,
  );
}

export type StaffPageData = {
  tenant: { id: string; slug: string; name: string; is_demo: boolean };
  /** The caller's own role: an owner sees every control, a manager only those of host and waiter. */
  viewerRole: ManageContext["role"];
  summary: StaffSummary;
  members: StaffMemberRow[];
  invites: StaffInviteRow[];
};

/**
 * Everything the staff page shows, in one call set (AC 22): the summary (plan, limit, counts, roles the
 * caller may invite), the members and the open invites. Page guard: redirects to the unlock page without a
 * manage token, 403 for others. Any failed or malformed read fails the whole load (`unavailable`), so the
 * page never shows a partial list as if it were complete.
 */
export async function loadStaffPage(
  slug: string,
): Promise<{ ok: true; data: StaffPageData } | { ok: false; error: "unavailable" }> {
  const gate = await requireManagePage(slug, "menu_admin", { next: "/manage/staff" });
  const supabase = await createClient();
  const args = { p_tenant_id: gate.tenant.id };
  const [summary, members, invites] = await Promise.all([
    supabase.rpc("manage_staff_summary", args),
    supabase.rpc("manage_list_staff", args),
    supabase.rpc("manage_list_staff_invites", args),
  ]);
  // MG017 here is a race (the session ended between the guard and these reads): lock, do not show an error.
  if ([summary, members, invites].some((r) => r.error?.code === MANAGE_ERROR_CODES.reauth_required))
    return redirectToManageUnlock(gate.tenant.slug, "/manage/staff");
  if (summary.error || members.error || invites.error) return { ok: false, error: "unavailable" };
  const s = staffSummarySchema.safeParse(summary.data?.[0]);
  const m = z.array(staffMemberRowSchema).safeParse(members.data);
  const i = z.array(staffInviteRowSchema).safeParse(invites.data);
  if (!s.success || !m.success || !i.success) return { ok: false, error: "unavailable" };
  return {
    ok: true,
    data: {
      tenant: {
        id: gate.tenant.id,
        slug: gate.tenant.slug,
        name: gate.tenant.name,
        is_demo: gate.tenant.is_demo,
      },
      viewerRole: gate.role,
      summary: s.data,
      members: m.data,
      invites: i.data,
    },
  };
}
