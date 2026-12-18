import { resolveTenantRoute } from "@/lib/domain/tenant-host";

export type TenantHrefInput = {
  slug: string;
  /** Tenant-relative path, optionally with a query: "/pos", "/login?next=%2Fpos". */
  path: string;
  /** Host of the current request (decides the URL form only). */
  host: string | null | undefined;
  rootDomain: string;
};

/**
 * Pure core of `tenantHref`. On the tenant's own subdomain the proxy prefixes
 * `/r/<slug>`, so the link is just `path`; everywhere else it is `/r/<slug><path>`.
 * The host only picks the URL form: the slug argument always wins, so a
 * request on `other.example.com` still links to `/r/<slug>/...` for `<slug>`.
 */
export function buildTenantHref({ slug, path, host, rootDomain }: TenantHrefInput): string {
  const rel = path.startsWith("/") ? path : `/${path}`;
  const route = resolveTenantRoute({ host, pathname: "/", rootDomain });
  const onOwnSubdomain =
    route.kind === "tenant" && route.source === "subdomain" && route.slug === slug;
  if (onOwnSubdomain) return rel;
  return rel === "/" ? `/r/${slug}` : `/r/${slug}${rel}`;
}
