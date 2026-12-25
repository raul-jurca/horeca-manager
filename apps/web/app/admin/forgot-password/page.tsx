import type { Metadata } from "next";
import { AuthCard } from "@/components/account/AuthCard";
import { ForgotPasswordForm } from "@/components/account/ForgotPasswordForm";
import { ADMIN_COPY } from "@/lib/copy/admin";
import { ACCOUNT_COPY } from "@/lib/copy/account";

export const metadata: Metadata = { title: "Forgot password" };

export default function AdminForgotPasswordPage() {
  return (
    <AuthCard eyebrow={ADMIN_COPY.areaName} title={ACCOUNT_COPY.forgot.title}>
      <ForgotPasswordForm backHref="/admin/login" />
    </AuthCard>
  );
}
