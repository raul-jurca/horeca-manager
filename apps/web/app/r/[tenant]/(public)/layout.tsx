import { getTenantBySlug } from "@/lib/tenant/get-tenant";

export default async function PublicLayout({ children, params }: LayoutProps<"/r/[tenant]">) {
  const { tenant: slug } = await params;
  const tenant = await getTenantBySlug(slug);
  return (
    <>
      <header className="px-5 sm:px-8">
        <p className="mx-auto w-full max-w-3xl py-5 font-serif text-3xl leading-9 text-ink">
          {tenant.name}
        </p>
      </header>
      {children}
    </>
  );
}
