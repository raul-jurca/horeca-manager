import type { ReactNode } from "react";
import type { ReservationLookup } from "@repo/shared";
import { AlertIcon, CheckIcon, ClockIcon, CloseIcon, buttonClasses, cn } from "@/components/ui";
import { reservationsCopy } from "@/lib/copy/reservations";
import { formatWhen, type LinkVariant, type LinkView } from "@/lib/domain/reservations/link-view";
import { BOOKING_TITLE_ID } from "@/lib/reservations/dom-ids";

const copy = reservationsCopy.link;

const VARIANTS: Record<
  LinkVariant,
  { title: string; body: string; tone: string; icon: (p: { size: number }) => ReactNode }
> = {
  booked: {
    title: copy.confirmedTitle,
    body: copy.confirmedBody,
    tone: "bg-success text-on-success",
    icon: CheckIcon,
  },
  requested: {
    title: copy.requestedTitle,
    body: copy.requestedBody,
    tone: "bg-info text-on-info",
    icon: ClockIcon,
  },
  not_confirmed: {
    title: copy.notConfirmedCall,
    body: "",
    tone: "bg-warning text-on-warning",
    icon: AlertIcon,
  },
  cancelled: {
    title: copy.cancelledTitle,
    body: copy.cancelledBody,
    tone: "bg-surface-sunken text-ink",
    icon: CloseIcon,
  },
  declined: {
    title: copy.declinedTitle,
    body: copy.declinedBody,
    tone: "bg-danger text-on-danger",
    icon: CloseIcon,
  },
  no_show: {
    title: copy.noShowTitle,
    body: copy.noShowBody,
    tone: "bg-surface-sunken text-ink",
    icon: CloseIcon,
  },
  seated: {
    title: copy.seatedTitle,
    body: copy.seatedBody,
    tone: "bg-success text-on-success",
    icon: CheckIcon,
  },
};

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex justify-between gap-4 border-b border-line py-3 last:border-b-0">
      <dt className="text-ink-muted">{label}</dt>
      <dd className="text-right font-medium text-ink">{children}</dd>
    </div>
  );
}

/**
 * The private booking link, per design screen 21. A Server Component: the cancel control (client) and the
 * links come in as slots. Never shows a phone, email or note: the lookup does not return them.
 */
export function BookingConfirmation({
  booking,
  view,
  timeZone,
  calendarHref,
  bookHref,
  cancel,
}: {
  booking: ReservationLookup;
  view: LinkView;
  timeZone: string;
  calendarHref: string;
  bookHref: string;
  cancel: ReactNode;
}) {
  const v = VARIANTS[view.variant];
  const Icon = v.icon;
  const phone = booking.restaurant_phone;
  const showCall = view.variant !== "cancelled" || phone;
  return (
    <main className="mx-auto flex w-full max-w-xl flex-1 flex-col gap-5 px-5 pt-6 pb-10 sm:px-8">
      <span
        className={cn("flex size-[72px] items-center justify-center rounded-pill", v.tone)}
        data-testid="booking-status-icon"
      >
        <Icon size={34} />
      </span>
      <div className="space-y-2">
        <h1
          id={BOOKING_TITLE_ID}
          tabIndex={-1}
          className="focus-ring font-serif text-[40px] leading-[44px] tracking-tight text-ink outline-none"
        >
          {v.title}
        </h1>
        {v.body ? <p className="text-[17px] leading-[26px] text-ink-muted">{v.body}</p> : null}
        {view.started && (view.variant === "booked" || view.variant === "requested") ? (
          <p className="text-body font-medium text-ink">{copy.alreadyStarted}</p>
        ) : null}
      </div>

      <dl className="rounded-card border border-line bg-surface px-5 py-1">
        <Row label={copy.where}>{booking.restaurant_name}</Row>
        <Row label={copy.when}>
          <time dateTime={booking.starts_at}>{formatWhen(booking.starts_at, timeZone)}</time>
        </Row>
        <Row label={copy.party}>{booking.party}</Row>
        <Row label={copy.name}>{booking.first_name}</Row>
      </dl>

      <div className="flex flex-col gap-2">
        {view.canAddToCalendar ? (
          <a
            href={calendarHref}
            download
            className={buttonClasses({ variant: "dark", size: "block" })}
          >
            {copy.addToCalendar}
          </a>
        ) : null}
        {view.canCancel ? cancel : null}
        {view.variant === "cancelled" || view.variant === "declined" ? (
          <a href={bookHref} className={buttonClasses({ variant: "outline", size: "block" })}>
            {copy.bookAgain}
          </a>
        ) : null}
      </div>

      {showCall ? (
        <p className="text-center text-body-sm text-ink-muted">
          {phone ? (
            <a
              href={`tel:${phone.replace(/[^\d+]/g, "")}`}
              className="focus-ring inline-flex min-h-11 items-center font-medium text-brand-ink underline underline-offset-4"
            >
              {copy.callRestaurant(phone)}
            </a>
          ) : (
            copy.callRestaurant(null)
          )}
        </p>
      ) : null}
    </main>
  );
}
