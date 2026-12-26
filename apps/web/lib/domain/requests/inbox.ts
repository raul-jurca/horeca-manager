import type { InboxReadyOrder, InboxRequest, RequestsInbox } from "@repo/shared";

/**
 * The "To resolve" inbox as pure functions (spec 008 AC 18 to 23, 26). Pure: no Next.js, no clock of its own;
 * every function takes the time it needs, in epoch milliseconds on the SERVER's clock (`serverNow(offset)`).
 */

/** One row of the list: a guest request, or an order with a ready line at the pass. */
export type InboxItem =
  | { type: "request"; key: string; sortAt: string; request: InboxRequest }
  | { type: "ready"; key: string; sortAt: string; order: InboxReadyOrder };

export type InboxFilter = { onlyMine: boolean; userId: string };

function ms(iso: string): number {
  return new Date(iso).getTime();
}

/** Requests by the time they were made, ready orders by the time their oldest ready line became ready. */
export function buildItems(inbox: Pick<RequestsInbox, "requests" | "ready_orders">): InboxItem[] {
  const items: InboxItem[] = [
    ...inbox.requests.map((request) => ({
      type: "request" as const,
      key: `request:${request.id}`,
      sortAt: request.created_at,
      request,
    })),
    ...inbox.ready_orders.map((order) => ({
      type: "ready" as const,
      key: `ready:${order.order_id}`,
      sortAt: order.ready_since,
      order,
    })),
  ];
  return sortOldestFirst(items);
}

/** Oldest first (AC 18); the key breaks a tie so the order never flickers between reloads. */
export function sortOldestFirst(items: readonly InboxItem[]): InboxItem[] {
  return [...items].sort((a, b) => ms(a.sortAt) - ms(b.sortAt) || a.key.localeCompare(b.key));
}

/** A request is gone from the inbox once the database's own expiry time has passed (AC 20): no broadcast fires then. */
export function isExpired(item: InboxItem, nowMs: number): boolean {
  return item.type === "request" && ms(item.request.expires_at) <= nowMs;
}

export function visibleItems(items: readonly InboxItem[], nowMs: number): InboxItem[] {
  return items.filter((i) => !isExpired(i, nowMs));
}

/**
 * Milliseconds until the next row expires (at least 1 so a timer never spins), or null when none will. The screen
 * sets one timeout to this and re-renders; the cap keeps one setTimeout inside the 32-bit limit.
 */
export function msUntilNextExpiry(items: readonly InboxItem[], nowMs: number): number | null {
  let next: number | null = null;
  for (const i of items) {
    if (i.type !== "request") continue;
    const at = ms(i.request.expires_at);
    if (at > nowMs && (next === null || at < next)) next = at;
  }
  return next === null ? null : Math.min(Math.max(next - nowMs, 1), 2_147_000_000);
}

/**
 * "Only my tables" (AC 21): requests assigned to me or taken by me, plus open items of tables whose open order I
 * opened (`opened_by`). A request I took counts as mine (a hand-off keeps it taken and names me in both columns).
 */
export function isMine(item: InboxItem, userId: string): boolean {
  if (item.type === "ready") return item.order.opened_by === userId;
  const r = item.request;
  return r.assigned_to === userId || r.taken_by === userId || r.opened_by === userId;
}

function isAssignedToMe(item: InboxItem, userId: string): boolean {
  return item.type === "request" && item.request.assigned_to === userId;
}

/**
 * The rows to show. With the filter on, only mine, and what was handed to me comes first ("the new assignee sees it
 * at the top"); the rest stays oldest first.
 */
export function applyFilter(items: readonly InboxItem[], filter: InboxFilter): InboxItem[] {
  if (!filter.onlyMine) return [...items];
  const mine = items.filter((i) => isMine(i, filter.userId));
  const handed = mine.filter((i) => isAssignedToMe(i, filter.userId));
  const rest = mine.filter((i) => !isAssignedToMe(i, filter.userId));
  return [...handed, ...rest];
}

export type InboxCounts = {
  /** Everything listed: the number on the nav badge and the header's "Open". */
  open: number;
  /** The count that "Only my tables" would show. */
  mine: number;
  /** Guest requests done today plus orders served today (AC 22). */
  resolvedToday: number;
};

export function inboxCounts(
  items: readonly InboxItem[],
  resolvedToday: RequestsInbox["resolved_today"],
  userId: string,
): InboxCounts {
  return {
    open: items.length,
    mine: items.filter((i) => isMine(i, userId)).length,
    resolvedToday: resolvedToday.requests + resolvedToday.orders,
  };
}

/** A guest "call" or "extras" request that nobody took: the table shows "Calling" (AC 26). */
export function isCalling(request: InboxRequest, nowMs: number): boolean {
  return (
    (request.kind === "call" || request.kind === "extras") &&
    request.status === "open" &&
    ms(request.expires_at) > nowMs
  );
}

export type CallingTable = { table_id: string; expires_at: string };

/** The tables with an open call or extras request, each with the time the marker goes out (earliest per table kept longest). */
export function callingTables(requests: readonly InboxRequest[], nowMs: number): CallingTable[] {
  const byTable = new Map<string, string>();
  for (const r of requests) {
    if (!isCalling(r, nowMs)) continue;
    const seen = byTable.get(r.table_id);
    // two requests on one table (a call and extras): the marker stays until the later one expires
    if (seen === undefined || ms(r.expires_at) > ms(seen)) byTable.set(r.table_id, r.expires_at);
  }
  return [...byTable].map(([table_id, expires_at]) => ({ table_id, expires_at }));
}

/** The ids of the tables whose marker is still lit at `nowMs`. */
export function litTableIds(calling: readonly CallingTable[], nowMs: number): Set<string> {
  return new Set(calling.filter((c) => ms(c.expires_at) > nowMs).map((c) => c.table_id));
}

/** The first row of each table keeps the anchor `?table=` scrolls to (AC 26): the first item per table id. */
export function firstItemKeyOfTable(items: readonly InboxItem[], tableId: string): string | null {
  const found = items.find((i) =>
    i.type === "request" ? i.request.table_id === tableId : i.order.table_id === tableId,
  );
  return found?.key ?? null;
}

/** "19:38" in the restaurant's time zone (the "Recently resolved" column). */
export function clockTime(iso: string, timeZone: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  try {
    return new Intl.DateTimeFormat("en-GB", {
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
      timeZone,
    }).format(d);
  } catch {
    return "";
  }
}
