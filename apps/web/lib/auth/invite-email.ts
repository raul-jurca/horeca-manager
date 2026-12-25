import "server-only";
import { siteUrl } from "@/lib/site-url";
import { createMailerClient } from "@/lib/supabase/mailer";
import { createServiceClient } from "@/lib/supabase/service";

/** Auth error codes (auth-js `ErrorCode`) that mean "this email already has an account". */
const ALREADY_REGISTERED = new Set(["email_exists", "user_already_exists"]);

/**
 * Sends an invite email (spec 010 AC 9; staff invites of spec 006 AC 23). Shared by the platform admin's owner
 * invites and the `/manage/staff` invites: the template is role-neutral ("join a restaurant").
 *
 * ADR 0011 scope (the service role): the ONLY thing the service client does here is
 * `auth.admin.inviteUserByEmail`, which creates the unconfirmed account and sends Auth's invite email. It
 * reads and writes no table, and callers reach it only after their own checks: `requireAdminResult` for the
 * admin, `requireManage` plus the `manage_invite_staff` / `manage_resend_invite` definer for a restaurant
 * (role, plan, limit, rate limit, demo lock) have all passed, so the address and the invite id are already
 * validated and stored. When the address is already registered Auth says so with `email_exists`; then a
 * sign-in link goes out instead, from the cookie-less mailer client (anon key), with `shouldCreateUser: false`.
 * There is no lookup of the user first. Both links end on `redirectTo` (`/invite/<id>`) through
 * `/auth/confirm`. The origin is the configured site URL, never a request header. Never logs the address.
 *
 * Returns false when the email could not be sent; the invite stays marked sent and Resend tries again.
 */
export async function sendInviteEmail(email: string, inviteId: string): Promise<boolean> {
  let redirectTo: string;
  try {
    redirectTo = `${siteUrl()}/invite/${inviteId}`;
  } catch {
    return false;
  }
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
