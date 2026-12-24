/**
 * Pure time helpers for the POS (spec AC 15): timestamps come from the server, and a client
 * corrects for its own clock with the offset measured from a snapshot's `serverTime`.
 */

/** Milliseconds to add to the client clock to get server time (server minus client). */
export function clockOffset(serverTime: string | number | Date, clientNow: number | Date): number {
  const server = new Date(serverTime).getTime();
  const client = typeof clientNow === "number" ? clientNow : clientNow.getTime();
  if (Number.isNaN(server) || Number.isNaN(client)) return 0;
  return server - client;
}

/** Server time now, given the offset and the client clock. */
export function serverNow(offsetMs: number, clientNow: number = Date.now()): number {
  return clientNow + offsetMs;
}

/** Whole milliseconds elapsed since a server timestamp, never negative. */
export function elapsedSince(
  serverTimestamp: string,
  offsetMs: number,
  clientNow: number = Date.now(),
): number {
  const then = new Date(serverTimestamp).getTime();
  if (Number.isNaN(then)) return 0;
  return Math.max(0, serverNow(offsetMs, clientNow) - then);
}
