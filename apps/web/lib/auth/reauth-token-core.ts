import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Signed re-auth token, pure core (no `server-only`, so proxy.ts can verify it too). The cookie
 * handling lives in `reauth-token.ts`.
 *
 * Format: `base64url(JSON payload) "." base64url(HMAC-SHA256(secret, first part))`.
 * Payload: `{ sub, scope, iat, last }` (user id, area, issued-at and last-use, ms since epoch), plus
 * `sid` (the Supabase session id, `session_id` claim) for both scopes and `tid` (the tenant id) for the `manage` scope.
 * Valid while the signature matches, `scope`, `sub`, `sid` (and for `manage` `tid`) are the expected ones, the last use is at most the idle timeout ago and the token is at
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
  sid?: string;
};
/**
 * Who a token is for: every token is bound to one Supabase session (a sign-out or a new sign-in invalidates it,
 * spec 007 AC 14), and `manage` tokens also to one tenant.
 */
export type ReauthSubject =
  | { sub: string; scope: "admin"; sid: string }
  | { sub: string; scope: "manage"; tid: string; sid: string };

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
    sid: input.sid,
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
      ...(typeof p.sid === "string" ? { sid: p.sid } : {}),
    };
  } catch {
    return null;
  }

  if (payload.scope !== expected.scope || payload.sub !== expected.sub) return null;
  // Bound to the Supabase session it was issued in: any sign-out or sign-in invalidates it. Fail closed: an empty
  // expected session (a caller bug, or no session id) or a token without one never matches.
  if (!expected.sid || payload.sid !== expected.sid) return null;
  if (expected.scope === "manage") {
    // Same for the tenant: an empty expected one or a token without one never matches.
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

/**
 * Cookie attributes: httpOnly, `secure` in production, host-only (`manage`: SameSite=Strict, `admin`: lax), idle-length lifetime (slides on use). */
export function reauthCookieOptions(scope: ReauthScope) {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: scope === "manage" ? ("strict" as const) : ("lax" as const),
    path: REAUTH_COOKIES[scope].path,
    maxAge: idleTimeoutMs(scope) / 1000,
  };
}

type ManageClaims = { sub: string; tid: string; sid: string; iat: number; last: number };

/**
 * A still-valid `manage` token's claims, checked without an expected user or tenant: signature, scope, a `tid`,
 * and the idle and age limits. Only for the two helpers below, which can only weaken a token or slide one that
 * is valid anyway; every use of the token still checks the user and the route's tenant.
 */
function validManageClaims(
  token: string | undefined | null,
  now: number,
  secret: string,
): ManageClaims | null {
  if (!token || token.length > 1024) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [body, signature] = parts as [string, string];
  const given = Buffer.from(signature, "base64url");
  const wanted = mac(secret, body);
  if (given.length !== wanted.length || !timingSafeEqual(given, wanted)) return null;
  let p: Record<string, unknown>;
  try {
    const raw: unknown = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
    if (typeof raw !== "object" || raw === null) return null;
    p = raw as Record<string, unknown>;
  } catch {
    return null;
  }
  if (
    p.scope !== "manage" ||
    typeof p.sub !== "string" ||
    typeof p.tid !== "string" ||
    !p.tid ||
    typeof p.sid !== "string" ||
    !p.sid ||
    !Number.isFinite(p.iat) ||
    !Number.isFinite(p.last)
  ) {
    return null;
  }
  const iat = p.iat as number;
  const last = p.last as number;
  if (last > now || iat > now || now - last > idleTimeoutMs("manage") || now - iat > MAX_AGE_MS) {
    return null;
  }
  return { sub: p.sub, tid: p.tid, sid: p.sid, iat, last };
}

/**
 * The tenant id a still-valid manage token was issued for (signature, idle and age checked), or null. Only for the
 * leave beacon, which has no route slug to resolve: the database call it makes is bound to the caller's own JWT
 * and Auth session anyway, so a tenant id that is not theirs touches nothing.
 */
export function manageTokenTenant(
  token: string | undefined | null,
  opts: { now?: number; secret?: string } = {},
): string | null {
  return (
    validManageClaims(token, opts.now ?? Date.now(), opts.secret ?? reauthSecret())?.tid ?? null
  );
}

/** How long a manage token still lives after the page that held it was closed (`shortenManageToken`). */
export const LEAVE_GRACE_MS = 20_000;

/**
 * The page that held the manage token is going away (`pagehide`, via the beacon route). Re-sign the token so it
 * idles out `LEAVE_GRACE_MS` from now (never longer than it already had), instead of clearing it. Why not clear:
 * `pagehide` also fires on a reload and on a full-page load between `/manage` pages. The new page then calls
 * `slideManageToken` (the "stay" route) as soon as it runs, which stretches the token back to the full idle
 * window. A closed tab has no new page: it locks after the grace. Returns null for anything not a valid manage
 * token.
 */
export function shortenManageToken(
  token: string | undefined | null,
  opts: { now?: number; secret?: string } = {},
): string | null {
  const now = opts.now ?? Date.now();
  const secret = opts.secret ?? reauthSecret();
  const c = validManageClaims(token, now, secret);
  if (!c) return null;
  const idle = idleTimeoutMs("manage");
  const grace = Math.min(LEAVE_GRACE_MS, idle / 2);
  return signReauthToken(
    {
      sub: c.sub,
      scope: "manage",
      tid: c.tid,
      sid: c.sid,
      iat: c.iat,
      last: Math.min(c.last, now - idle + grace),
    },
    { now, secret },
  );
}

/**
 * A page of `/manage` is on screen: slide a still-valid token of this user, session and tenant back to the full idle window (undoes a
 * `shortenManageToken` that the previous page's `pagehide` sent during a reload). Keeps `iat`, so the 8-hour cap
 * holds. Null for an invalid or already lapsed token: it cannot revive anything.
 */
export function slideManageToken(
  token: string | undefined | null,
  who: { sub: string; sid: string; tid: string },
  opts: { now?: number; secret?: string } = {},
): string | null {
  const now = opts.now ?? Date.now();
  const secret = opts.secret ?? reauthSecret();
  const c = validManageClaims(token, now, secret);
  // Only the user, session and tenant the token was issued to can slide it.
  if (!c || c.sub !== who.sub || c.sid !== who.sid || !who.tid || c.tid !== who.tid) return null;
  return signReauthToken(
    { sub: c.sub, scope: "manage", tid: c.tid, sid: c.sid, iat: c.iat, last: now },
    { now, secret },
  );
}
