import type { Station } from "@repo/shared";
import type { StationSummary, TicketColumn } from "@/lib/domain/tickets";

/**
 * English copy for the POS table map and its side panel (roadmap change 2026-12-24: one copy
 * module per feature, components never inline text). Phase 8 makes this depend on the language.
 */

function plural(count: number, one: string, many = `${one}s`): string {
  return `${count} ${count === 1 ? one : many}`;
}

export const posCopy = {
  title: "POS",
  areasLabel: "Areas",
  live: "Live",
  connecting: "Connecting…",
  offline: "Offline, reconnecting",
  genericError: "Something went wrong. Try again.",

  noTablesTitle: "No tables yet",
  noTablesBody: "This restaurant has no tables set up. They will appear here once they are added.",
  noTablesInArea: "No tables in this area.",
  areaTables: (area: string) => `Tables in ${area}`,
  tablesFallback: "Tables",

  seats: (n: number) => plural(n, "seat"),
  guests: (n: number) => plural(n, "guest"),
  /** The bare word after a compact guests count; it stays for screen readers. */
  guestWord: (n: number) => (n === 1 ? "guest" : "guests"),
  tableName: (label: string, shape: "square" | "rectangle" | "stool") =>
    `${shape === "stool" ? "Stool" : "Table"} ${label}`,

  summary: {
    label: "Table summary",
    selectPrompt: "Select a table to see its order.",
    forTable: (name: string) => `${name} summary`,
    close: "Close summary",
    guests: "Guests",
    seatedFor: "Seated for",
    items: "Items",
    itemWords: {
      draft: "draft",
      sent: "sent",
      preparing: "preparing",
      ready: "ready",
      served: "served",
    },
    noItems: "None yet",
    noOrder: "No open order.",
    view: "View table",
    continue: "Continue order",
    open: "Open order",
  },
} as const;

export const STATION_COPY = {
  title: { kitchen: "Kitchen", bar: "Bar" } as Record<Station, string>,
  columns: { new: "New", preparing: "Preparing", ready: "Ready" } as Record<TicketColumn, string>,
  emptyColumn: {
    new: "No new tickets",
    preparing: "Nothing preparing",
    ready: "Nothing ready",
  } as Record<TicketColumn, string>,
  /** Whole-ticket buttons (amendment 1, AC 8). */
  start: "Start",
  ready: "Ready",
  handedOver: "Handed over",
  /** Single-line buttons. */
  lineStart: "Start",
  lineReady: "Ready",
  late: "Late",
  voided: "Voided",
  recall: "Recall",
  recallTitle: "Recently handed over",
  recallEmpty: "No tickets were handed over today",
  unbump: "Put back",
  allVoided: "All items voided",
  backToMap: "Table map",
  viewOnly: "View only",
  live: "Live",
  connecting: "Connecting…",
  offline: "Offline, reconnecting",
  /** Label of a ticket button while its write is in flight (spec 014 AC 7). */
  pending: "Saving…",
  recallCount: (n: number) => `Recall (${n})`,
  handedOverAt: (time: string) => `Handed over ${time}`,
  refreshFailed: "Could not refresh the tickets. Showing the last known state.",
  somethingWrong: "Something went wrong. Try again.",
  errorTitle: "The display could not load",
  errorBody: "Check the connection and try again.",
  retry: "Try again",
  columnCount: (name: string, n: number) => `${name}, ${n}`,
  stationRegion: (station: string) => `${station} display`,
  ticketLabel: (table: string, byline: string) => `Table ${table}, ${byline}`,
  startLine: (name: string) => `Start ${name}`,
  readyLine: (name: string) => `Ready ${name}`,
  startTicket: (table: string) => `Start ticket, table ${table}`,
  readyTicket: (table: string) => `Mark ticket ready, table ${table}`,
  handOverTicket: (table: string) => `Hand over ticket, table ${table}`,
  unbumpTicket: (table: string) => `Put back ticket, table ${table}`,
} as const;

/** Order screen heading detail: "#58 · opened by Andrei P." (amendment 1, AC 3). */
export function orderByline(number: number, openerName: string | null): string {
  return openerName === null ? `#${number}` : `#${number} · opened by ${openerName}`;
}

/** "#58 · Andrei P." (amendment 1, AC 7). */
export function ticketByline(number: number, openerName: string): string {
  return `#${number} · ${openerName}`;
}

export function minutesLabel(minutes: number): string {
  return `${minutes} min`;
}

