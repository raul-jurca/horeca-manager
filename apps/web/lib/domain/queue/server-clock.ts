/**
 * Server-time clock (spec 005 AC 1, plan 005 U1). The browser must never trust the device clock:
 * `now()` is the server's `server_now` plus the time elapsed on a monotonic clock since it was
 * received. `Date.now()` and `new Date()` are never read.
 */

export type ServerClock = {
  /** Current server time as epoch milliseconds. */
  nowMs: () => number;
  /** Current server time. */
  now: () => Date;
};

/**
 * @param serverNowIso the `server_now` value from `queue_eta_inputs`
 * @param perfNow a monotonic millisecond clock; defaults to `performance.now()`. It is read once
 *   here to anchor the clock and again on every call.
 */
export function createServerClock(
  serverNowIso: string,
  perfNow: () => number = () => performance.now(),
): ServerClock {
  const base = Date.parse(serverNowIso);
  if (!Number.isFinite(base)) throw new RangeError(`Invalid server time: ${serverNowIso}`);
  const anchor = perfNow();
  const nowMs = () => base + Math.max(0, perfNow() - anchor);
  return { nowMs, now: () => new Date(nowMs()) };
}
