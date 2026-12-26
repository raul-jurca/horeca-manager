import { z } from "zod";
import { RATE_LIMITED_CODE, RATE_LIMITS } from "../constants";
import type { Database } from "../db.types";

type Functions = Database["public"]["Functions"];

/** A bucket name of `RATE_LIMITS`: what `rate_limit_take` takes as `p_bucket`. */
export const rateLimitBucketSchema = z.enum(
  Object.keys(RATE_LIMITS) as [keyof typeof RATE_LIMITS, ...(keyof typeof RATE_LIMITS)[]],
);

/** `rate_limit_take(bucket, key_hash, limit, window)`: the key hash is an HMAC-SHA-256, 32 bytes. */
export const rateLimitTakeResultSchema = z.object({
  allowed: z.boolean(),
  /** 0 when allowed; otherwise the seconds until the window ends (at least 1). */
  retry_after_seconds: z.number().int().min(0),
}) satisfies z.ZodType<Functions["rate_limit_take"]["Returns"][number]>;
export type RateLimitTakeResult = z.infer<typeof rateLimitTakeResultSchema>;

/** The error of a Server Action over its limit (spec 007 AC 11). */
export const rateLimitedErrorSchema = z.object({
  code: z.literal(RATE_LIMITED_CODE),
  retryAfterSeconds: z.number().int().min(1),
});
export type RateLimitedError = z.infer<typeof rateLimitedErrorSchema>;
