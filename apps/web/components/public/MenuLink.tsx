import { buttonClasses } from "@/components/ui";
import { tenantHref } from "@/lib/routing/tenant-path.server";
import Link from "next/link";

/**
 * The "See the menu" button. The right URL depends on the request host
 * (`/menu` on the tenant's subdomain, `/r/<slug>/menu` otherwise), so it reads
 * headers and must sit inside `<Suspense>`. The fallback is the same button
 * with the path-form URL: it is what is in the prerendered HTML, so the link
 * works with JavaScript off and on every host except a tenant subdomain, where
 * the streamed `MenuLink` replaces it with the subdomain form.
 */
export async function MenuLink({ slug }: { slug: string }) {
  return (
    <Link href={await tenantHref(slug, "/menu")} className={buttonClasses({ size: "lg" })}>
      See the menu
    </Link>
  );
}

export function MenuLinkFallback({ slug }: { slug: string }) {
  return (
    <Link href={`/r/${slug}/menu`} className={buttonClasses({ size: "lg" })}>
      See the menu
    </Link>
  );
}
