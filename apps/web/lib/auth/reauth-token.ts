import "server-only";
import { cookies } from "next/headers";
import {
  REAUTH_COOKIES,
  reauthCookieOptions,
  signReauthToken,
  verifyReauthToken,
  type ReauthScope,
  type ReauthSubject,
} from "./reauth-token-core";

export { REAUTH_COOKIES, reauthCookieOptions } from "./reauth-token-core";
export type { ReauthScope } from "./reauth-token-core";

/**
 * Issue a fresh token for `userId` right after their password was verified, bound to the Supabase session
 * (`sessionId`, from `currentSessionId`) that the password check started or confirmed. Server Actions only.
 */
export async function issueReauthToken(
  scope: "admin",
  userId: string,
  sessionId: string,
): Promise<void> {
  await setToken({ scope, sub: userId, sid: sessionId });
}

/**
 * Issue the `manage` token for `userId` in the tenant the ROUTE resolved to (`tenantId`, never a client value).
 * Server Actions only.
 */
export async function issueManageToken(
  userId: string,
  tenantId: string,
  sessionId: string,
): Promise<void> {
  await setToken({ scope: "manage", sub: userId, tid: tenantId, sid: sessionId });
}

async function setToken(subject: ReauthSubject): Promise<void> {
  const store = await cookies();
  store.set(
    REAUTH_COOKIES[subject.scope].name,
    signReauthToken(subject),
    reauthCookieOptions(subject.scope),
  );
}

/** Is the request's token valid for this user and this Supabase session? Read only: the proxy slides it. */
export async function hasValidReauthToken(
  scope: "admin",
  userId: string,
  sessionId: string,
): Promise<boolean> {
  const token = (await cookies()).get(REAUTH_COOKIES[scope].name)?.value;
  return verifyReauthToken(token, { sub: userId, scope, sid: sessionId }) !== null;
}

/** Is the request's `manage` token valid for this user, this Supabase session and THIS tenant (resolved from the route)? Read only. */
export async function hasValidManageToken(
  userId: string,
  tenantId: string,
  sessionId: string,
): Promise<boolean> {
  const token = (await cookies()).get(REAUTH_COOKIES.manage.name)?.value;
  return (
    verifyReauthToken(token, { sub: userId, scope: "manage", tid: tenantId, sid: sessionId }) !==
    null
  );
}

/** Drop the token (sign-out). Server Actions only. */
export async function clearReauthToken(scope: ReauthScope): Promise<void> {
  (await cookies()).set(REAUTH_COOKIES[scope].name, "", {
    ...reauthCookieOptions(scope),
    maxAge: 0,
  });
}

/**
 * For `requireManage` (Server Actions and Route Handlers): is the `manage` token valid for this user in THIS
 * tenant, and if so slide its idle window by writing the refreshed cookie. The proxy slides only on real
 * navigations; an action slides here, inside its own response, so a later `clearReauthToken("manage")` in the
 * same action ("Close now") deterministically wins over the slide instead of racing a proxy Set-Cookie.
 */
export async function verifyAndSlideManageToken(
  userId: string,
  tenantId: string,
  sessionId: string,
): Promise<boolean> {
  const store = await cookies();
  const verified = verifyReauthToken(store.get(REAUTH_COOKIES.manage.name)?.value, {
    sub: userId,
    scope: "manage",
    tid: tenantId,
    sid: sessionId,
  });
  if (!verified) return false;
  try {
    store.set(REAUTH_COOKIES.manage.name, verified.refreshed, reauthCookieOptions("manage"));
  } catch {
    // Read-only context (a Server Component): the proxy's slide on the navigation covers it.
  }
  return true;
}
