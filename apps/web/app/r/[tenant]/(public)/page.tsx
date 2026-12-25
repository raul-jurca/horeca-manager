import type { Metadata } from "next";
import { Suspense } from "react";
import { getTenantBySlug } from "@/lib/tenant/get-tenant";
import { getPublicMenuSection } from "@/lib/tenant/get-public-menu-section";
import { getTenantProfile } from "@/lib/tenant/get-tenant-profile";
import { getOpeningHours } from "@/lib/tenant/get-opening-hours";
import { groupHoursByWeekday } from "@/lib/domain/opening-status";
import { canonicalUrl } from "@/lib/seo/canonical";
import { restaurantJsonLd } from "@/lib/seo/json-ld";
import { MENU_COMING_SOON, robotsFor } from "@/lib/seo/robots";
import { Card } from "@/components/ui";
import { JsonLd } from "@/components/public/JsonLd";
import { HoursTable } from "@/components/public/HoursTable";
import { LiveHoursTable, LiveOpenStatus } from "@/components/public/LiveOpening";
import { BookLink } from "@/components/public/BookLink";
import { QueueCard } from "@/components/queue/QueueCard";
import { MenuLink, MenuLinkFallback } from "@/components/public/MenuLink";
import { MenuHighlights } from "@/components/public/MenuHighlights";
import { PLACEHOLDER_TENANT } from "./static-params";

// The tenant layout calls notFound() for unknown slugs, so there is no page
// to validate for those requests and instant validation reports "target
// segment was prevented from rendering" (dev only). Opt this one segment out
// instead of disabling validation app-wide; the layout is already `false`.
export const instant = false;

export function generateStaticParams() {
  return [{ tenant: PLACEHOLDER_TENANT }];
}

export async function generateMetadata({ params }: PageProps<"/r/[tenant]">): Promise<Metadata> {
  const { tenant: slug } = await params;
  const profile = await getTenantProfile({ slug });
  const { has_menu } = await getTenantBySlug(slug);
  const description = profile.description ?? `Menu, opening hours and address of ${profile.name}.`;
  const url = canonicalUrl(slug);
  return {
    title: profile.name,
    description,
    alternates: { canonical: url },
    ...robotsFor({ has_menu }),
    openGraph: {
      title: profile.name,
      description,
      url,
      type: "website",
      ...(profile.og_image_url ? { images: [profile.og_image_url] } : {}),
    },
  };
}

export default async function TenantPage({ params }: PageProps<"/r/[tenant]">) {
  const { tenant: slug } = await params;
  const profile = await getTenantProfile({ slug });
  const { has_menu, format } = await getTenantBySlug(slug);
  const hours = await getOpeningHours(profile.id);
  const menuSection = await getPublicMenuSection(profile.id);
  const days = groupHoursByWeekday(hours);

  return (
    <main className="mx-auto w-full max-w-3xl flex-1 space-y-8 px-5 pt-4 pb-12 sm:px-8">
      <JsonLd
        data={restaurantJsonLd(profile, hours, canonicalUrl(slug, "/menu"), canonicalUrl(slug))}
      />
      <header className="space-y-4">
        <h1 className="font-serif text-[44px] leading-[48px] tracking-tight text-ink sm:text-display-xl">
          {profile.name}
        </h1>
        {profile.description ? (
          <p className="text-[19px] leading-[30px] text-ink-muted">{profile.description}</p>
        ) : null}
        {hours.length > 0 ? (
          <div className="min-h-8">
            <Suspense
              fallback={
                <div
                  aria-hidden="true"
                  className="h-8 w-56 animate-pulse rounded-pill bg-surface-sunken motion-reduce:animate-none"
                />
              }
            >
              <LiveOpenStatus hours={hours} timezone={profile.timezone} />
            </Suspense>
          </div>
        ) : null}
        <div className="flex flex-wrap items-center gap-3 pt-2">
          {has_menu ? (
            <Suspense fallback={<MenuLinkFallback slug={slug} />}>
              <MenuLink slug={slug} />
            </Suspense>
          ) : (
            <p className="text-body font-medium text-ink-muted">{MENU_COMING_SOON}</p>
          )}
          <Suspense fallback={null}>
            <BookLink slug={slug} tenantId={profile.id} />
          </Suspense>
        </div>
      </header>

      <MenuHighlights
        shown={menuSection.shown}
        title={menuSection.title}
        dishes={menuSection.items}
        format={format}
      />

      <Suspense fallback={null}>
        <QueueCard slug={slug} />
      </Suspense>

      {profile.address || profile.phone ? (
        <Card as="section" aria-labelledby="contact-heading" className="space-y-3">
          <h2 id="contact-heading" className="text-heading font-semibold text-ink">
            Find us
          </h2>
          {profile.address ? (
            <address className="text-body not-italic text-ink">{profile.address}</address>
          ) : null}
          {profile.phone ? (
            <p>
              <a
                href={`tel:${profile.phone.replace(/[^\d+]/g, "")}`}
                className="focus-ring inline-flex min-h-11 items-center text-body font-medium text-brand-ink underline underline-offset-4 [--focus-gap:var(--hm-surface)]"
              >
                {profile.phone}
              </a>
            </p>
          ) : null}
        </Card>
      ) : null}

      <Card as="section" aria-labelledby="hours-heading" className="space-y-2">
        <h2 id="hours-heading" className="text-heading font-semibold text-ink">
          Opening hours
        </h2>
        {hours.length === 0 ? (
          <p className="text-body text-ink-muted">Opening hours are not available yet.</p>
        ) : (
          <Suspense fallback={<HoursTable days={days} />}>
            <LiveHoursTable hours={hours} timezone={profile.timezone} />
          </Suspense>
        )}
      </Card>
    </main>
  );
}
