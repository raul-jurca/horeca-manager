import "server-only";
import { cookies } from "next/headers";
import {
  REAUTH_COOKIES,
  reauthCookieOptions,
  signReauthToken,
  verifyReauthToken,
  type ReauthScope,
} from "./reauth-token-core";

export { REAUTH_COOKIES, reauthCookieOptions } from "./reauth-token-core";
export type { ReauthScope } from "./reauth-token-core";

/** Issue a fresh token for `userId` right after their password was verified. Server Actions only. */
export async function issueReauthToken(scope: ReauthScope, userId: string): Promise<void> {
  const store = await cookies();
  store.set(
    REAUTH_COOKIES[scope].name,
    signReauthToken({ sub: userId, scope }),
    reauthCookieOptions(scope),
  );
}

/** Is the request's token valid for this user? Read only: the proxy slides it. */
export async function hasValidReauthToken(scope: ReauthScope, userId: string): Promise<boolean> {
  const token = (await cookies()).get(REAUTH_COOKIES[scope].name)?.value;
  return verifyReauthToken(token, { sub: userId, scope }) !== null;
}

/** Drop the token (sign-out). Server Actions only. */
export async function clearReauthToken(scope: ReauthScope): Promise<void> {
  (await cookies()).set(REAUTH_COOKIES[scope].name, "", {
    ...reauthCookieOptions(scope),
    maxAge: 0,
  });
}
