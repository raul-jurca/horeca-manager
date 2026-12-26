import type { Metadata } from "next";
import { LoginForm } from "@/components/auth/LoginForm";
import { isDemoTenant } from "@/lib/auth/demo";
import { getDemoGuestTable } from "@/lib/guest-request/demo-table";
import { normalizeNext } from "@/lib/auth/safe-next";
import { tenantHref } from "@/lib/routing/tenant-path.server";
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
  const demoGuest = await getDemoGuestTable(tenant);

  return (
    <div className="flex flex-1 flex-col lg:flex-row">
      <aside className="relative flex flex-col justify-between gap-10 overflow-hidden bg-brand px-6 py-8 text-on-brand lg:w-[40%] lg:flex-none lg:p-12">
        <svg
          aria-hidden="true"
          viewBox="0 0 200 200"
          className="pointer-events-none absolute -top-16 -right-16 size-72 lg:size-96"
          fill="none"
          stroke="currentColor"
        >
          <circle cx="100" cy="100" r="88" strokeOpacity=".2" strokeWidth="2" />
          <circle
            cx="100"
            cy="100"
            r="88"
            strokeOpacity=".75"
            strokeWidth="8"
            strokeLinecap="round"
            strokeDasharray="190 553"
            transform="rotate(-90 100 100)"
          />
        </svg>
        <p className="relative font-semibold">Horeca Manager</p>
        <div className="relative">
          <p className="font-serif text-5xl leading-[1] tracking-tight lg:text-[88px] lg:leading-[88px]">
            {tenant.name}
          </p>
          <p className="mt-3 text-heading">Staff area</p>
        </div>
      </aside>
      <main className="flex flex-1 items-center justify-center px-5 py-10 sm:px-8">
        <div className="w-full max-w-md space-y-6">
          <header className="space-y-1.5">
            <p className="text-body font-medium text-ink-muted">{tenant.name}</p>
            <h1 className="font-serif text-5xl leading-[1.06] tracking-tight text-ink">
              Staff login
            </h1>
          </header>
          <LoginForm
            tenantSlug={tenant.slug}
            tenantName={tenant.name}
            next={next}
            demo={isDemoTenant(tenant)}
            demoGuest={demoGuest}
            forgotHref={await tenantHref(tenant.slug, "/forgot-password")}
          />
        </div>
      </main>
    </div>
  );
}
