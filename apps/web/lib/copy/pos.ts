import type { Station } from "@repo/shared";
import type { StationSummary, TicketColumn } from "@/lib/domain/tickets";

/**
 * POS copy, English. One module per feature (roadmap change 2026-12-24); no i18n library.
 * Dates and times shown to staff use en-GB, 24-hour.
 */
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
