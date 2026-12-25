import type { Metadata } from "next";
import { AdminLoginForm } from "@/components/admin/AdminLoginForm";
import { safeAdminNext } from "@/lib/auth/admin-next";
import { ADMIN_COPY } from "@/lib/copy/admin";
import { Card } from "@/components/ui";

// searchParams is runtime data, so this page cannot be instantly validated.
export const instant = false;

export const metadata: Metadata = { title: "Sign in" };

export default async function AdminLoginPage({ searchParams }: PageProps<"/admin/login">) {
  const next = safeAdminNext((await searchParams).next) ?? undefined;
  return (
    <main className="flex flex-1 items-center justify-center px-5 py-10 sm:px-8">
      <Card as="section" className="w-full max-w-md space-y-6 sm:px-8 sm:py-8">
        <header className="space-y-1">
          <p className="text-body font-medium text-ink-muted">{ADMIN_COPY.areaName}</p>
          <h1 className="text-title font-semibold text-ink">{ADMIN_COPY.login.title}</h1>
        </header>
        <AdminLoginForm next={next} />
      </Card>
    </main>
  );
}
