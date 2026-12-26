import "server-only";
import { headers } from "next/headers";
import {
  RATE_LIMITED_CODE,
  RATE_LIMITS,
  rateLimitTakeResultSchema,
  type RateLimitBucket,
  type RateLimitedError,
} from "@repo/shared";
import { createServiceClient } from "@/lib/supabase/service";
import { clientIp } from "./client-ip";
import { MIN_RATE_LIMIT_SECRET_BYTES, rateLimitKeyHash, toByteaHex } from "./key";

/** One counter to take: the bucket (a key of `RATE_LIMITS`) and the raw value to hash (an IP, an email, a user id). */
export type RateCheck = { bucket: RateLimitBucket; value: string };

/**
 * The outcome of `takeRateLimits`. `unavailable` means the limiter could not decide (no secret, or the database did
 * not answer): callers refuse with their own generic error. A form never proceeds without a verdict (fail closed).
 */
export type RateLimitOutcome =
  { ok: true } | { ok: false; error: RateLimitedError } | { ok: false; error: "unavailable" };

/** The development value published in `.env.example`. Anyone can read it, so a production build refuses it. */
export const PUBLISHED_EXAMPLE_SECRET = "local-dev-rate-limit-secret-0123456789abcdef";

/**
 * The key secret, or null (logged) when it is missing, too short, or in production the value published in
 * `.env.example`: a secret that is public makes every stored IP hash reversible by trying all addresses. Never a
 * default value.
 */
function secret(): string | null {
  const value = process.env.RATE_LIMIT_SECRET;
  if (!value || Buffer.byteLength(value) < MIN_RATE_LIMIT_SECRET_BYTES) {
    console.error(
      `RATE_LIMIT_SECRET must be set to at least ${MIN_RATE_LIMIT_SECRET_BYTES} bytes: rate-limited forms are refused until it is`,
    );
    return null;
  }
  if (value === PUBLISHED_EXAMPLE_SECRET && process.env.NODE_ENV === "production") {
    console.error(
      "RATE_LIMIT_SECRET is the example value of .env.example: make your own (openssl rand -base64 48); rate-limited forms are refused until then",
    );
    return null;
  }
  return value;
}

/** The client address of the current request (`x-real-ip`, then `x-forwarded-for`, then `unknown`). */
export async function requestIp(): Promise<string> {
  return clientIp(await headers());
}

/**
 * Count one attempt against each check, in order, and stop at the first one over its limit (so a refused IP does
 * not also burn the target's counter). Every attempt counts, successful or not (spec 007 AC 10). Call it before
 * any other work: no Auth call, no definer call, no email follows a refusal.
 *
 * The service role is used for `rate_limit_take` only (ADR 0021). `bucket` and the numbers come from
 * `RATE_LIMITS`, never from a client; `value` is hashed here and never stored raw.
 */
export async function takeRateLimits(...checks: RateCheck[]): Promise<RateLimitOutcome> {
  const key = secret();
  if (!key) return { ok: false, error: "unavailable" };
  try {
    const service = createServiceClient();
    for (const { bucket, value } of checks) {
      const { limit, windowSeconds } = RATE_LIMITS[bucket];
      const { data, error } = await service.rpc("rate_limit_take", {
        p_bucket: bucket,
        p_key_hash: toByteaHex(rateLimitKeyHash(key, value)),
        p_limit: limit,
        p_window_seconds: windowSeconds,
      });
      const row = rateLimitTakeResultSchema.safeParse(data?.[0]);
      if (error || !row.success) {
        console.error("rate_limit_take failed", bucket, error?.code ?? "bad row");
        return { ok: false, error: "unavailable" };
      }
      if (!row.data.allowed) {
        return {
          ok: false,
          error: {
            code: RATE_LIMITED_CODE,
            retryAfterSeconds: Math.max(1, row.data.retry_after_seconds),
          },
        };
      }
    }
    return { ok: true };
  } catch (e) {
    console.error("rate limiter threw", e instanceof Error ? e.name : "unknown");
    return { ok: false, error: "unavailable" };
  }
}
