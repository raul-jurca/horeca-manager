import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Signed re-auth token, pure core (no `server-only`, so proxy.ts can verify it too). The cookie
 * handling lives in `reauth-token.ts`.
 *
 * Format: `base64url(JSON payload) "." base64url(HMAC-SHA256(secret, first part))`.
 * Payload: `{ sub, scope, iat, last }` (user id, area, issued-at and last-use, ms since epoch), plus
 * `tid` (the tenant id) for the `manage` scope. Valid while the signature matches, `scope`, `sub` (and for
 * `manage` `tid`) are the expected ones, the last use is at most the idle timeout ago and the token is at
 * most `MAX_AGE_MS` old. Using it slides `last` forward.
 *
 * The expected `tid` is always the tenant the ROUTE resolved to (spec 006 AC 2), never one read from the
 * cookie: the token's own `tid` is only compared against it. A `manage` token without a `tid`, or checked
 * without an expected one, never verifies.
 */

export type ReauthScope = "admin" | "manage";
export type ReauthPayload = {
  sub: string;
  scope: ReauthScope;
  iat: number;
  last: number;
  tid?: string;
};
/** Who a token is for: `manage` tokens are also bound to one tenant. */
export type ReauthSubject =
  { sub: string; scope: "admin" } | { sub: string; scope: "manage"; tid: string };

export const IDLE_TIMEOUT_MS = 10 * 60 * 1000;
/**
 * The idle window for a scope. Tests (and CI's e2e) may shorten the manage one with
 * `MANAGE_IDLE_MS_FOR_TESTS` (it can only shorten, never lengthen); it is ignored unless `CI` or `NODE_ENV=test` is set, and never on Vercel
 * production, so a stray variable cannot weaken a deployment.
 */
export function idleTimeoutMs(scope: ReauthScope): number {
  const override = Number(process.env.MANAGE_IDLE_MS_FOR_TESTS);
  const allowed =
    (process.env.CI || process.env.NODE_ENV === "test") && process.env.VERCEL_ENV !== "production";
  if (scope === "manage" && allowed && Number.isFinite(override) && override > 0)
    return Math.min(override, IDLE_TIMEOUT_MS);
  return IDLE_TIMEOUT_MS;
}
/** A token that is used without a break still ends after this long. */
export const MAX_AGE_MS = 8 * 60 * 60 * 1000;
export const MIN_SECRET_BYTES = 32;

/** Fixed secret for local development only (never used when NODE_ENV is production). */
const DEV_SECRET = "dev-only-reauth-token-secret-not-for-production-use";

/** The signing secret. Throws a clear error when it is missing in production or shorter than 32 bytes. */
export function reauthSecret(): string {
  const configured = process.env.REAUTH_TOKEN_SECRET;
  if (!configured) {
    if (process.env.NODE_ENV === "production") {
      throw new Error("REAUTH_TOKEN_SECRET must be set in production (at least 32 bytes).");
    }
    return DEV_SECRET;
  }
  if (Buffer.byteLength(configured) < MIN_SECRET_BYTES) {
    throw new Error(`REAUTH_TOKEN_SECRET must be at least ${MIN_SECRET_BYTES} bytes.`);
  }
  return configured;
}

const b64 = (buf: Buffer | string) => Buffer.from(buf).toString("base64url");

function mac(secret: string, body: string): Buffer {
  return createHmac("sha256", secret).update(body).digest();
}

/** Sign a payload. `now` is injectable for tests. */
export function signReauthToken(
  input: ReauthSubject & { iat?: number; last?: number },
  opts: { now?: number; secret?: string } = {},
): string {
  const now = opts.now ?? Date.now();
  const payload: ReauthPayload = {
    sub: input.sub,
    scope: input.scope,
    iat: input.iat ?? now,
    last: input.last ?? now,
    ...(input.scope === "manage" ? { tid: input.tid } : {}),
  };
  const body = b64(JSON.stringify(payload));
  return `${body}.${b64(mac(opts.secret ?? reauthSecret(), body))}`;
}

export type VerifiedToken = { payload: ReauthPayload; refreshed: string };

/**
 * Check a token. Returns the payload and a copy with `last` slid to `now`, or null for anything
 * wrong: missing, malformed, bad signature, other scope or user, idle too long, too old, from the future.
 */
export function verifyReauthToken(
  token: string | undefined | null,
  expected: ReauthSubject,
  opts: { now?: number; secret?: string } = {},
): VerifiedToken | null {
  if (!token || token.length > 1024) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [body, signature] = parts as [string, string];

  const secret = opts.secret ?? reauthSecret();
  const given = Buffer.from(signature, "base64url");
  const wanted = mac(secret, body);
  // Constant-time compare; the length check first is required by timingSafeEqual and leaks nothing secret.
  if (given.length !== wanted.length || !timingSafeEqual(given, wanted)) return null;

  let payload: ReauthPayload;
  try {
    const raw: unknown = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
    if (typeof raw !== "object" || raw === null) return null;
    const p = raw as Record<string, unknown>;
    if (
      typeof p.sub !== "string" ||
      (p.scope !== "admin" && p.scope !== "manage") ||
      !Number.isFinite(p.iat) ||
      !Number.isFinite(p.last)
    ) {
      return null;
    }
    payload = {
      sub: p.sub,
      scope: p.scope,
      iat: p.iat as number,
      last: p.last as number,
      ...(typeof p.tid === "string" ? { tid: p.tid } : {}),
    };
  } catch {
    return null;
  }

  if (payload.scope !== expected.scope || payload.sub !== expected.sub) return null;
  if (expected.scope === "manage") {
    // Fail closed: an empty expected tenant (a caller bug) or a token without one never matches.
    if (!expected.tid || payload.tid !== expected.tid) return null;
  }
  const now = opts.now ?? Date.now();
  if (payload.last > now || payload.iat > now) return null;
  if (now - payload.last > idleTimeoutMs(payload.scope)) return null;
  if (now - payload.iat > MAX_AGE_MS) return null;

  return {
    payload,
    refreshed: signReauthToken({ ...expected, iat: payload.iat, last: now }, { now, secret }),
  };
}

/** Cookie name and path per scope. The path limits where the browser sends the token. */
export const REAUTH_COOKIES = {
  admin: { name: "hm_admin", path: "/admin" },
  manage: { name: "hm_manage", path: "/" },
} as const satisfies Record<ReauthScope, { name: string; path: string }>;

/** Cookie attributes: httpOnly, `secure` in production, lax, host-only, idle-length lifetime (slides on use). */
export function reauthCookieOptions(scope: ReauthScope) {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: REAUTH_COOKIES[scope].path,
    maxAge: idleTimeoutMs(scope) / 1000,
  };
}
