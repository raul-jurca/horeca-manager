"use server";

import { redirect } from "next/navigation";
import { after } from "next/server";
import { forgotPasswordInputSchema } from "@repo/shared";
import { setNewPassword } from "@/lib/account/core";
import { isDemoOnlyAccount, loadMyTenants } from "@/lib/account/memberships";
import type { AccountResult, ResetDestination } from "@/lib/account/types";
import { isDemoAccountEmail } from "@/lib/auth/demo";
import { hasRecoverySession } from "@/lib/auth/recovery-check";
import { issueReauthToken } from "@/lib/auth/reauth-token";
import { tenantHref } from "@/lib/routing/tenant-path.server";
import { siteUrl } from "@/lib/site-url";
import { createMailerClient } from "@/lib/supabase/mailer";
import { createClient } from "@/lib/supabase/server";

function text(formData: FormData, name: string): string | undefined {
  const v = formData.get(name);
  return typeof v === "string" && v !== "" ? v : undefined;
}

/**
 * "Forgot password" (spec 010 AC 5). The answer is the same whatever happens: an unknown email, a demo
 * account, a rate limit or a mail failure all return `{ ok: true }`, so the form never reveals whether an
 * account exists. Only a malformed email is an error (it reveals nothing).
 *
 * Demo accounts get no email (AC 7). They are recognised by their reserved `.demo` address
 * (`isDemoAccountEmail`), not by a lookup: a lookup by email would need the service role and would be an
 * account-existence oracle. The reset page checks again by membership before it changes anything.
 *
 * The mail is sent after the response (no timing difference) by the cookie-less mailer client, so the link works in any browser (AC 9a). Where the
 * link leads comes from the email template (`{{ .SiteURL }}/auth/confirm`); `redirectTo` must only be an
 * allowed redirect URL.
 */
export async function requestPasswordReset(
  _prev: AccountResult | null,
  formData: FormData,
): Promise<AccountResult> {
  const parsed = forgotPasswordInputSchema.safeParse({
    email: text(formData, "email"),
    tenant: text(formData, "tenant"),
  });
  if (!parsed.success) return { ok: false, error: "invalid_input" };

  if (!isDemoAccountEmail(parsed.data.email)) {
    const email = parsed.data.email;
    // After the response: Auth answers an unknown email at once but sends the mail for a real one before
    // answering, so waiting for it would show in the response time which accounts exist.
    after(async () => {
      try {
        const { error } = await createMailerClient().auth.resetPasswordForEmail(email, {
          redirectTo: `${siteUrl()}/auth/reset`,
        });
        if (error) console.error("resetPasswordForEmail failed", error.status, error.code);
      } catch (e) {
        console.error("resetPasswordForEmail threw", e instanceof Error ? e.name : "unknown");
      }
    });
  }
  return { ok: true, data: undefined };
}

/**
 * Set the new password from the recovery session (AC 6). The session must have been started by an email
 * link (`amr` otp, fresh); any other session gets `link_expired`. The demo guard runs before Auth is
 * called. On success: a platform admin goes to /admin (their password was just chosen, so the re-auth
 * token is issued as after a sign-in); a user with one restaurant goes to its /pos; with several, the
 * form shows a chooser (returned as data); with none, back to the start page.
 */
export async function resetPassword(
  _prev: AccountResult<ResetDestination> | null,
  formData: FormData,
): Promise<AccountResult<ResetDestination>> {
  const supabase = await createClient();
  const session = await hasRecoverySession(supabase);
  if (!session) return { ok: false, error: "link_expired" };
  const userId = session.userId;

  const tenants = await loadMyTenants(supabase, userId);
  if (!tenants) return { ok: false, error: "unavailable" };
  const done = await setNewPassword(
    { supabase, userId, locked: isDemoOnlyAccount(tenants) },
    {
      new_password: text(formData, "new_password"),
      confirm_password: text(formData, "confirm_password"),
    },
  );
  if (!done.ok) return done;

  const admin = await supabase.rpc("is_platform_admin");
  if (admin.data === true) {
    await issueReauthToken("admin", userId);
    redirect("/admin");
  }
  const places = await Promise.all(
    tenants.map(async (t) => ({ name: t.name, href: await tenantHref(t.slug, "/pos") })),
  );
  if (places.length === 0) redirect("/");
  if (places.length === 1 && places[0]) redirect(places[0].href);
  return { ok: true, data: { kind: "tenants", tenants: places } };
}
