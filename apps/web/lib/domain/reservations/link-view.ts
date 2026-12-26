import type { ReservationLookup } from "@repo/shared";

/*
 * What the private booking link shows (spec 004 AC 6, 7), from the lookup and the current time. Pure.
 */

export type LinkVariant =
  | "booked"
  | "requested"
  /** A request whose start time has passed: staff never confirmed it. */
  | "not_confirmed"
  | "cancelled"
  | "declined"
  | "no_show"
  | "seated"
  /** The guest's details were erased (spec 007 AC 5): no details, no cancel, no calendar file. */
  | "ended";

export type LinkView = {
  variant: LinkVariant;
  /** The guest may cancel from the page (not after the start time). */
  canCancel: boolean;
  /** "Add to calendar" is offered. */
  canAddToCalendar: boolean;
  /** The start time has passed (the guest is told to call, not to cancel). */
  started: boolean;
};

export function linkView(
  booking: Pick<ReservationLookup, "status" | "starts_at">,
  now: number,
): LinkView {
  const started = new Date(booking.starts_at).getTime() <= now;
  switch (booking.status) {
    case "booked":
      return { variant: "booked", canCancel: !started, canAddToCalendar: !started, started };
    case "requested":
      return started
        ? { variant: "not_confirmed", canCancel: false, canAddToCalendar: false, started }
        : { variant: "requested", canCancel: true, canAddToCalendar: false, started };
    case "seated":
      return { variant: "seated", canCancel: false, canAddToCalendar: false, started };
    case "ended":
      return { variant: "ended", canCancel: false, canAddToCalendar: false, started };
    case "cancelled":
    case "declined":
    case "no_show":
      return {
        variant: booking.status,
        canCancel: false,
        canAddToCalendar: false,
        started,
      };
  }
}

const dayFormat = (timeZone: string) =>
  new Intl.DateTimeFormat("en", { weekday: "long", day: "numeric", month: "short", timeZone });
const timeFormat = (timeZone: string) =>
  new Intl.DateTimeFormat("en", {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone,
  });

/** "Friday, 18 Dec · 20:30" in the restaurant's time zone. */
export function formatWhen(startsAt: string, timeZone: string): string {
  const d = new Date(startsAt);
  const day = dayFormat(timeZone).formatToParts(d);
  const get = (t: string) => day.find((p) => p.type === t)?.value ?? "";
  return `${get("weekday")}, ${get("day")} ${get("month")} · ${timeFormat(timeZone).format(d)}`;
}
