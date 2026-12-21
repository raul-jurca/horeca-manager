import { buttonClasses } from "@/components/ui";
import { tenantHref } from "@/lib/routing/tenant-path.server";
import Link from "next/link";

/**
 * The "See the menu" button. The right URL depends on the request host
 * (`/menu` on the tenant's subdomain, `/r/<slug>/menu` otherwise), so it reads
 * headers and must sit inside `<Suspense>`; `MenuLinkFallback` keeps its space.
 */
export async function MenuLink({ slug }: { slug: string }) {
  return (
    <Link href={await tenantHref(slug, "/menu")} className={buttonClasses({ size: "lg" })}>
      See the menu
    </Link>
  );
}

export function MenuLinkFallback() {
  return (
    <span
      aria-hidden="true"
      className="inline-block h-14 w-40 animate-pulse rounded-pill bg-surface-sunken motion-reduce:animate-none"
    />
  );
}
