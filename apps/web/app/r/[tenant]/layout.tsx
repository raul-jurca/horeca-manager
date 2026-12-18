import { getTenantBySlug } from "@/lib/tenant/get-tenant";

// Unknown tenants never get here: proxy.ts answers 404 first (issue #18); this
// notFound() is the fallback. Only validates the tenant. Chrome lives in route groups: `(public)` has the
// public header; /login, /manage and the owner's /pos bring their own.
export default async function TenantLayout({ children, params }: LayoutProps<"/r/[tenant]">) {
  const { tenant: slug } = await params;
  await getTenantBySlug(slug);
  return <>{children}</>;
}
