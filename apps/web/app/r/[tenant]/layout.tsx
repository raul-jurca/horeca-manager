import { getTenantBySlug } from "@/lib/tenant/get-tenant";

// Blocking on purpose: an unknown tenant must answer with a real 404 status,
// which is impossible once a Suspense shell has already streamed a 200.
export const instant = false;

export default async function TenantLayout({ children, params }: LayoutProps<"/r/[tenant]">) {
  const { tenant: slug } = await params;
  const tenant = await getTenantBySlug(slug);
  return (
    <>
      <header className="border-b border-neutral-200 px-4 py-3">
        <p className="mx-auto w-full max-w-2xl text-sm font-medium text-neutral-700">
          {tenant.name}
        </p>
      </header>
      {children}
    </>
  );
}
