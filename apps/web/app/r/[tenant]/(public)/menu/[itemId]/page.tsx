import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getTenantProfile } from "@/lib/tenant/get-tenant-profile";
import { getTenantBySlug } from "@/lib/tenant/get-tenant";
import { getMenuItem } from "@/lib/tenant/get-menu-item";
import { canonicalUrl } from "@/lib/seo/canonical";
import { robotsFor } from "@/lib/seo/robots";
import { categoryAnchor } from "@/components/public/MenuSection";
import { ItemLabels } from "@/components/public/ItemLabels";
import { RecommendedBadge } from "@/components/public/RecommendedBadge";
import { Price } from "@/components/public/Price";
import { PLACEHOLDER_ITEM, PLACEHOLDER_TENANT } from "../../static-params";

// See (public)/page.tsx: the tenant layout owns notFound(), so skip instant validation here.
export const instant = false;

export function generateStaticParams() {
  return [{ tenant: PLACEHOLDER_TENANT, itemId: PLACEHOLDER_ITEM }];
}

export async function generateMetadata({
  params,
}: PageProps<"/r/[tenant]/menu/[itemId]">): Promise<Metadata> {
  const { tenant: slug, itemId } = await params;
  const profile = await getTenantProfile({ slug });
  const { has_menu } = await getTenantBySlug(slug);
  const item = await getMenuItem(profile.id, itemId);
  if (!item) notFound();
  const title = `${item.name} — ${profile.name}`;
  const description = item.description ?? `${item.name} at ${profile.name}, ${item.categoryName}.`;
  const url = canonicalUrl(slug, `/menu/${item.id}`);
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

export default async function MenuItemPage({ params }: PageProps<"/r/[tenant]/menu/[itemId]">) {
  const { tenant: slug, itemId } = await params;
  const profile = await getTenantProfile({ slug });
  const { format } = await getTenantBySlug(slug);
  const item = await getMenuItem(profile.id, itemId);
  if (!item) notFound();

  return (
    <main className="mx-auto w-full max-w-3xl flex-1 space-y-6 px-5 pt-2 pb-12 sm:px-8">
      {/* Relative to /r/<slug>/menu/<id> and to <slug>.<root>/menu/<id>: both resolve to the menu. */}
      <Link
        href={`../menu#${categoryAnchor(item.category_id)}`}
        className="focus-ring inline-flex min-h-11 items-center gap-1 text-body font-medium text-brand-ink underline underline-offset-4"
      >
        <span aria-hidden="true">←</span> Back to {item.categoryName}
      </Link>
      <article className="space-y-6">
        <header className="space-y-2">
          <p className="text-body-sm font-medium text-ink-muted">{item.categoryName}</p>
          <h1 className="font-serif text-[40px] leading-[44px] tracking-tight text-ink sm:text-display-lg">
            {item.name}
          </h1>
          <div className="flex flex-wrap items-center gap-3">
            <Price
              minor={item.price_minor}
              currency={item.currency}
              format={format}
              className={`text-heading ${item.available ? "text-ink" : "text-ink-muted"}`}
            />
            {item.featured ? <RecommendedBadge /> : null}
            {item.available ? null : (
              <span className="rounded-sm border border-line-strong px-2 py-0.5 text-label font-medium text-ink-muted">
                Sold out
              </span>
            )}
          </div>
        </header>
        {item.description ? (
          <p className="text-[17px] leading-7 text-ink">{item.description}</p>
        ) : null}
        <ItemLabels allergens={item.allergens} dietary={item.dietary} layout="list" />
      </article>
    </main>
  );
}
