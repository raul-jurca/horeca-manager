import type { Metadata } from "next";
import { getTenantBySlug } from "@/lib/tenant/get-tenant";
import { getMenu } from "@/lib/tenant/get-menu";
import { Card } from "@/components/ui";
import { MenuSection } from "@/components/public/MenuSection";

// The tenant layout calls notFound() for unknown slugs, so there is no page
// to validate for those requests and instant validation reports "target
// segment was prevented from rendering" (dev only). Opt this one segment out
// instead of disabling validation app-wide; the layout is already `false`.
export const instant = false;

export async function generateMetadata({ params }: PageProps<"/r/[tenant]">): Promise<Metadata> {
  const { tenant: slug } = await params;
  const tenant = await getTenantBySlug(slug);
  const title = `${tenant.name} — Menu`;
  const description = `Menu of ${tenant.name}.`;
  return { title, description, openGraph: { title, description, type: "website" } };
}

export default async function TenantPage({ params }: PageProps<"/r/[tenant]">) {
  const { tenant: slug } = await params;
  const tenant = await getTenantBySlug(slug);
  const menu = await getMenu(tenant.id);
  const categories = menu.filter((c) => c.items.length > 0);

  return (
    <main className="mx-auto w-full max-w-3xl flex-1 space-y-8 px-5 pt-4 pb-12 sm:px-8">
      <h1 className="font-serif text-[54px] leading-[0.98] tracking-tight text-ink">
        {tenant.name}
      </h1>
      {categories.length === 0 ? (
        <Card className="border-dashed text-center text-ink-muted">
          The menu is not available yet. Please check back soon.
        </Card>
      ) : (
        categories.map((c) => <MenuSection key={c.id} category={c} />)
      )}
    </main>
  );
}
