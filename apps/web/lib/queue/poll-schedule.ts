/** Longest wait between polls after errors (spec AC 5a). */
export const MAX_POLL_BACKOFF_MS = 30_000;

/**
 * Delay before the next poll: `intervalMs` after a success, doubling with each consecutive failure, never above
 * 30 s (and never below `intervalMs`, so a slow interval is not shortened by the cap).
 */
export function nextPollDelay(
  intervalMs: number,
  failures: number,
  maxMs: number = MAX_POLL_BACKOFF_MS,
): number {
  if (failures <= 0) return intervalMs;
  return Math.max(intervalMs, Math.min(maxMs, intervalMs * 2 ** failures));
}
