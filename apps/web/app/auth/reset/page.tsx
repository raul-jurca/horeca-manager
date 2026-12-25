import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { AuthCard } from "@/components/account/AuthCard";
import { ResetPasswordForm } from "@/components/account/ResetPasswordForm";
import { hasRecoverySession } from "@/lib/auth/recovery-check";
import { ACCOUNT_COPY } from "@/lib/copy/account";
import { buttonClasses } from "@/components/ui";
import { createClient } from "@/lib/supabase/server";

export const instant = false;

export const metadata: Metadata = {
  title: "Choose a new password",
  robots: { index: false, follow: false },
  // The URL may carry nothing secret, but never send this page's address on.
  referrer: "no-referrer",
};

/**
 * `/auth/reset` (spec 010 AC 6): the page the recovery link ends on. It needs the recovery session that
 * `/auth/confirm` created in this browser. Without one (or after `?error=expired` from a bad link) it
 * says the link has expired and offers a new one. The action re-checks the session; this is only the view.
 */
export default async function ResetPasswordPage() {
  await connection();
  const supabase = await createClient();
  const ok = (await hasRecoverySession(supabase)) !== null;
  const c = ACCOUNT_COPY.reset;

  if (!ok) {
    return (
      <AuthCard title={c.expiredTitle}>
        <div role="alert" className="space-y-4">
          <p className="text-body text-ink-muted">{c.expiredBody}</p>
          <Link href="/forgot-password" className={buttonClasses({ size: "block" })}>
            {c.expiredAction}
          </Link>
        </div>
      </AuthCard>
    );
  }
  return (
    <AuthCard title={c.title}>
      <p className="text-body text-ink-muted">{c.body}</p>
      <ResetPasswordForm />
    </AuthCard>
  );
}
