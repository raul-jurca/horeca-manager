import type { ReactNode } from "react";
import type { ReservationLookup } from "@repo/shared";
import {
  AlertIcon,
  CheckIcon,
  ClockIcon,
  CloseIcon,
  DescriptionList,
  buttonClasses,
  cn,
} from "@/components/ui";
import { ClosedNotice } from "@/components/public/ClosedNotice";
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
  ended: {
    title: copy.endedTitle,
    body: copy.endedBody,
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
  closed = false,
}: {
  booking: ReservationLookup;
  view: LinkView;
  timeZone: string;
  calendarHref: string;
  bookHref: string;
  cancel: ReactNode;
  /**
   * The restaurant is deactivated (spec 009 amendment 3, AC 11): the notice with the phone from `reservation_lookup`
   * is shown, and "Book again" is left out. The calendar file and Cancel still work.
   */
  closed?: boolean;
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

      {closed ? <ClosedNotice phone={phone} /> : null}

      <DescriptionList
        layout="inline"
        className="rounded-card border border-line bg-surface px-5 py-1 [&_dd]:font-medium"
        items={
          // An ended booking has no details to show (spec 007 AC 5): the restaurant only. The name is null there
          // and is left out of any other view that has none.
          view.variant === "ended"
            ? [{ key: "where", term: copy.where, details: booking.restaurant_name }]
            : [
                { key: "where", term: copy.where, details: booking.restaurant_name },
                {
                  key: "when",
                  term: copy.when,
                  details: (
                    <time dateTime={booking.starts_at}>
                      {formatWhen(booking.starts_at, timeZone)}
                    </time>
                  ),
                },
                { key: "party", term: copy.party, details: booking.party },
                ...(booking.first_name
                  ? [{ key: "name", term: copy.name, details: booking.first_name }]
                  : []),
              ]
        }
      />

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
        {!closed && (view.variant === "cancelled" || view.variant === "declined") ? (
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
