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

/** Issue a fresh token for `userId` right after their password was verified. Server Actions only. */
export async function issueReauthToken(scope: "admin", userId: string): Promise<void> {
  await setToken({ scope, sub: userId });
}

/**
 * Issue the `manage` token for `userId` in the tenant the ROUTE resolved to (`tenantId`, never a client value).
 * Server Actions only.
 */
export async function issueManageToken(userId: string, tenantId: string): Promise<void> {
  await setToken({ scope: "manage", sub: userId, tid: tenantId });
}

async function setToken(subject: ReauthSubject): Promise<void> {
  const store = await cookies();
  store.set(
    REAUTH_COOKIES[subject.scope].name,
    signReauthToken(subject),
    reauthCookieOptions(subject.scope),
  );
}

/** Is the request's token valid for this user? Read only: the proxy slides it. */
export async function hasValidReauthToken(scope: "admin", userId: string): Promise<boolean> {
  const token = (await cookies()).get(REAUTH_COOKIES[scope].name)?.value;
  return verifyReauthToken(token, { sub: userId, scope }) !== null;
}

/** Is the request's `manage` token valid for this user in THIS tenant (resolved from the route)? Read only. */
export async function hasValidManageToken(userId: string, tenantId: string): Promise<boolean> {
  const token = (await cookies()).get(REAUTH_COOKIES.manage.name)?.value;
  return verifyReauthToken(token, { sub: userId, scope: "manage", tid: tenantId }) !== null;
}

/** Drop the token (sign-out). Server Actions only. */
export async function clearReauthToken(scope: ReauthScope): Promise<void> {
  (await cookies()).set(REAUTH_COOKIES[scope].name, "", {
    ...reauthCookieOptions(scope),
    maxAge: 0,
  });
}
