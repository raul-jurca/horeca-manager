import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { BookingConfirmation } from "@/components/reservations/BookingConfirmation";
import { CancelBooking } from "@/components/reservations/CancelBooking";
import { linkView } from "@/lib/domain/reservations/link-view";
import { requestNow } from "@/lib/reservations/now";
import { lookupReservation } from "@/lib/reservations/public-loaders";
import { tenantHref } from "@/lib/routing/tenant-path.server";
import { getTenantProfile } from "@/lib/tenant/get-tenant-profile";
import { isTenantDeactivated } from "@/lib/tenant/get-tenant-status";
import { PLACEHOLDER_ITEM, PLACEHOLDER_TENANT } from "../../static-params";

// See (public)/page.tsx: the tenant layout owns notFound(), so skip instant validation here.
export const instant = false;

export function generateStaticParams() {
  return [{ tenant: PLACEHOLDER_TENANT, token: PLACEHOLDER_ITEM }];
}

// The private link: never indexed (the proxy also sends X-Robots-Tag and Referrer-Policy: no-referrer).
export const metadata: Metadata = {
  title: "Your booking",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

/**
 * The private booking link (spec 004 AC 7): the booking behind the token, its state, add to calendar and
 * cancel. No plan check, so it outlives a downgrade, and it outlives a deactivation too (with a notice). An unknown or another tenant's token is a 404.
 */
export default async function BookingLinkPage({ params }: PageProps<"/r/[tenant]/book/[token]">) {
  const { tenant: slug, token } = await params;
  const booking = await lookupReservation(slug, token);
  if (!booking) notFound();
  // A deactivated restaurant (spec 009 amendment 3, AC 11): the booking still shows, with a notice. Only
  // `reservation_lookup` (above) and the cancel action are used; `reservation_public_config` would be refused.
  const [profile, closed] = await Promise.all([
    getTenantProfile({ slug }),
    isTenantDeactivated(slug),
  ]);
  const view = linkView(booking, requestNow());
  const [calendarHref, bookHref] = await Promise.all([
    tenantHref(slug, `/book/${token}/calendar.ics`),
    tenantHref(slug, "/book"),
  ]);
  return (
    <BookingConfirmation
      booking={booking}
      view={view}
      timeZone={profile.timezone}
      calendarHref={calendarHref}
      bookHref={bookHref}
      cancel={<CancelBooking slug={slug} token={token} />}
      closed={closed}
    />
  );
}
