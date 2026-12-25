import type { Metadata } from "next";
import { AuthCard } from "@/components/account/AuthCard";
import { ForgotPasswordForm } from "@/components/account/ForgotPasswordForm";
import { ACCOUNT_COPY } from "@/lib/copy/account";
import { tenantHref } from "@/lib/routing/tenant-path.server";
import { getTenantBySlug } from "@/lib/tenant/get-tenant";

export const instant = false;

export async function generateMetadata({
  params,
}: PageProps<"/r/[tenant]/forgot-password">): Promise<Metadata> {
  const { tenant: slug } = await params;
  const tenant = await getTenantBySlug(slug);
  return { title: `Forgot password — ${tenant.name}`, robots: { index: false } };
}

export default async function TenantForgotPasswordPage({
  params,
}: PageProps<"/r/[tenant]/forgot-password">) {
  const { tenant: slug } = await params;
  const tenant = await getTenantBySlug(slug);
  return (
    <AuthCard eyebrow={tenant.name} title={ACCOUNT_COPY.forgot.title}>
      <ForgotPasswordForm tenant={tenant.slug} backHref={await tenantHref(tenant.slug, "/login")} />
    </AuthCard>
  );
}
