import "server-only";
import { forbidden, redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { ADMIN_HOME, safeAdminNext } from "./admin-next";
import type { AdminActionResult, AdminContext } from "./admin-types";
import { hasValidReauthToken } from "./reauth-token";
import { currentSessionId } from "./session-id";

type Gate =
  | { ok: true; ctx: AdminContext }
  | { ok: false; error: "signed_out" | "forbidden" | "reauth_required" | "unavailable" };

/**
 * Session, then `is_platform_admin()`, then the re-auth token, in that order. The user comes from
 * `getUser()`, which asks Supabase Auth (a revoked session is not accepted until expiry).
 */
async function check(): Promise<Gate> {
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getUser();
  if (!data.user) {
    return {
      ok: false,
      error: error && (!error.status || error.status >= 500) ? "unavailable" : "signed_out",
    };
  }
  const admin = await supabase.rpc("is_platform_admin");
  if (admin.error) return { ok: false, error: "unavailable" };
  if (admin.data !== true) return { ok: false, error: "forbidden" };
  // The token is bound to the Auth session (spec 007 AC 14); no session id means no valid token.
  const sessionId = await currentSessionId(supabase);
  if (!sessionId || !(await hasValidReauthToken("admin", data.user.id, sessionId))) {
    return { ok: false, error: "reauth_required" };
  }
  // The one place an AdminContext is made (see its brand).
  const ctx = { userId: data.user.id, email: data.user.email ?? "" } as AdminContext;
  return { ok: true, ctx };
}

/**
 * Guard for admin pages and layouts. Repeats the proxy's gate on the server:
 * signed out -> redirect to the login, not an admin -> 403, no valid token -> redirect to re-auth.
 * `opts.next` is where to come back to (an /admin path; anything else is dropped).
 *
 * Reads cookies: call it behind <Suspense> or in a layout that opts out of the static shell, as
 * `requireMember` does.
 */
export async function requireAdmin(opts: { next?: string } = {}): Promise<AdminContext> {
  const gate = await check();
  if (gate.ok) return gate.ctx;
  const next = safeAdminNext(opts.next ?? ADMIN_HOME);
  const query = next ? `?next=${encodeURIComponent(next)}` : "";
  if (gate.error === "signed_out") redirect(`/admin/login${query}`);
  if (gate.error === "reauth_required") redirect(`/admin/reauth${query}`);
  if (gate.error === "forbidden") forbidden();
  throw new Error("Could not verify the admin session"); // unavailable: the error boundary shows it
}

/** Guard for Server Actions: the same checks, returned as `{ ok: false, error }` instead of a redirect. */
export async function requireAdminResult(): Promise<AdminActionResult<AdminContext>> {
  const gate = await check();
  return gate.ok ? { ok: true, data: gate.ctx } : { ok: false, error: gate.error };
}
