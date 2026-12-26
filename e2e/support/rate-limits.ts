import { createHmac } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { localSupabaseUrl } from "../pos-support";
import { psql } from "../usage-support";

/**
 * Test support for the rate limits (spec 007, ADR 0021). The limiter keys every counter on an HMAC under
 * `RATE_LIMIT_SECRET`, so the tests need the same secret as the server they run against (CI sets it for the whole
 * job). Local only: both helpers refuse a Supabase that is not on this machine.
 */
export function rateLimitSecret(): string {
  const secret = process.env.RATE_LIMIT_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error(
      "RATE_LIMIT_SECRET must be set for the e2e run, with the same value as the server's (at least 32 bytes)",
    );
  }
  return secret;
}

/** The bytea the database stores for `value`: what `lib/rate-limit/key.ts` computes. */
function keyHash(value: string): string {
  return `\\x${createHmac("sha256", rateLimitSecret()).update(value).digest("hex")}`;
}

/**
 * Count `times` attempts for `value` in a bucket, as the app would (service role, `rate_limit_take`), without making
 * `times` requests. `limit` and `windowSeconds` are the app's numbers for that bucket (spec 007 AC 10): they are
 * written out in the specs on purpose, so a change to the table shows up as a failing test.
 */
export async function takeAttempts(
  bucket: string,
  value: string,
  times: number,
  rule: { limit: number; windowSeconds: number },
): Promise<void> {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) throw new Error("SUPABASE_SERVICE_ROLE_KEY is not set (see the CI env export)");
  const db = createClient(localSupabaseUrl(), key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  for (let i = 0; i < times; i++) {
    const { error } = await db.rpc("rate_limit_take", {
      p_bucket: bucket,
      p_key_hash: keyHash(value),
      p_limit: rule.limit,
      p_window_seconds: rule.windowSeconds,
    });
    if (error) throw new Error(`rate_limit_take: ${error.message}`);
  }
}

/** Email addresses of the accounts `rate-limits.spec.ts` makes. `clearAccountLimits` leaves them alone. */
export const RATE_LIMIT_SPEC_EMAIL_PREFIX = "rl-";

/**
 * Forget the per-email and per-user counters of every account in the local database, so a test can sign in as a
 * fixture user however many earlier tests did. The per-IP counters need no reset: each test has its own address
 * (`support/test.ts`). Only rows keyed under THIS run's secret match, so another run on the same database (with its
 * own secret) is untouched, and so are the accounts of `rate-limits.spec.ts`, which counts attempts across tests.
 */
export function clearAccountLimits(): void {
  // The secret goes in as a hex literal, so whatever characters it has (`openssl rand -base64` makes + / =) stay data.
  const key = `decode('${Buffer.from(rateLimitSecret()).toString("hex")}', 'hex')`;
  const hmac = (value: string) => `extensions.hmac(convert_to(${value}, 'UTF8'), ${key}, 'sha256')`;
  psql(`
    delete from private.rate_limits r
    using auth.users u
    where u.email not like '${RATE_LIMIT_SPEC_EMAIL_PREFIX}%'
      and ((r.bucket like '%.email' and r.key_hash = ${hmac("lower(u.email)")})
        or (r.bucket like '%.user' and r.key_hash = ${hmac("u.id::text")}))
  `);
}
