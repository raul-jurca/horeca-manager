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
  loading: "Loading tickets…",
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

/** Date and time for staff: "24/12/2026, 14:05" (en-GB, 24 h). */
export function formatStaffDateTime(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone,
    dateStyle: "short",
    timeStyle: "short",
    hour12: false,
  }).format(new Date(iso));
}
