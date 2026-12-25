import type { Metadata } from "next";
import { getTenantProfile } from "@/lib/tenant/get-tenant-profile";
import { getTenantBySlug } from "@/lib/tenant/get-tenant";
import { getMenu } from "@/lib/tenant/get-menu";
import { canonicalUrl } from "@/lib/seo/canonical";
import { menuJsonLd } from "@/lib/seo/json-ld";
import { MENU_COMING_SOON, robotsFor } from "@/lib/seo/robots";
import { EmptyState } from "@/components/ui";
import { JsonLd } from "@/components/public/JsonLd";
import { CategoryNav } from "@/components/public/CategoryNav";
import { MenuSection } from "@/components/public/MenuSection";
import { PLACEHOLDER_TENANT } from "../static-params";

// See (public)/page.tsx: the tenant layout owns notFound(), so skip instant validation here.
export const instant = false;

export function generateStaticParams() {
  return [{ tenant: PLACEHOLDER_TENANT }];
}

export async function generateMetadata({
  params,
}: PageProps<"/r/[tenant]/menu">): Promise<Metadata> {
  const { tenant: slug } = await params;
  const profile = await getTenantProfile({ slug });
  const { has_menu } = await getTenantBySlug(slug);
  const title = `${profile.name} — Menu`;
  const description = `Dishes, prices and allergens at ${profile.name}.`;
  const url = canonicalUrl(slug, "/menu");
  return {
    title,
    description,
    alternates: { canonical: url },
    ...robotsFor({ has_menu }),
    openGraph: {
      title,
      description,
      url,
      type: "website",
      ...(profile.og_image_url ? { images: [profile.og_image_url] } : {}),
    },
  };
}

export default async function MenuPage({ params }: PageProps<"/r/[tenant]/menu">) {
  const { tenant: slug } = await params;
  const profile = await getTenantProfile({ slug });
  const { format, has_menu } = await getTenantBySlug(slug);
  const categories = (await getMenu(profile.id)).filter((c) => c.items.length > 0);

  if (categories.length === 0) {
    return (
      <main className="mx-auto w-full max-w-3xl flex-1 space-y-6 px-5 pt-4 pb-12 sm:px-8">
        <h1 className="font-serif text-[44px] leading-[48px] tracking-tight text-ink">Menu</h1>
        <EmptyState
          as="p"
          title={
            has_menu ? "The menu is not available yet. Please check back soon." : MENU_COMING_SOON
          }
        />
      </main>
    );
  }

  return (
    <>
      <JsonLd data={menuJsonLd(profile, categories, canonicalUrl(slug, "/menu"))} />
      <CategoryNav categories={categories} />
      <main
        data-testid="menu-content"
        className="mx-auto w-full max-w-3xl flex-1 space-y-8 px-5 pt-6 pb-12 sm:px-8"
      >
        <h1 className="font-serif text-[44px] leading-[48px] tracking-tight text-ink sm:text-display-xl">
          Menu
        </h1>
        {categories.map((c) => (
          <MenuSection key={c.id} category={c} itemHref={(id) => `menu/${id}`} format={format} />
        ))}
      </main>
    </>
  );
}