/** "6 tickets · oldest waiting 14 min" or "4 tickets · nothing waiting" (amendment 1, AC 6). */
export function stationSummaryText(summary: StationSummary): string {
  const count = `${summary.ticketCount} ${summary.ticketCount === 1 ? "ticket" : "tickets"}`;
  const waiting =
    summary.oldestWaitingMinutes === null
      ? "nothing waiting"
      : `oldest waiting ${minutesLabel(summary.oldestWaitingMinutes)}`;
  return `${count} · ${waiting}`;
}

/** Time of day for staff in the tenant's timezone: "14:05" (en-GB, 24 h). */
export function formatStaffTime(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone, timeStyle: "short", hour12: false }).format(
    new Date(iso),
  );
}

/** Date and time for staff: "24/12/2026, 14:05" (en-GB, 24 h). */
export function formatStaffDateTime(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone,
    dateStyle: "short",
    timeStyle: "short",
    hour12: false,
  }).format(new Date(iso));
}

// ------------------------------------------------------------ open orders list
/** English copy for `/pos/orders` (spec 003 amendment 2). */
export const ORDERS_COPY = {
  title: "Orders",
  closedToday: "Closed today",
  openTab: "Open",
  searchLabel: "Search by table or order number",
  searchPlaceholder: "Table or #order",
  filters: {
    all: "All",
    preparing: "Preparing",
    ready: "Ready",
    bill_requested: "Bill requested",
    served: "Served",
  },
  empty: "No open orders.",
  noMatch: "No orders match.",
  nothingWaiting: "—",
  header: (count: number, total: string) => `${plural(count, "open order")} · ${total}`,
  filterCount: (name: string, n: number) => `${name} ${n}`,
  filtersLabel: "Filter by state",
  tabsLabel: "Orders",
  columns: {
    order: "Order",
    items: "Items",
    waiter: "Waiter",
    state: "State",
    waiting: "Waiting",
    total: "Total",
  },
  opened: (time: string) => `Opened ${time}`,
  closedEmpty: "No orders were closed today.",
  closedColumns: { order: "Order", closed: "Closed", methods: "Paid with", total: "Total" },
  refreshFailed: "Could not refresh the orders. Showing the last known state.",
  errorTitle: "The orders could not load",
  /** "2 × Soup, 1 × Beer and 3 more". */
  summary: (s: { first: { quantity: number; name: string }[]; more: number }) => {
    if (s.first.length === 0) return "No items";
    const items = s.first.map((l) => `${l.quantity} × ${l.name}`).join(", ");
    return s.more > 0 ? `${items} and ${s.more} more` : items;
  },
  orderLabel: (table: string, number: number) => `Table ${table} · #${number}`,
} as const;

