import { LegalFooter } from "@/components/legal/LegalFooter";
import { getTenantBySlug } from "@/lib/tenant/get-tenant";

export default async function PublicLayout({ children, params }: LayoutProps<"/r/[tenant]">) {
  const { tenant: slug } = await params;
  const tenant = await getTenantBySlug(slug);
  return (
    <>
      <header>
        <p className="mx-auto w-full max-w-3xl px-5 py-5 sm:px-8 font-serif text-3xl leading-9 text-ink">
          {tenant.name}
        </p>
      </header>
      {children}
      <LegalFooter />
    </>
  );
}
