import type { RateLimitedResult } from "@/lib/rate-limit/result";

/** Server Action result: expected failures are values, not exceptions. */
export type ActionResult<T = undefined> = { ok: true; data: T } | { ok: false; error: string };

export type SignInError =
  | "invalid_input"
  | "invalid_credentials"
  | "not_a_member"
  | "access_off"
  | "tenant_deactivated"
  | "demo_disabled"
  | "unavailable";

export type SignInResult = { ok: false; error: SignInError } | RateLimitedResult;
