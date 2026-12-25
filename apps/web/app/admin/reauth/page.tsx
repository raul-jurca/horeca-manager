import type { Metadata } from "next";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { AdminReauthForm } from "@/components/admin/AdminReauthForm";
import { adminSignOut } from "@/app/admin/actions";
import { safeAdminNext } from "@/lib/auth/admin-next";
import { ADMIN_COPY } from "@/lib/copy/admin";
import { createClient } from "@/lib/supabase/server";
import { Button, Card } from "@/components/ui";

export const instant = false;

export const metadata: Metadata = { title: "Confirm your password" };

export default async function AdminReauthPage({ searchParams }: PageProps<"/admin/reauth">) {
  // Supabase's session check reads Date.now(); wait for a real request first.
  await connection();
  const next = safeAdminNext((await searchParams).next) ?? undefined;
  const { data } = await (await createClient()).auth.getUser();
  if (!data.user) {
    redirect(`/admin/login${next ? `?next=${encodeURIComponent(next)}` : ""}`);
  }
  const copy = ADMIN_COPY.reauth;
  return (
    <main className="flex flex-1 items-center justify-center px-5 py-10 sm:px-8">
      <Card as="section" className="w-full max-w-md space-y-6 sm:px-8 sm:py-8">
        <header className="space-y-1">
          <p className="text-body font-medium text-ink-muted">{ADMIN_COPY.areaName}</p>
          <h1 className="text-title font-semibold text-ink">{copy.title}</h1>
          <p className="text-body text-ink-muted">{copy.body}</p>
          {data.user.email ? (
            <p className="text-body-sm text-ink-muted">{copy.signedInAs(data.user.email)}</p>
          ) : null}
        </header>
        <AdminReauthForm next={next} />
        <form action={adminSignOut}>
          <Button type="submit" variant="ghost" size="sm">
            {copy.switchAccount}
          </Button>
        </form>
      </Card>
    </main>
  );
}
