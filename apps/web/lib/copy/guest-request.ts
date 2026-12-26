import type { GuestRequestExtra, GuestRequestPayment } from "@repo/shared";

/**
 * English copy for the guest page at the table (spec 008 AC 6-9) and the table codes in `/manage/qr` (AC 4, 5). One
 * copy module per feature; phase 14 localises it. No staff names and no free text, by decision (AC 7, 8).
 */

export const EXTRA_LABELS: Record<GuestRequestExtra, string> = {
  water: "Water",
  cutlery: "Cutlery",
  napkins: "Napkins",
  high_chair: "High chair",
};

export const PAYMENT_LABELS: Record<GuestRequestPayment, string> = {
  card: "Card",
  cash: "Cash",
};

/** "Water, Napkins" in the order the guest sees the chips. */
export function extrasList(extras: readonly GuestRequestExtra[]): string {
  const order = Object.keys(EXTRA_LABELS);
  return [...extras]
    .sort((a, b) => order.indexOf(a) - order.indexOf(b))
    .map((e) => EXTRA_LABELS[e])
    .join(", ");
}

export const guestRequestCopy = {
  page: {
    table: (label: string) => `Table ${label}`,
    srTitle: "Call the waiter or ask for the bill",
    menu: "See the menu",
    autoRefresh: "This page updates by itself.",
    retry: "Try again",
    pollError: "We could not refresh. Showing the last state.",
  },
  call: {
    heading: "Call the waiter",
    idle: "Call the waiter",
    sent: "Sent. A waiter will come.",
    taken: "A waiter is coming.",
  },
  bill: {
    heading: "Ask for the bill",
    hint: "Choose how you pay",
    paymentLegend: "How do you pay?",
    separate: "We pay separately",
    submit: "Ask for the bill",
    sent: (payment: GuestRequestPayment, separate: boolean) =>
      `Sent. Paying by ${PAYMENT_LABELS[payment].toLowerCase()}${separate ? ", separately" : ""}.`,
    taken: (payment: GuestRequestPayment) =>
      payment === "card"
        ? "A waiter is coming with the card terminal."
        : "A waiter is coming with the bill.",
  },
  extras: {
    heading: "We also need",
    legend: "Choose what you need",
    send: "Send",
    sent: (extras: readonly GuestRequestExtra[]) => `Sent: ${extrasList(extras)}`,
    taken: "A waiter is bringing it.",
  },
  cancel: "Cancel",
  doneAt: (time: string) => `Done at ${time}`,
  closed: "We're closed now",
  closedHint: "Requests open again when the restaurant does. You can still see the menu.",
  askStaff: {
    heading: "Ask a member of staff",
    body: "Requests from the table are not available here. Please ask a member of staff.",
  },
  gone: {
    heading: "This code no longer works",
    body: "Ask a member of staff for help.",
    home: "Go to the restaurant's page",
  },
  errors: {
    invalid_input: "That did not work. Please try again.",
    not_found: "This code no longer works. Ask a member of staff for help.",
    closed: "We're closed now.",
    no_open_order: "There's no open bill for this table yet. Call the waiter instead.",
    not_cancellable: "This request can't be cancelled any more.",
    limit_reached:
      "The restaurant has too many requests at the moment. Please ask a member of staff.",
    tenant_deactivated: "Please ask a member of staff.",
    feature_not_in_plan: "Please ask a member of staff.",
    internal: "Something went wrong. Please try again, or ask a member of staff.",
    RATE_LIMITED: "Too many requests from this network. Please ask a member of staff.",
  },
  demoLink: "Try it as a guest at table S2",
} as const;

export const tableCodesCopy = {
  heading: "Table codes",
  intro:
    "One code per table. A guest scans it to call the waiter, ask for the bill or ask for something small.",
  scan: "Scan to call the waiter or ask for the bill",
  printAll: "Print all",
  printTitle: "Table codes",
  back: "Back to the codes",
  empty: "There are no tables yet. Add tables in the table editor first.",
  noPlan: "Table codes come with the Full plan.",
  noArea: "No area",
  svg: "Download SVG",
  png: "Download PNG",
  replace: "Replace code",
  replaceTitle: (label: string) => `Replace the code of table ${label}?`,
  replaceBody: "The old code stops working at once. Print the new one.",
  replaceConfirm: "Replace code",
  replaceCancel: "Keep the old code",
  replacedAt: (when: string) => `Replaced ${when}`,
  replacedDone: (label: string) => `The code of table ${label} was replaced. Print the new one.`,
  errors: {
    reauth_required: "Your /manage session has ended. Unlock it again.",
    not_found: "That table no longer exists.",
    not_in_plan: "Table codes come with the Full plan.",
    unavailable: "Could not replace the code. Please try again.",
    forbidden: "You may not replace table codes.",
    signed_out: "Sign in again to continue.",
    access_off: "Your access to this restaurant is off.",
    invalid_input: "Could not replace the code. Please try again.",
  } as Record<string, string>,
  qrAlt: (restaurant: string, label: string) => `QR code for table ${label} of ${restaurant}`,
  rowAlt: (label: string) => `QR code for table ${label}`,
} as const;
