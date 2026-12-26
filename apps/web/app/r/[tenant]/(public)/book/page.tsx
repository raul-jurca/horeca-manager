import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { EmptyState } from "@/components/ui";
import { ConsentLine } from "@/components/legal/ConsentLine";
import { BookingForm } from "@/components/reservations/BookingForm";
import { isDemoTenant } from "@/lib/auth/demo";
import { reservationsCopy } from "@/lib/copy/reservations";
import { bookingDays, demoPrefill } from "@/lib/domain/reservations/booking-ui";
import { requestNow } from "@/lib/reservations/now";
import { getPublicConfig } from "@/lib/reservations/public-loaders";
import { canonicalUrl } from "@/lib/seo/canonical";
import { tenantHref } from "@/lib/routing/tenant-path.server";
import { getTenantBySlug } from "@/lib/tenant/get-tenant";
import { getTenantProfile } from "@/lib/tenant/get-tenant-profile";
import { PLACEHOLDER_TENANT } from "../static-params";

// See (public)/page.tsx: the tenant layout owns notFound(), so skip instant validation here.
export const instant = false;

export function generateStaticParams() {
  return [{ tenant: PLACEHOLDER_TENANT }];
}

export async function generateMetadata({
  params,
}: PageProps<"/r/[tenant]/book">): Promise<Metadata> {
  const { tenant: slug } = await params;
  const profile = await getTenantProfile({ slug });
  const title = `${reservationsCopy.book.title} — ${profile.name}`;
  const description = `Book a table at ${profile.name}: pick the party size, a day and a free time.`;
  const url = canonicalUrl(slug, "/book");
  return {
    title,
    description,
    alternates: { canonical: url },
    openGraph: {
      title,
      description,
      url,
      type: "website",
      ...(profile.og_image_url ? { images: [profile.og_image_url] } : {}),
    },
  };
}

export default async function BookPage({ params }: PageProps<"/r/[tenant]/book">) {
  const { tenant: slug } = await params;
  const [profile, tenant, config] = await Promise.all([
    getTenantProfile({ slug }),
    getTenantBySlug(slug),
    getPublicConfig(slug),
  ]);
  if (!config.ok) {
    // not in the plan (the proxy answers first) or unknown: nothing to book here
    if (config.error.code === "feature_not_in_plan" || config.error.code === "not_found") {
      notFound();
    }
    throw new Error(`Failed to load the booking settings: ${config.error.code}`);
  }
  const copy = reservationsCopy.book;
  const home = await tenantHref(slug, "/");
  const phone = profile.phone;

  return (
    <main className="mx-auto w-full max-w-xl flex-1 space-y-5 px-5 pt-2 pb-12 sm:px-8">
      <Link
        href={home}
        className="focus-ring inline-flex min-h-11 items-center text-body-sm font-medium text-ink-muted underline underline-offset-4"
      >
        {copy.back}
      </Link>
      <h1 className="font-serif text-[42px] leading-[46px] tracking-tight text-ink">
        {copy.title}
      </h1>
      {config.data.accepting ? (
        <BookingForm
          slug={slug}
          config={config.data}
          days={bookingDays(requestNow(), profile.timezone, config.data.horizon_days)}
          phone={phone}
          demo={isDemoTenant(tenant) ? demoPrefill(config.data.country) : null}
          consent={<ConsentLine />}
        />
      ) : (
        <div role="status">
          <EmptyState
            compact
            as="p"
            title={copy.closedOnline}
            action={
              phone ? (
                <a
                  href={`tel:${phone.replace(/[^\d+]/g, "")}`}
                  className="focus-ring inline-flex min-h-11 items-center font-medium text-brand-ink underline underline-offset-4"
                >
                  {copy.callUs(phone)}
                </a>
              ) : null
            }
          />
        </div>
      )}
    </main>
  );
}
