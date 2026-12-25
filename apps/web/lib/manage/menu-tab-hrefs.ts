import "server-only";
import { tenantHref } from "@/lib/routing/tenant-path.server";

/** Where the "Products / Public page" tabs of `/manage/menu` lead, in the form of the current host (path or subdomain). */
export type MenuTabHrefs = { products: string; publicPage: string };

export async function menuTabHrefs(slug: string): Promise<MenuTabHrefs> {
  const [products, publicPage] = await Promise.all([
    tenantHref(slug, "/manage/menu"),
    tenantHref(slug, "/manage/menu/public"),
  ]);
  return { products, publicPage };
}
