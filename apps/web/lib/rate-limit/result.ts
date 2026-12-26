import { RATE_LIMITED_CODE, type RateLimitedError } from "@repo/shared";

/** A Server Action result that is the rate-limit refusal (spec 007 AC 11). Safe on the client: no server imports. */
export type RateLimitedResult = { ok: false; error: RateLimitedError };

/**
 * A refusal of `takeRateLimits` as a result: the limit itself, or the caller's own generic error when the limiter
 * could not decide (`unavailable`: no secret, or no answer from the database).
 */
export function refusal<R>(
  outcome: { ok: false; error: RateLimitedError | "unavailable" },
  unavailable: R,
): R | RateLimitedResult {
  return outcome.error === "unavailable" ? unavailable : { ok: false, error: outcome.error };
}

export function isRateLimited(result: unknown): result is RateLimitedResult {
  if (typeof result !== "object" || result === null) return false;
  const r = result as { ok?: unknown; error?: unknown };
  if (r.ok !== false || typeof r.error !== "object" || r.error === null) return false;
  return (r.error as { code?: unknown }).code === RATE_LIMITED_CODE;
}

/** "Too many attempts. Try again in N minutes." N is rounded up from the end of the window (AC 11). */
export function rateLimitedMessage(retryAfterSeconds: number): string {
  const minutes = Math.max(1, Math.ceil(retryAfterSeconds / 60));
  return `Too many attempts. Try again in ${minutes} ${minutes === 1 ? "minute" : "minutes"}.`;
}
