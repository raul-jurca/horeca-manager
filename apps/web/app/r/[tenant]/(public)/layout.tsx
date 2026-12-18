import { getTenantBySlug } from "@/lib/tenant/get-tenant";

// Same reason as the parent layout: blocking so unknown tenants get a real 404.
export const instant = false;

export default async function PublicLayout({ children, params }: LayoutProps<"/r/[tenant]">) {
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
