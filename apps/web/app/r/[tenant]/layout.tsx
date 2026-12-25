import { DemoBanner } from "@/components/DemoBanner";
import { isDemoTenant } from "@/lib/auth/demo";
import { getTenantBySlug } from "@/lib/tenant/get-tenant";

// Unknown tenants never get here: proxy.ts answers 404 first (issue #18); this
// notFound() is the fallback. Validates the tenant and shows the demo banner on the demo tenant's pages
// (public and staff, spec 013 AC 4). Chrome lives in route groups: `(public)` has the
// public header; /login, /manage and the owner's /pos bring their own.
export default async function TenantLayout({ children, params }: LayoutProps<"/r/[tenant]">) {
  const { tenant: slug } = await params;
  const tenant = await getTenantBySlug(slug);
  return (
    <>
      {isDemoTenant(tenant) ? <DemoBanner /> : null}
      {children}
    </>
  );
}
