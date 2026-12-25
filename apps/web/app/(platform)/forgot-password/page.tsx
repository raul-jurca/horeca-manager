import type { Metadata } from "next";
import { AuthCard } from "@/components/account/AuthCard";
import { ForgotPasswordForm } from "@/components/account/ForgotPasswordForm";
import { ACCOUNT_COPY } from "@/lib/copy/account";

export const metadata: Metadata = { title: "Forgot password", robots: { index: false } };

/** For anyone without a restaurant at hand: the expired-link page of `/auth/reset` links here. */
export default function PlatformForgotPasswordPage() {
  return (
    <AuthCard eyebrow="Horeca Manager" title={ACCOUNT_COPY.forgot.title}>
      <ForgotPasswordForm backHref="/" />
    </AuthCard>
  );
}