// ------------------------------------------------------------------------ bill
/** English copy for the bill screen and the payment actions (spec 003 AC 21-27, amendments 4 and 5). */
export const BILL_COPY = {
  title: "Bill",
  total: "Total",
  paid: "Paid",
  balance: "Balance",
  tips: "Tips",
  tip: "Tip",
  paidLine: "Paid",
  unitsPaid: (paid: number, quantity: number) => `${paid} of ${quantity} paid`,
  partPaid: (method: string) => `Paid · ${method}`,
  partOpen: "Open",
  methods: { cash: "Cash", card: "Card", other: "Other" },
  payTheRest: "Pay the rest",
  payButton: (amount: string) => `Pay ${amount}`,
  /** Pending labels of the bill buttons (spec 014 AC 7). */
  pending: {
    pay: "Paying…",
    close: "Closing…",
    split: "Splitting…",
    clearSplit: "Clearing…",
    voidPayment: "Voiding…",
  },
  /** Column headers of the lines and payments tables. */
  linesColumns: { item: "Item", price: "Price", units: "Units to pay" },
  paymentsColumns: { payment: "Payment", amount: "Amount", actions: "Actions" },
  tipShown: (amount: string) => `Tip ${amount}`,
  tipChoices: { none: "None", five: "5%", ten: "10%", custom: "Custom" },
  tipInvalid: "Enter a tip as an amount, for example 14,00.",
  tipTooHigh: (max: string) => `A tip cannot be more than ${max}.`,
  cashReceived: "Cash received",
  cashChange: (amount: string) => `Change ${amount}`,
  cashTooLow: "The cash received is less than the amount and the tip.",
  voidPayment: "Void payment",
  voided: "Voided",
  close: "Close order",
  splitInto: "Split equally",
  clearSplit: "Clear split",
  closeReasons: {
    drafts: "Send or remove the draft items first.",
    unserved_lines: "Every item must be served or voided.",
    balance: "The balance must be 0.",
  },
  busyTryAgain: "Another change is in progress. Try again.",
  markSoldOut: "Mark sold out",
  markAvailable: "Mark available",
  openBill: "Bill",
  unitsOutput: (name: string, count: number, open: number) => `${name} ${count} of ${open}`,
  fiscalHint: "The fiscal receipt is issued from the cash register.",
  backToTables: "Tables",
  backToOrder: "Order",
  forTable: (label: string) => `Table ${label}`,
  live: "Live",
  connecting: "Connecting…",
  offline: "Offline, reconnecting",
  linesTitle: "Items",
  noLines: "Nothing is on the bill yet. Send items to the kitchen first.",
  modeLabel: "How to pay",
  modes: { rest: "Pay the rest", split: "Equal split", items: "By item" },
  splitLocked: "The bill is split, so pay it part by part.",
  pickItems: "Select the items to pay for.",
  selectedItems: (n: number) => `${n} ${n === 1 ? "unit" : "units"} selected`,
  itemUnits: (name: string) => `Units of ${name} to pay`,
  moreUnits: (name: string) => `One more ${name}`,
  fewerUnits: (name: string) => `One less ${name}`,
  partsLabel: "Number of parts",
  moreParts: "More parts",
  fewerParts: "Fewer parts",
  splitNothing: "There is nothing left to split.",
  splitTooSmall: "The balance is too small for that many parts.",
  partTitle: (n: number) => `Part ${n}`,
  payPart: (n: number) => `Pay part ${n}`,
  partsTitle: "Parts",
  splitFinished: (left: string) => `Split finished, ${left} left to pay`,
  splitPartPaid: "A part is already paid. Void it or pay the rest",
  splitRefreshed: "The split changed, refreshed",
  amountToPay: "Amount",
  method: "Paid with",
  tipFor: "Tip",
  receivedHint: "Optional. Shows the change to give back.",
  paymentsTitle: "Payments",
  noPayments: "No payments yet.",
  paymentKinds: { items: "Items", equal_part: "Equal part", amount: "The rest" },
  voidReason: "Reason (required)",
  voidReasonMissing: "Enter a reason.",
  voidTitle: "Void payment",
  voidKeep: "Keep payment",
  voidBody: (amount: string) => `${amount} goes back to the balance. Its tip is voided with it.`,
  closeDone: "Order closed.",
  nothingToPay: "Nothing left to pay.",
  readOnly: "Your role can view the bill but not change it.",
  closedElsewhere: "This order was closed. Going back to the tables.",
  /** Closed orders list: the tips beside the total. */
  totalWithTips: (total: string, tips: string) => `${total} + tip ${tips}`,
} as const;

/** The reasons an order cannot be closed, as text, in the database's order. */
export function closeReasonsText(
  reasons: readonly (keyof typeof BILL_COPY.closeReasons)[],
): string[] {
  return reasons.map((r) => BILL_COPY.closeReasons[r]);
}

/**
 * Text for a failed bill action. The amounts come from the database's detail (`error.amountMinor`) and
 * are formatted by the caller with the tenant's format, so the message names what is really left.
 */
export function billErrorText(
  error: { code: string; message: string; detail?: string; amountMinor?: number },
  money: (minor: number) => string,
): string {
  const amount = error.amountMinor;
  switch (error.code) {
    case "overpayment":
      return amount === undefined
        ? error.message
        : `The amount is higher than the remaining balance (${money(amount)}).`;
    case "invalid_amount":
      if (error.detail === "zero_amount")
        return "Those items cost nothing, so there is nothing to pay.";
      return amount === undefined
        ? error.message
        : `Pay the rest must be the whole remaining balance: ${money(amount)}.`;
    case "invalid_split":
      return amount === undefined || amount === 0
        ? "There is nothing left to split."
        : `The bill cannot be split that way. ${money(amount)} is left.`;
    case "part_amount_changed":
      return amount === undefined
        ? error.message
        : `The split changed, refreshed. The part is now ${money(amount)}.`;
    case "void_payment_first":
      return error.detail === "paid_units"
        ? "Some units of this item are paid. Void that payment first."
        : error.message;
    default:
      return error.message;
  }
}
