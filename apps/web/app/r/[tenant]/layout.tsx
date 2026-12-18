import { getTenantBySlug } from "@/lib/tenant/get-tenant";

// Blocking on purpose: an unknown tenant must answer with a real 404 status,
// which is impossible once a Suspense shell has already streamed a 200.
export const instant = false;

// Only validates the tenant. Chrome lives in route groups: `(public)` has the
// public header; /login, /manage and the owner's /pos bring their own.
export default async function TenantLayout({ children, params }: LayoutProps<"/r/[tenant]">) {
  const { tenant: slug } = await params;
  await getTenantBySlug(slug);
  return <>{children}</>;
}
