import type { Metadata } from "next";
import { LoginForm } from "@/components/auth/LoginForm";
import { normalizeNext } from "@/lib/auth/safe-next";
import { getTenantBySlug } from "@/lib/tenant/get-tenant";

// searchParams is runtime data, so this page cannot be instantly validated.
export const instant = false;

export async function generateMetadata({
  params,
}: PageProps<"/r/[tenant]/login">): Promise<Metadata> {
  const { tenant: slug } = await params;
  const tenant = await getTenantBySlug(slug);
  return { title: `Staff login — ${tenant.name}`, robots: { index: false } };
}

export default async function LoginPage({ params, searchParams }: PageProps<"/r/[tenant]/login">) {
  const { tenant: slug } = await params;
  const sp = await searchParams;
  const tenant = await getTenantBySlug(slug);
  const next = normalizeNext(sp.next) ?? undefined;

  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-6 p-4 sm:p-6">
      <header className="space-y-1">
        <p className="text-sm font-medium text-neutral-700">{tenant.name}</p>
        <h1 className="text-3xl font-semibold tracking-tight">Staff login</h1>
      </header>
      <LoginForm
        tenantSlug={tenant.slug}
        tenantName={tenant.name}
        next={next}
        demo={process.env.DEMO_MODE === "true"}
      />
    </main>
  );
}
