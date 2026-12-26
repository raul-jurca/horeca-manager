import {
  GUEST_REQUEST_EXTRAS,
  type GuestRequestExtra,
  type GuestRequestKind,
  type GuestRequestPayment,
} from "@repo/shared";
import { formatElapsed } from "@/lib/format/duration";

/**
 * English copy for the "To resolve" inbox (spec 008 part 008c): the screen, the nav badge, the table map's
 * "Calling" marker and the action errors. One module per feature; phase 14 makes it depend on the language.
 */

const EXTRA_LABELS: Record<GuestRequestExtra, string> = {
  water: "Water",
  cutlery: "Cutlery",
  napkins: "Napkins",
  high_chair: "High chair",
};

const PAYMENT_LABELS: Record<GuestRequestPayment, string> = { card: "card", cash: "cash" };

/** "Water, Cutlery": always in the order the guest page offers them, whatever order the database returns. */
export function extrasList(extras: readonly GuestRequestExtra[]): string {
  return GUEST_REQUEST_EXTRAS.filter((e) => extras.includes(e))
    .map((e) => EXTRA_LABELS[e])
    .join(", ");
}

/** "2 min ago", "Just now". */
export function ageText(ms: number): string {
  const text = formatElapsed(ms);
  return text === "<1 min" ? "Just now" : `${text} ago`;
}

export const requestsCopy = {
  title: "To resolve",
  /** The nav item's label. */
  nav: "To resolve",
  /** The accessible name of the nav badge: a number, never a dot. */
  badgeLabel: (n: number) => `${n} open`,
  metaTitle: "To resolve · POS",

  open: "Open",
  resolvedToday: "Resolved today",
  onlyMine: "Only my tables",
  onlyMineCount: (n: number) => `Only my tables (${n})`,
  live: "Live",
  connecting: "Connecting…",
  offline: "Offline, reconnecting",
  listLabel: "Open requests and ready orders",
  footnote:
    "Requests come from the table QR codes and from the kitchen's ready orders. The oldest is first.",

  emptyTitle: "Nothing to resolve",
  emptyText: "Requests from the table codes and orders ready at the pass appear here.",
  emptyMineTitle: "Nothing on your tables",
  emptyMineText: "Switch off “Only my tables” to see every open item.",
  loadFailed: "Could not refresh the list. Showing the last one.",

  row: {
    tableTile: (label: string) => `Table ${label}`,
    callTitle: (label: string) => `Table ${label} is calling`,
    billTitle: (label: string) => `Table ${label} asks for the bill`,
    extrasTitle: (label: string, extras: readonly GuestRequestExtra[]) =>
      `Table ${label} needs ${extrasList(extras)}`,
    readyTitle: (label: string) => `Table ${label}'s order is ready`,
    payment: (payment: GuestRequestPayment | null, separate: boolean | null) =>
      payment === null
        ? null
        : `${PAYMENT_LABELS[payment]}, ${separate ? "separately" : "one bill"}`,
    readySince: (age: string) => `On the pass · ${age}`,
    orderNumber: (n: number) => `#${n}`,
    summary: (lines: readonly { name: string; quantity: number }[], more: number) => {
      const text = lines
        .map((l) => (l.quantity > 1 ? `${l.name} ×${l.quantity}` : l.name))
        .join(", ");
      return more > 0 ? `${text} and ${more} more` : text;
    },
    takenBy: (name: string) => `Taken by ${name}`,
    takenByYou: "Taken by you",
    handedTo: (name: string) => `Handed to ${name}`,
    handedToYou: "Handed to you",
    statusOpen: "Open",
    statusTaken: "Taken",
    statusReady: "Ready",
  },

  actions: {
    take: "I'll take it",
    handOff: "Hand to a colleague",
    done: "Done",
    openBill: "Open the bill",
    served: "Served",
    openOrder: "Open order",
    working: "Working…",
    forTable: (action: string, label: string) => `${action}, table ${label}`,
  },

  handOff: {
    title: (label: string) => `Hand table ${label} to a colleague`,
    text: "Choose who takes over. They see it at the top of Only my tables.",
    none: "No other active colleague to hand it to.",
    you: "you",
    cancel: "Cancel",
    listLabel: "Colleagues",
  },

  recent: {
    title: "Recently resolved",
    empty: "Nothing resolved yet today.",
    request: (label: string, kind: GuestRequestKind, extras: readonly GuestRequestExtra[]) => {
      if (kind === "call") return `Table ${label} called the waiter`;
      if (kind === "bill") return `Table ${label} asked for the bill`;
      return `Table ${label} asked for ${extrasList(extras).toLowerCase()}`;
    },
    order: (label: string) => `Table ${label}'s order served`,
    by: (name: string | null, seconds: number, system: boolean) => {
      const took = `in ${formatElapsed(seconds * 1000)}`;
      if (name) return `${name}, ${took}`;
      return system ? "Closed automatically" : took;
    },
  },

  calling: {
    word: "Calling",
    link: (label: string) => `Table ${label} is calling. Open the request.`,
  },

  errors: {
    forbidden: "Your role is not allowed to do this.",
    invalid_input: "Some of the values are not valid.",
    stale_version: "This request changed, refreshed.",
    invalid_transition: "This request was already closed or expired.",
    not_found: "This request is gone.",
    already_taken: (name: string | null) =>
      name ? `Already taken by ${name}.` : "Someone already took it.",
    invalid_assignee: "That colleague is not active any more. Choose another.",
    order_not_open: "This order is already closed or cancelled.",
    feature_not_in_plan: "Not in your plan.",
    internal: "Something went wrong. Try again.",
    busy: "Another action is still running. Try again in a moment.",
  },
} as const;
