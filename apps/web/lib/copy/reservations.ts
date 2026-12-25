import type { SlotReason } from "@repo/shared";

/**
 * English copy for reservations (spec 004): the guest booking page and link page, the staff screen, the
 * action errors and the guest messages. One copy module per feature (components never inline text);
 * phase 13 (i18n) localises it.
 */

function plural(count: number, one: string, many = `${one}s`): string {
  return `${count} ${count === 1 ? one : many}`;
}

export const SLOT_REASON_COPY: Record<SlotReason, string> = {
  past: "Past",
  too_soon: "Too soon",
  closed: "Closed",
  full: "Full",
};

export const reservationsCopy = {
  // ---------------------------------------------------------------- guest
  book: {
    title: "Book a table",
    partyLabel: "Party size",
    dayLabel: "Day",
    timeLabel: "Time",
    nameLabel: "Name",
    phoneLabel: "Phone",
    emailLabel: "Email",
    channelLabel: "How should we notify you?",
    channelEmail: "Email",
    channelPhone: "Phone",
    noteLabel: "Note (optional)",
    submit: "Book",
    closedDay: "Closed",
    closedOnline: "Online booking is closed, please call",
    bigParty: (n: number) => `For more than ${n} guests, please call`,
    callUs: (phone: string) => `Call ${phone}`,
    demoNotice: "Demo: nothing is sent, don't enter real details",
    requestedNotice: (channel: "email" | "phone") =>
      `We'll confirm by ${channel === "email" ? "email" : "phone"}`,
  },
  link: {
    confirmedTitle: "Your booking is confirmed",
    requestedTitle: "Booking request received",
    cancelledTitle: "Your booking is cancelled",
    declinedTitle: "Your booking was not confirmed",
    noShowTitle: "Booking closed",
    seatedTitle: "You are seated",
    notConfirmedCall: "Not confirmed, please call",
    addToCalendar: "Add to calendar",
    cancel: "Cancel booking",
    cancelConfirm: "Cancel this booking?",
    alreadyStarted: "This booking has started. Please call the restaurant.",
    callRestaurant: (phone: string | null) =>
      phone ? `Call the restaurant: ${phone}` : "Call the restaurant",
    notFoundTitle: "Booking not found",
    notFoundBody: "This link is not valid.",
  },
  // ---------------------------------------------------------------- staff
  staff: {
    title: "Reservations",
    today: "Today",
    toConfirm: "To confirm",
    messages: "Messages",
    settings: "Settings",
    noTable: "No table",
    noBookings: "No bookings for this day.",
    noRequests: "Nothing to confirm.",
    noMessages: "No unsent messages.",
    newBooking: "New booking",
    confirm: "Confirm",
    decline: "Decline",
    arrived: "Arrived",
    noShow: "No-show",
    cancel: "Cancel",
    changeTable: "Change table",
    changeTime: "Change time",
    reasonLabel: "Reason (sent to the guest)",
    messageFailedShown: "Failed",
    reservedBadge: (hhmm: string) => `Reserved ${hhmm}`,
    party: (n: number) => plural(n, "guest"),
    /** Shown on the success screen when the server knows the message will be held. */
    messageNotSent: (phone: string) => `Message not sent. Call the guest: ${phone}`,
    tableOccupied: (label: string) => `Table ${label} is still occupied`,
    status: {
      requested: "To confirm",
      booked: "Booked",
      seated: "Seated",
      cancelled: "Cancelled",
      declined: "Declined",
      no_show: "No-show",
    },
    messageStatus: {
      queued: "Queued",
      sending: "Sending",
      held: "Held",
      sent: "Sent",
      failed: "Failed",
    },
  },
  // ---------------------------------------------------------------- action errors
  errors: {
    invalid_input: "Some of the values are not valid.",
    forbidden: "Your role is not allowed to do this.",
    not_found: "Not found.",
    booking_closed: "Online booking is closed, please call.",
    slot_unavailable: "That time is not available.",
    slot_taken: "That time was just taken. Pick another time.",
    table_unavailable: "That table cannot take this booking at that time.",
    table_occupied: "That table is still occupied.",
    invalid_transition: "That booking can no longer be changed that way.",
    limit_reached: "Too many bookings for this phone or email. Please call the restaurant.",
    too_early: "A no-show can be recorded 15 minutes after the start time.",
    already_started: "This booking has started. Please call the restaurant.",
    feature_not_in_plan: "Not in your plan.",
    internal: "Something went wrong. Try again.",
  },
  slotReason: SLOT_REASON_COPY,
} as const;

/**
 * The guest messages. `name` and `note` arrive already escaped and truncated by `templates.ts`; this
 * module only holds the wording.
 */
export const messageCopy = {
  subject: {
    reservation_confirmed: (restaurant: string) => `Your booking at ${restaurant} is confirmed`,
    reservation_requested: (restaurant: string) =>
      `We received your booking request at ${restaurant}`,
    reservation_declined: (restaurant: string) => `Your booking at ${restaurant} was not confirmed`,
    reservation_cancelled: (restaurant: string) => `Your booking at ${restaurant} was cancelled`,
    reservation_changed: (restaurant: string) => `Your booking at ${restaurant} has changed`,
  },
  intro: {
    reservation_confirmed: "Your booking is confirmed.",
    reservation_requested: "We received your booking request. We will confirm it shortly.",
    reservation_declined: "We could not confirm your booking.",
    reservation_cancelled: "Your booking was cancelled.",
    reservation_changed: "Your booking has changed.",
  },
  changedTime: (previous: string) => `The time moved from ${previous}.`,
  changedTable: "Your table was changed.",
  reasonLine: (reason: string) => `Reason: ${reason}`,
  callUs: (phone: string) => `Questions? Call us on ${phone}.`,
  linkLine: "See, add to your calendar or cancel your booking here:",
} as const;
