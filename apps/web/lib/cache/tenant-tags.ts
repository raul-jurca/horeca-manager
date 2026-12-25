/**
 * The cache tags of every cached public read of one tenant (get-tenant, get-tenant-profile, get-menu,
 * get-opening-hours, list-tenants). Dropped together when something the public pages show changes: the
 * demo plan switch and the platform admin's plan, name and timezone changes.
 */
export function tenantCacheTags(tenant: { id: string; slug: string }): string[] {
  return [
    `tenant:${tenant.slug}`,
    `tenant:${tenant.id}:menu`,
    `tenant:${tenant.id}:hours`,
    "tenants",
  ];
}
